import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessArea, getSessionFromRequest } from "@/app/lib/auth";
import { listStores, storeForSession } from "@/app/lib/stores";
import { MOVE_REASONS, openSession, sessionFigures, shiftFigures, summaryOf } from "@/app/lib/cashSession";
import { enqueueCashDrawer, enqueueClosing, enqueuePartialClosing, enqueueShift, readPrinting } from "@/app/lib/printing";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { cashScope, lockCashStore } from "@/app/lib/cashRegister";
import { cashDenominations, MAX_CASH_CENTS } from "@/app/lib/cashCount";
import { requestIdOf } from "@/app/lib/idempotency";
import { canManageTenant, accessOf } from "@/app/lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cierre de caja del local. Ver docs/CAJA.md
//   GET  → sesión abierta (o null) y, con «Ve lo recaudado», cifras y cierres anteriores
//   POST { action: "open", floatCents }
//        { action: "move", kind: "IN" | "OUT", amountCents, reason }
//        { action: "shift", countedCents, notes? }   cerrar turno (X): cualquiera con Caja
//        { action: "close", countedCents, notes? }   cerrar el día (Z): encargado o gerente
//        { action: "reprint", sessionId, detailed? } volver a imprimir un Z (resumen o detallado)
//        { action: "reprintShift", shiftId }        volver a imprimir un X
// Si el cajón no cuadra, la nota es obligatoria (X y Z). Quien no tiene «Ve lo
// recaudado» cuenta a ciegas: no ve lo esperado ni la diferencia.

function parseCount(value: unknown, total: number) {
  try { return { value: cashDenominations(value, total) }; }
  catch (error) { return { error: error instanceof Error ? error.message : "Revisa el recuento" }; }
}

async function ctx(req: NextRequest) {
  const parts = new URL(req.url).pathname.split("/");
  const slug = parts[parts.indexOf("admin") + 1];
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, name: true, settings: true } });
  if (!tenant) return { error: NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 }) };
  const session = await getSessionFromRequest(req);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id) return { error: NextResponse.json({ error: "Prohibido" }, { status: 403 }) };
  const noArea = denyUnlessArea(session, "caja");
  if (noArea) return { error: noArea };
  const storeId = await storeForSession(tenant.id, session.storeId, new URL(req.url).searchParams.get("store"));
  if (!storeId) return { error: NextResponse.json({ error: session.storeId ? "Tu local no está activo. Habla con el gerente." : "No hay ningún local activo" }, { status: 400 }) };
  const url = new URL(req.url);
  if (url.searchParams.has("store") && url.searchParams.get("store") !== storeId) return { error: NextResponse.json({ error: "Local no autorizado" }, { status: 403 }) };
  const registerId = url.searchParams.get("register") || null;
  const registers = await prisma.cashRegister.findMany({ where: { tenantId: tenant.id, storeId }, orderBy: { name: "asc" }, select: { id: true, name: true, printerId: true } });
  if (registerId && !registers.some((register) => register.id === registerId)) return { error: NextResponse.json({ error: "Caja no autorizada" }, { status: 403 }) };
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true, email: true, cajaGrantedBy: true } });
  const printing = readPrinting(tenant.settings);
  const drawers = printing.agentToken ? printing.printers.filter((p) => p.roles.includes("receipt") && p.drawer && p.storeId === storeId) : [];
  const printerId = registers.find((register) => register.id === registerId)?.printerId ?? null;
  const acc = accessOf(session);
  // Lo que cambia según quién mira: cerrar el día, prestar la caja y si la tiene prestada.
  const who: Who = { canCloseDay: acc.cierreDia, canLend: acc.manager || session.position === "ENCARGADO", canOpenShift: acc.cashShift, canDrawer: acc.drawer && (!registerId || drawers.some((drawer) => drawer.id === printerId)), canReopen: acc.reopen, lent: acc.prestada ? { by: user?.cajaGrantedBy ?? null, closeDay: acc.cierreDia, until: session.cajaUntil ?? null } : null };
  return { tenant, session, storeId, registerId, registers, drawers, printerId, mayDrawer: acc.drawer, canManage: canManageTenant(session.role), scope: cashScope(tenant.id, storeId, registerId), userName: user?.name || user?.email || null, who };
}

const SHIFT_SELECT = { id: true, number: true, startedAt: true, endedAt: true, startedByName: true, closedByName: true, openingCashCents: true, expectedCashCents: true, countedCashCents: true, differenceCents: true, summary: true, notes: true } as const;

type Who = { canOpenShift: boolean; canDrawer: boolean; canReopen: boolean; canCloseDay: boolean; canLend: boolean; lent: { by: string | null; closeDay: boolean; until: Date | string | null } | null };

async function payload(tenantId: string, storeId: string, seesTakings: boolean, who: Who, registerId: string | null, registers: { id: string; name: string }[]) {
  const scope = cashScope(tenantId, storeId, registerId);
  const open = await openSession(tenantId, storeId, registerId);
  const cur = open ? await shiftFigures(open) : null;
  const dayFigures = open && seesTakings ? await sessionFigures(open) : null;
  const history = seesTakings
    ? await prisma.cashSession.findMany({
        where: { ...scope, closedAt: { not: null } },
        orderBy: { closedAt: "desc" },
        take: 31, // un mes de cierres
        select: { id: true, openedAt: true, closedAt: true, openedByName: true, closedByName: true, openingFloatCents: true, countedCashCents: true, expectedCashCents: true, differenceCents: true, summary: true, notes: true, shifts: { orderBy: { number: "asc" }, select: SHIFT_SELECT } },
      })
    : [];
  const latestClosed = !open && who.canReopen ? await prisma.cashSession.findFirst({ where: { ...scope, closedAt: { not: null } }, orderBy: { closedAt: "desc" }, select: { id: true } }) : null;
  return {
    storeId, registerId, registers,
    latestClosedId: latestClosed?.id ?? null,
    seesTakings,
    ...who,
    open: open && {
      id: open.id,
      openedAt: open.openedAt,
      openedByName: open.openedByName,
      blindCount: open.blindCount,
      openingFloatCents: open.openingFloatCents,
      movements: open.movements.map((m) => ({ id: m.id, kind: m.kind, amountCents: m.amountCents, reason: m.reason, userName: m.userName, createdAt: m.createdAt })),
      shift: cur && { number: cur.shift.number, startedAt: cur.shift.startedAt, startedByName: cur.shift.startedByName, openingCashCents: seesTakings ? cur.shift.openingCashCents : null },
      // Turnos ya cerrados hoy; quien cuenta a ciegas solo ve hora y quién.
      shifts: open.shifts.map((sh) =>
        seesTakings
          ? { id: sh.id, number: sh.number, startedAt: sh.startedAt, endedAt: sh.endedAt, startedByName: sh.startedByName, closedByName: sh.closedByName, openingCashCents: sh.openingCashCents, expectedCashCents: sh.expectedCashCents, countedCashCents: sh.countedCashCents, differenceCents: sh.differenceCents, summary: sh.summary, notes: sh.notes }
          : { id: sh.id, number: sh.number, startedAt: sh.startedAt, endedAt: sh.endedAt, startedByName: sh.startedByName, closedByName: sh.closedByName, notes: sh.notes }
      ),
    },
    figures: seesTakings && cur && !open?.blindCount ? cur.figures : null, // el turno en curso
    dayFigures: open?.blindCount ? null : dayFigures, // todo el día
    history,
    reasons: MOVE_REASONS,
  };
}

export async function GET(req: NextRequest) {
  try {
    const c = await ctx(req);
    if ("error" in c) return c.error;
    const stores = (await listStores(c.tenant.id, { activeOnly: true })).filter((store) => !c.session.storeId || c.session.storeId === store.id);
    return NextResponse.json({ ...(await payload(c.tenant.id, c.storeId, Boolean(c.session.seesTakings), c.who, c.registerId, c.registers)),
      stores, drawers: c.canManage ? c.drawers.map((drawer) => ({ id: drawer.id, name: drawer.name })) : [], canManage: c.canManage, canRefund: accessOf(c.session).refunds });
  } catch (err) {
    console.error("[GET /api/admin/caja/sesion]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

const cents = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_CASH_CENTS ? (v as number) : null);

export async function POST(req: NextRequest) {
  try {
    const c = await ctx(req);
    if ("error" in c) return c.error;
    const { tenant, storeId, userName, session, registerId, scope } = c;
    const sees = Boolean(session.seesTakings);
    const canCloseDay = c.who.canCloseDay; // encargado, gerente o a quien se lo presten
    const out = () => payload(tenant.id, storeId, sees, c.who, registerId, c.registers);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "createRegister") {
      if (!canManageTenant(session.role)) return NextResponse.json({ error: "Solo un gerente puede añadir cajas" }, { status: 403 });
      const printerId = typeof b.printerId === "string" && b.printerId ? b.printerId : null;
      if (printerId && !c.drawers.some((drawer) => drawer.id === printerId)) return NextResponse.json({ error: "Cajón no autorizado para este local" }, { status: 403 });
      const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
      if (!name) return NextResponse.json({ error: "Escribe el nombre de la caja" }, { status: 400 });
      const register = await prisma.$transaction(async (tx) => {
        await lockCashStore(tx, storeId);
        if (await tx.cashRegister.findUnique({ where: { storeId_name: { storeId, name } } })) return null;
        const row = await tx.cashRegister.create({ data: { tenantId: tenant.id, storeId, name, printerId } });
        await employeeOperation(session, tenant.id, storeId, "CASH_REGISTER_CREATE", row.id, tx);
        return row;
      });
      return register ? NextResponse.json({ id: register.id }) : NextResponse.json({ error: "Ya existe una caja con ese nombre" }, { status: 409 });
    }
    const current = await openSession(tenant.id, storeId, registerId);

    if (b.action === "drawer") {
      if (!c.mayDrawer) return NextResponse.json({ error: "No tienes permiso para abrir el cajón" }, { status: 403 });
      if (registerId && !c.who.canDrawer) return NextResponse.json({ error: "Esta caja no tiene un cajón asociado" }, { status: 409 });
      const job = await prisma.$transaction(async (tx) => {
        const id = await enqueueCashDrawer(tenant.id, storeId, tx, c.printerId);
        if (id) await employeeOperation(session, tenant.id, storeId, "CASH_DRAWER_REQUEST", id, tx);
        return id;
      });
      return job ? NextResponse.json({ queued: true }) : NextResponse.json({ error: "No hay un cajón configurado para este local" }, { status: 409 });
    }

    if (b.action === "open" || b.action === "reopen") {
      const reopen = b.action === "reopen";
      if (!(reopen ? c.who.canReopen : c.who.canOpenShift)) return NextResponse.json({ error: "No tienes permiso para abrir esta sesión" }, { status: 403 });
      if (current) return NextResponse.json({ error: "La caja ya está abierta" }, { status: 409 });
      const float = cents(b.floatCents);
      if (float == null) return NextResponse.json({ error: "Escribe el efectivo con el que abres (puede ser 0)" }, { status: 400 });
      const denominations = parseCount(b.denominations, float);
      if (denominations.error) return NextResponse.json({ error: denominations.error }, { status: 400 });
      const opened = await prisma.$transaction(async (tx) => {
        await lockCashStore(tx, storeId);
        if (await tx.cashSession.findFirst({ where: { ...scope, closedAt: null }, select: { id: true } })) return false;
        const previous = reopen ? await tx.cashSession.findFirst({ where: { ...scope, closedAt: { not: null } }, orderBy: { closedAt: "desc" }, select: { id: true } }) : null;
        if (reopen && (!previous || previous.id !== b.sessionId)) return false;
        const opened = await tx.cashSession.create({ data: { ...scope, openedAt: new Date(), blindCount: b.blindCount === true || !sees, openingDenominations: denominations.value, openingFloatCents: float, openedByUserId: session.userId, openedByName: userName, reopenedFromId: previous?.id } });
        await employeeOperation(session, tenant.id, storeId, reopen ? "CASH_REOPEN" : "CASH_OPEN", opened.id, tx);
        return true;
      });
      if (!opened) return NextResponse.json({ error: "El estado de la caja ha cambiado. Actualiza el panel." }, { status: 409 });
      return NextResponse.json(await out());
    }

    // Volver a imprimir un cierre ya hecho (hoy o días anteriores).
    if (b.action === "reprint") {
      if (!sees) return NextResponse.json({ error: "Para ver las cifras hace falta el permiso «Ve lo recaudado»" }, { status: 403 });
      const id = typeof b.sessionId === "string" ? b.sessionId : "";
      const s = await prisma.cashSession.findFirst({ where: { id, tenantId: tenant.id, storeId, closedAt: { not: null } }, select: { id: true } });
      if (!s) return NextResponse.json({ error: "Ese cierre no existe" }, { status: 404 });
      const printed = await enqueueClosing(s.id, b.detailed === true);
      return NextResponse.json({ printed });
    }

    if (b.action === "reprintShift") {
      if (!sees) return NextResponse.json({ error: "Para ver las cifras hace falta el permiso «Ve lo recaudado»" }, { status: 403 });
      const id = typeof b.shiftId === "string" ? b.shiftId : "";
      const sh = await prisma.cashShift.findFirst({ where: { id, session: { tenantId: tenant.id, storeId } }, select: { id: true } });
      if (!sh) return NextResponse.json({ error: "Ese turno no existe" }, { status: 404 });
      return NextResponse.json({ printed: await enqueueShift(sh.id) });
    }

    if (!current) return NextResponse.json({ error: "La caja está cerrada. Ábrela primero." }, { status: 400 });

    if (b.action === "move") {
      if (!c.who.canOpenShift) return NextResponse.json({ error: "No tienes permiso para registrar movimientos" }, { status: 403 });
      if (b.sessionId !== current.id) return NextResponse.json({ error: "La jornada de esta operación ya no está abierta" }, { status: 409 });
      const amount = cents(b.amountCents);
      if (!amount) return NextResponse.json({ error: "Escribe un importe" }, { status: 400 });
      const kind = b.kind === "IN" || b.kind === "OUT" || b.kind === "WITHDRAWAL" ? b.kind : null;
      if (!kind) return NextResponse.json({ error: "Elige si entra o sale dinero" }, { status: 400 });
      const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 120) : "";
      const requestId = requestIdOf(b.requestId);
      if (!reason || !requestId) return NextResponse.json({ error: "Indica un motivo para el movimiento" }, { status: 400 });
      const moved = await prisma.$transaction(async (tx) => {
        await lockCashStore(tx, storeId);
        if (!await tx.cashSession.findFirst({ where: { id: current.id, closedAt: null }, select: { id: true } })) return false;
        const previous = await tx.cashMovement.findUnique({ where: { sessionId_requestId: { sessionId: current.id, requestId } } });
        if (previous) return previous.userId === session.userId && previous.kind === kind && previous.amountCents === amount && previous.reason === reason;
        const movement = await tx.cashMovement.create({ data: { sessionId: current.id, kind, amountCents: amount, reason, userName, createdAt: new Date(), userId: session.userId, requestId } });
        await employeeOperation(session, tenant.id, storeId, `CASH_MOVE_${kind}`, movement.id, tx);
        return true;
      });
      if (!moved) return NextResponse.json({ error: "La caja se ha cerrado" }, { status: 409 });
      return NextResponse.json(await out());
    }

    // Cierre parcial (informe X): cifras hasta ahora en la impresora, sin cerrar.
    if (b.action === "partial") {
      if (!sees) return NextResponse.json({ error: "Para ver las cifras hace falta el permiso «Ve lo recaudado»" }, { status: 403 });
      if (current.blindCount) return NextResponse.json({ error: "El arqueo ciego está activo en esta caja" }, { status: 403 });
      const fig = await sessionFigures(current, new Date());
      const printed = await enqueuePartialClosing(current, fig, userName);
      return NextResponse.json({ printed });
    }

    // Cerrar turno (X) o cerrar el día (Z). Los dos cuentan el cajón del turno
    // en curso; si no cuadra, la nota es obligatoria.
    if (b.action === "shift" || b.action === "close") {
      const isDay = b.action === "close";
      if (!isDay && !c.who.canOpenShift) return NextResponse.json({ error: "No tienes permiso para cerrar turnos" }, { status: 403 });
      if (isDay && !canCloseDay) return NextResponse.json({ error: "El cierre del día lo hace el encargado o el gerente. Tú puedes cerrar tu turno." }, { status: 403 });
      if (b.sessionId !== current.id || !Number.isInteger(b.shiftNumber)) return NextResponse.json({ error: "La jornada o el turno ha cambiado. Actualiza la caja." }, { status: 409 });
      const counted = cents(b.countedCents);
      if (counted == null) return NextResponse.json({ error: "Escribe el efectivo que has contado en el cajón" }, { status: 400 });
      const denominations = parseCount(b.denominations, counted);
      if (denominations.error) return NextResponse.json({ error: denominations.error }, { status: 400 });
      const notes = typeof b.notes === "string" && b.notes.trim() ? b.notes.trim().slice(0, 300) : null;
      const result = await prisma.$transaction(async (tx) => {
        await lockCashStore(tx, storeId);
        const fresh = await tx.cashSession.findFirst({ where: { id: current.id, closedAt: null }, include: { shifts: true, movements: true } });
        if (!fresh) return { error: "Esta caja ya se ha cerrado" };
        if (fresh.shifts.length !== current.shifts.length || b.shiftNumber !== fresh.shifts.length + 1) return { error: "Alguien acaba de cerrar este turno. Vuelve a mirar la caja." };
        const endedAt = new Date();
        const { shift, figures } = await shiftFigures(fresh, endedAt, tx);
        const difference = counted - figures.expectedCashCents;
        if (difference !== 0 && !notes) return {
          error: "La caja no cuadra: escribe una nota explicando por qué",
          needNote: true,
          ...(sees && !fresh.blindCount ? { differenceCents: difference } : {}),
        };
        const created = await tx.cashShift.create({
          data: {
            sessionId: current.id,
            number: shift.number,
            startedAt: shift.startedAt,
            endedAt,
            startedByName: shift.startedByName,
            closedByUserId: session.userId,
            closedByName: userName,
            openingCashCents: shift.openingCashCents,
            expectedCashCents: figures.expectedCashCents,
            countedCashCents: counted,
            countedDenominations: denominations.value,
            differenceCents: difference,
            summary: summaryOf(figures) as unknown as Prisma.InputJsonValue,
            notes,
          },
        });
        await employeeOperation(session, tenant.id, storeId, isDay ? "CASH_CLOSE_DAY" : "CASH_CLOSE_SHIFT", isDay ? current.id : created.id, tx);
        if (isDay) {
          const day = await sessionFigures(fresh, endedAt, tx);
          const prevDiff = (await tx.cashShift.aggregate({ where: { sessionId: current.id, id: { not: created.id } }, _sum: { differenceCents: true } }))._sum.differenceCents ?? 0;
          await tx.cashSession.update({
            where: { id: current.id },
            data: {
              closedAt: endedAt,
              closedByUserId: session.userId,
              closedByName: userName,
              countedCashCents: counted,
              expectedCashCents: day.expectedCashCents,
              differenceCents: prevDiff + difference, // el descuadre del día = la suma de los turnos
              notes,
              summary: summaryOf(day) as unknown as Prisma.InputJsonValue,
            },
          });
          // Cerrado el día, la caja prestada a camareros caduca.
          await tx.user.updateMany({ where: { tenantId: tenant.id, ...(session.storeId && { storeId }), cajaUntil: { not: null } }, data: { cajaUntil: null, cajaCloseDay: false, cajaGrantedBy: null } });
          return { shiftId: created.id, day, shift, figures, difference };
        }
        return { shiftId: created.id, day: null, shift, figures, difference };
      });
      if ("error" in result) return NextResponse.json(result, { status: 400 });
      // En papel solo si quien cierra ve lo recaudado (quien cuenta a ciegas no recibe cifras).
      if (sees) {
        if (isDay) await enqueueClosing(current.id).catch((e) => console.error("[cierre Z] imprimir", e));
        else await enqueueShift(result.shiftId).catch((e) => console.error("[cierre X] imprimir", e));
      }
      const closedSession = isDay ? await prisma.cashSession.findUnique({ where: { id: current.id }, select: { differenceCents: true } }) : null;
      return NextResponse.json({
        ...(await out()),
        closed: {
          kind: isDay ? "Z" : "X",
          id: isDay ? current.id : result.shiftId,
          shiftNumber: result.shift.number,
          countedCashCents: counted,
          ...(sees ? { expectedCashCents: result.figures.expectedCashCents, differenceCents: result.difference, figures: result.figures, dayFigures: result.day, dayDifferenceCents: closedSession?.differenceCents ?? null } : {}),
        },
      });
    }

    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  } catch (err) {
    console.error("[POST /api/admin/caja/sesion]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
