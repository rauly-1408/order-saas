"use client";
import NoraSelect from "@/app/components/NoraSelect";

import PinFields from "../../../PinFields";
import { attendanceDuration } from "@/app/lib/attendance";
import { ask } from "@/app/lib/dialog";
import { useEffect, useState } from "react";
import { accessOf, canCancelOrder, EMPLOYEE_PERMISSIONS, PUESTOS, puestoOf, type EmployeePermission, type EmployeePermissions, type Puesto } from "@/app/lib/roles";
import { Card, Msg, Toggle, ghostBtn, input, primaryBtn, toast } from "../ui";
import PanelPortal from "../../PanelPortal";

type Activity = { id: string; employeeId: string; storeId: string | null; action: string; createdAt: string; details?: { round?: number; orderNumber?: number | null; reason?: string; roundCents?: number } | null };

const activityLabel: Record<string, string> = {
  PIN_LOGIN: "Acceso con PIN", PIN_TERMINAL_ENABLE: "Activó el terminal",
  EMPLOYEE_CREATE: "Creó un empleado", EMPLOYEE_UPDATE: "Actualizó un empleado",
  EMPLOYEE_PIN_SET: "Asignó un PIN", EMPLOYEE_PIN_REMOVE: "Retiró un PIN",
  ORDER_CREATE: "Creó un pedido", ORDER_COLLECT: "Registró un cobro", ORDER_DISCOUNT: "Aplicó un descuento",
  ORDER_PAYMENT_METHOD: "Cambió el método de pago", ORDER_CANCEL: "Anuló un pedido", ORDER_REFUND_REQUEST: "Solicitó una devolución",
  ORDER_REFUND: "Registró una devolución", ORDER_ACCEPTED: "Aceptó un pedido", ORDER_PREPARING: "Puso un pedido en preparación",
  ORDER_READY: "Marcó un pedido como listo", ORDER_DELIVERING: "Puso un pedido en reparto", ORDER_DELIVERED: "Marcó un pedido como entregado",
  TABLE_ROUND_COURTESY: "Invitó una ronda", TABLE_COURTESY_CLOSE: "Cerró una cuenta de cortesía",
  TABLE_ROUND: "Envió una ronda", TABLE_VOID_LINE: "Anuló una línea",
  CASH_OPEN: "Abrió la caja", CASH_REOPEN: "Reabrió la caja", CASH_CLOSE_DAY: "Cerró la caja del día",
  CASH_CLOSE_SHIFT: "Cerró un turno", CASH_DRAWER_REQUEST: "Envió la orden de abrir el cajón",
  CASH_MOVE_IN: "Registró una entrada de efectivo", CASH_MOVE_OUT: "Registró una salida de efectivo",
  CASH_LEND: "Prestó la caja", CASH_LEND_REVOKE: "Retiró el préstamo de caja",
  INVOICE_LIST: "Consultó las facturas", INVOICE_LOOKUP: "Buscó una factura",
  INVOICE_ISSUE: "Emitió una factura", INVOICE_EMAIL: "Envió una factura",
  REPORT_VIEW: "Consultó un informe", REPORT_EXPORT: "Exportó un informe",
};

type User = {
  id: string;
  email: string | null;
  employeePhone: string | null;
  employeeInviteExpiresAt: string | null;
  employeeInviteExpired: boolean;
  employeePermissions: EmployeePermissions;
  name: string | null;
  role: string;
  position: string | null;
  canCharge: boolean;
  stationCategoryIds: string[];
  active: boolean;
  storeId: string | null;
  seesTakings: boolean;
  lastLoginAt: string | null;
  attendanceStatus: string;
  attendanceSince: string | null;
  attendanceTotals?: { entry: string; work: number; breaks: number };
  hasCashPin: boolean;
  me: boolean;
};
const workStates = { WORKING: { label: "En servicio", color: "text-emerald-700", dot: "bg-emerald-500" }, ON_BREAK: { label: "En pausa", color: "text-amber-700", dot: "bg-amber-500" }, OFF_SHIFT: { label: "Fuera de turno", color: "text-[var(--p-muted)]", dot: "bg-gray-400" }, DISABLED: { label: "Desactivado", color: "text-red-700", dot: "bg-red-500" } } as const;
const workState = (u: User): keyof typeof workStates => !u.active ? "DISABLED" : u.attendanceStatus === "WORKING" || u.attendanceStatus === "ON_BREAK" ? u.attendanceStatus : "OFF_SHIFT";
type Store = { id: string; name: string };
type Category = { id: string; name: string };

const isStation = (p: Puesto) => p === "COCINA" || p === "BARRA";
const puestoName = (p: Puesto) => PUESTOS.find((x) => x.key === p)!.label;

// Qué ve cada puesto (la misma regla que lib/roles.ts → accessOf).
const MATRIX: { label: string; on: Puesto[] }[] = [
  { label: "Caja", on: ["GERENTE", "ENCARGADO", "CAJA"] },
  { label: "Pedidos", on: ["GERENTE", "ENCARGADO", "CAJA", "CAMARERO", "COCINA", "BARRA"] },
  { label: "Mesas", on: ["GERENTE", "ENCARGADO", "CAJA", "CAMARERO"] },
  { label: "Cobrar", on: ["GERENTE", "ENCARGADO", "CAJA", "CAMARERO"] },
  { label: "Facturas", on: ["GERENTE", "ENCARGADO", "CAJA"] },
  { label: "Anular y cerrar sin cobrar", on: ["GERENTE", "ENCARGADO"] },
  { label: "Carta, costes, clientes y configuración", on: ["GERENTE"] },
];

// Secciones de la carta que ve cocina o barra.
function Sections({ categories, value, onChange, disabled }: { categories: Category[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  if (!categories.length) return <p className="text-xs text-[var(--p-muted)]">Todavía no hay secciones en la carta.</p>;
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Secciones de la carta">
      {categories.map((c) => {
        const on = value.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}
            className={`p-press min-h-9 rounded-full px-3 text-xs font-semibold ${on ? "bg-[var(--p-ink)] text-white" : "bg-black/[0.05] text-[var(--p-muted)]"}`}
          >
            {on ? "✓ " : ""}
            {c.name}
          </button>
        );
      })}
    </div>
  );
}

// Usuarios y permisos: cada persona con su puesto (gerente, encargado, caja,
// camarero, cocina o barra), de un local o de todos. Ver docs/USUARIOS-Y-PUESTOS.md
export default function Usuarios({ tenant, overview = false }: { tenant: string; overview?: boolean }) {
  const api = `/api/admin/${tenant}/users`;
  const [users, setUsers] = useState<User[] | null>(null);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityUpdatedAt, setActivityUpdatedAt] = useState<Date | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const empty = { email: "", phone: "", name: "", puesto: "CAMARERO" as Puesto, storeId: "", canCharge: true, stationCategoryIds: null as string[] | null };
  const [form, setForm] = useState(empty);
  const [edit, setEdit] = useState<string | null>(null); // usuario desplegado para editar
  const [inviting, setInviting] = useState<{ id: string; name: string; phone: string | null; link?: string } | null>(null);
  const [accessFilter, setAccessFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | keyof typeof workStates>("all");
  const [storeFilter, setStoreFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState<"all" | Puesto>("all");
  const [showMatrix, setShowMatrix] = useState(false); // la tabla de permisos, plegada
  const [secret, setSecret] = useState<{ email: string; password: string; emailed: boolean } | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState({ current: "", next: "" });

  useEffect(() => {
    fetch(api, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => {
        setUsers(d.users);
        setStores(d.stores);
        setCategories(d.categories ?? []);
      })
      .catch(() => setMsg({ ok: false, text: "No se pudieron cargar los usuarios" }));
  }, [api]);

  useEffect(() => {
    let stopped = false;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(api, { cache: "no-store" });
        if (!response.ok) return;
        const data: { users: User[] } = await response.json();
        if (!stopped) setUsers(current => current?.map(u => {
          const fresh = data.users.find(v => v.id === u.id);
          return fresh ? { ...u, attendanceStatus: fresh.attendanceStatus, attendanceSince: fresh.attendanceSince, attendanceTotals: fresh.attendanceTotals, email: fresh.email, employeeInviteExpiresAt: fresh.employeeInviteExpiresAt, employeeInviteExpired: fresh.employeeInviteExpired, hasCashPin: fresh.hasCashPin } : u;
        }) ?? null);
      } catch { /* Keep last known state until next refresh. */ }
      finally { pending = false; }
    };
    const timer = setInterval(() => void refresh(), 15000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [api]);

  async function call(kind: string, method: string, body: unknown, email?: string) {
    setBusy(kind);
    setMsg(null);
    try {
      const res = await fetch(api, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Algo ha fallado");
      setUsers(json.users);
      if (json.invitation) {
        const link = `${window.location.origin}/admin/${encodeURIComponent(tenant)}/activar/${json.invitation}`;
        setInviting(current => current ? { ...current, link, phone: json.employeePhone } : null);
      } else if (overview && json.createdId && !email) {
        const employee = (json.users as User[]).find(u => u.id === json.createdId);
        if (employee) setInviting({ id: employee.id, name: employee.name ?? "Empleado", phone: employee.employeePhone });
      }
      if (json.password && email) setSecret({ email, password: json.password, emailed: !!json.emailed });
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Algo ha fallado", false);
      return false;
    } finally {
      setBusy("");
    }
  }

  async function loadActivity() {
    if (activityLoading) return;
    setActivityLoading(true);
    setActivityError(false);
    try {
      const response = await fetch(`${api}?activity=recent`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data.activity)) throw new Error();
      setActivity(data.activity);
      setActivityUpdatedAt(new Date());
      toast("Actividad actualizada");
    } catch {
      setActivityError(true);
      toast("No se pudo actualizar la actividad", false);
    } finally {
      setActivityLoading(false);
    }
  }

  async function changePassword() {
    const res = await fetch(`${api}/me`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pw) });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setPw({ current: "", next: "" });
      toast("Contraseña cambiada");
    } else toast(json.error ?? "No se pudo cambiar", false);
  }

  const storeName = (id: string | null) => (id ? stores.find((s) => s.id === id)?.name ?? "—" : "Todos los locales");
  const sectionNames = (ids: string[]) => categories.filter((c) => ids.includes(c.id)).map((c) => c.name);
  const accountState = (u: User) => u.email ? "Cuenta activa" : !u.employeeInviteExpiresAt ? "Sin invitar" :
    u.employeeInviteExpired ? "Enlace caducado" : "Activación pendiente";
  const visibleUsers = (users ?? []).filter((u) => (!overview || accessFilter === "all" || accountState(u) === accessFilter) && (status === "all" || workState(u) === status) && (positionFilter === "all" || puestoOf(u) === positionFilter) && (!storeFilter || u.storeId === storeFilter) && `${u.name ?? ""} ${u.email ?? ""} ${u.employeePhone ?? ""} ${puestoName(puestoOf(u))}`.toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es")));
  const formHint = PUESTOS.find((p) => p.key === form.puesto)!.hint;

  return (
    <div className="space-y-5">
      {/* La contraseña nueva, en una ventana en medio de la pantalla: se ve
          aunque estés abajo en la lista. Solo se enseña esta vez. */}
      {inviting && <PanelPortal>
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/45 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="invite-employee-title" className="w-full max-w-md space-y-4 rounded-3xl bg-[var(--p-surface)] p-6 text-[var(--p-ink)] shadow-xl">
            <h2 id="invite-employee-title" className="text-xl font-semibold">Invitar a {inviting.name}</h2>
            <p className="text-sm text-[var(--p-muted)]">Con este enlace de un solo uso podrá crear su cuenta y elegir su PIN. Caduca en 48 horas.</p>
            {inviting.link ? <>
              <input aria-label="Enlace de activación" readOnly value={inviting.link} onFocus={e => e.currentTarget.select()} className={input} />
              <div className="flex flex-wrap gap-2">
                {inviting.phone && <a className={primaryBtn} target="_blank" rel="noopener noreferrer" href={`https://wa.me/${inviting.phone.slice(1)}?text=${encodeURIComponent(`Hola ${inviting.name}, tienes una invitación a NorApp. Activa tu cuenta aquí: ${inviting.link}`)}`}>Abrir WhatsApp</a>}
                <button type="button" className={ghostBtn} onClick={async () => {
                  try { await navigator.clipboard.writeText(inviting.link!); toast("Enlace copiado"); }
                  catch { toast("Selecciona y copia el enlace del campo.", false); }
                }}>Copiar enlace</button>
              </div>
            </> : <>
              <label className="block text-sm">Teléfono para WhatsApp (opcional)
                <input type="tel" className={input} placeholder="+34 …" autoComplete="tel" value={inviting.phone ?? ""} onChange={event => setInviting({ ...inviting, phone: event.target.value })} />
              </label>
              <button type="button" disabled={!!busy} className={primaryBtn} onClick={() => void call("invite", "PATCH", { id: inviting.id, invite: true, phone: inviting.phone })}>{busy === "invite" ? "Generando…" : "Generar enlace"}</button>
              </>}
            <button type="button" disabled={busy === "invite"} className={ghostBtn} onClick={() => setInviting(null)}>{inviting.link ? "Cerrar" : "Hacerlo después"}</button>
          </section>
        </div>
      </PanelPortal>}
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}

      <Card title={overview ? "Empleados" : "Usuarios y permisos"} description={overview ? "Consulta los miembros del equipo y su estado." : "Cada persona entra con su puesto y solo ve lo suyo. Ventas, informes y lo recaudado solo los ve quien tenga activado «Ve lo recaudado»."}>
        {overview && users && !adding && <div className="mb-4 flex justify-end"><button type="button" className={primaryBtn} onClick={() => setAdding(true)}>+ Añadir empleado</button></div>}
        {!adding ? (overview ? null : (
          <button type="button" onClick={() => setAdding(true)} className={`${primaryBtn} mt-4`}>
            + Añadir empleado
          </button>
        )) : (
          <div className="mb-4 rounded-2xl border border-[var(--p-line)] p-4">
            <p className="text-[15px] font-semibold">Nuevo empleado</p>
            <p className="text-xs text-[var(--p-muted)]">{overview ? "Para invitar por WhatsApp, añade su teléfono. El empleado usará su propio correo al activar la cuenta." : "Asigna el PIN desde la ficha del empleado. Si añades email, también se genera una contraseña temporal."}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(!overview || form.puesto === "GERENTE") && <label className="text-xs text-[var(--p-muted)]">
                {form.puesto === "GERENTE" ? "Email" : "Email (opcional)"}
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} autoComplete="off" placeholder="nombre@ejemplo.com" />
              </label>}
              {overview && form.puesto !== "GERENTE" && <label className="text-xs text-[var(--p-muted)]">
                Teléfono con prefijo (opcional)
                <input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className={input} placeholder="+34 …" autoComplete="tel" />
              </label>}
              <label className="text-xs text-[var(--p-muted)]">
                {form.email.trim() ? "Nombre (opcional)" : "Nombre"}
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} placeholder="Como lo llamáis en el local" />
              </label>
              <label className="text-xs text-[var(--p-muted)]">
                Puesto
                <NoraSelect value={form.puesto} onChange={(e) => setForm({ ...form, puesto: e.target.value as Puesto, ...(overview && { email: "" }), stationCategoryIds: null })} className={input}>
                  {PUESTOS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </NoraSelect>
              </label>
              {form.puesto !== "GERENTE" && stores.length > 1 && (
                <label className="text-xs text-[var(--p-muted)]">
                  Local
                  <NoraSelect value={form.storeId} onChange={(e) => setForm({ ...form, storeId: e.target.value })} className={input}>
                    <option value="">Todos los locales</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NoraSelect>
                </label>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--p-muted)]">{formHint}</p>
            {form.puesto === "CAMARERO" && <Toggle checked={form.canCharge} onChange={(v) => setForm({ ...form, canCharge: v })} label="Puede cobrar las mesas" />}
            {isStation(form.puesto) && (
              <div className="mt-3">
                <p className="mb-2 text-xs text-[var(--p-muted)]">Secciones que verá en Pedidos. Si no tocas nada, {form.puesto === "BARRA" ? "barra ve las bebidas" : "cocina ve todo menos las bebidas"}.</p>
                {form.stationCategoryIds ? (
                  <Sections categories={categories} value={form.stationCategoryIds} onChange={(ids) => setForm({ ...form, stationCategoryIds: ids })} />
                ) : (
                  <button type="button" onClick={() => setForm({ ...form, stationCategoryIds: [] })} className={`${ghostBtn} !px-3 !py-1.5 text-xs`}>
                    Elegir secciones
                  </button>
                )}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!!busy || (!form.email.trim() && (form.puesto === "GERENTE" || !form.name.trim()))}
                onClick={async () => {
                  const body = { email: form.email, phone: form.phone, name: form.name, puesto: form.puesto, storeId: form.storeId, canCharge: form.canCharge, ...(form.stationCategoryIds && { stationCategoryIds: form.stationCategoryIds }) };
                  if (await call("new", "POST", body, form.email.trim().toLowerCase())) {
                    setForm(empty);
                    setAdding(false);
                  }
                }}
                className={primaryBtn}
              >
                {busy === "new" ? "Creando…" : "Crear empleado"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForm(empty);
                  setAdding(false);
                }}
                className={ghostBtn}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {users && (
          <div className="mb-4 space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(workStates) as (keyof typeof workStates)[]).map((key) => (
                <button type="button" key={key} aria-pressed={status === key} onClick={() => setStatus(status === key ? "all" : key)} className={`min-w-0 rounded-2xl border p-3 text-left ${status === key ? "border-[var(--p-brand)]" : "border-transparent"} bg-[var(--p-bg)]`}><p className="text-xs text-[var(--p-muted)]">{workStates[key].label}</p><p className={`mt-1 text-xl font-semibold tabular-nums ${workStates[key].color}`}>{users.filter(u => workState(u) === key).length}</p></button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="Buscar empleados" placeholder="Buscar por nombre, teléfono o puesto" value={search} onChange={(e) => setSearch(e.target.value)} className={input} />
              <NoraSelect aria-label="Estado del empleado" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={input}><option value="all">Todos los estados</option>{Object.entries(workStates).map(([key, state]) => <option key={key} value={key}>{state.label}</option>)}</NoraSelect>
              <NoraSelect aria-label="Filtrar por local" className={input} value={storeFilter} onChange={e => setStoreFilter(e.target.value)}><option value="">Todos los locales</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</NoraSelect>
              <NoraSelect aria-label="Filtrar por puesto" value={positionFilter} onChange={e => setPositionFilter(e.target.value as typeof positionFilter)} className={input}><option value="all">Todos los puestos</option>{PUESTOS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</NoraSelect>
            </div>
            {overview && <NoraSelect aria-label="Filtrar por estado de acceso" value={accessFilter} onChange={e => setAccessFilter(e.target.value)} className={input}><option value="all">Todos los accesos</option>{["Cuenta activa", "Sin invitar", "Activación pendiente", "Enlace caducado"].map(label => <option key={label}>{label}</option>)}</NoraSelect>}
            {visibleUsers.length === 0 && <p className="py-4 text-center text-sm text-[var(--p-muted)]">No hay empleados que coincidan con los filtros.</p>}
          </div>
        )}
        {!users ? (
          <p className="text-sm text-[var(--p-muted)]">Cargando…</p>
        ) : (
          <ul className="space-y-2">
            {visibleUsers.map((u) => {
              const puesto = puestoOf(u);
              const editing = edit === u.id;
              const state = workStates[u.attendanceStatus === "WORKING" || u.attendanceStatus === "ON_BREAK" ? u.attendanceStatus : "OFF_SHIFT"];
              const title = u.name || u.email?.split("@")[0] || "Empleado";
              const meta = [
                storeName(u.storeId),
                puesto === "CAMARERO" ? (accessOf(u).cobrar ? "Puede cobrar" : "No cobra") : null,
                isStation(puesto) ? `Ve: ${sectionNames(u.stationCategoryIds).join(", ") || "ninguna sección"}` : null,
                accessOf(u).takings ? "Ve lo recaudado" : null,
                u.active && u.attendanceSince && workState(u) !== "OFF_SHIFT" ? `Desde ${new Date(u.attendanceSince).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" })}` : null,
              ].filter(Boolean);
              return (
                <li key={u.id} className={`rounded-2xl border border-[var(--p-line)] p-3 sm:p-4 ${u.active ? "" : "opacity-60"}`}>
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--p-brand-soft)] text-sm font-semibold text-[var(--p-brand)]">
                      {title.charAt(0).toUpperCase()}<span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full ring-2 ring-[var(--p-surface)] ${state.dot}`} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] font-semibold">
                        <span className="truncate">{title}</span>
                        {u.me && <span className="text-sm font-normal text-[var(--p-muted)]">(tú)</span>}
                        <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold text-[var(--p-ink)]">{puestoName(puesto)}</span>
                        <span className={`text-xs font-semibold ${state.color}`}>{state.label}</span>
                        {overview && u.active && <span className="text-xs font-medium text-[var(--p-muted)]">{accountState(u)}</span>}
                        {!u.active && <span className="text-xs font-semibold text-red-700">Cuenta desactivada</span>}
                      </p>
                      <p className="truncate text-xs text-[var(--p-muted)]">{editing ? u.email : meta.join(" · ")}</p>
                      {editing && <p className="line-clamp-2 text-xs text-[var(--p-muted)]">{meta.join(" · ")}</p>}
                      {u.attendanceTotals && <p className="mt-1 break-words text-xs text-[var(--p-muted)]">{`Entrada ${new Date(u.attendanceTotals.entry).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })} · ${attendanceDuration(u.attendanceTotals.work)} efectivas · ${attendanceDuration(u.attendanceTotals.breaks)} de pausa`}</p>}
                    </div>
                    {overview ? <button type="button" className={ghostBtn} aria-expanded={editing} onClick={() => setEdit(editing ? null : u.id)}>{editing ? "Cerrar ficha" : "Ver ficha"}</button> : u.me ? (
                      <a href="#mi-contrasena" className="shrink-0 text-xs font-semibold text-[var(--p-muted)] hover:text-[var(--p-ink)]">
                        Mi contraseña
                      </a>
                    ) : (
                      <button type="button" onClick={() => { setPin(""); setEdit(editing ? null : u.id); }} aria-expanded={editing} className={`${ghostBtn} !min-h-10 shrink-0 !px-4 !py-0 text-sm`}>
                        <span className="inline-flex items-center gap-2">{editing ? "Cerrar" : "Editar"}<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-4 w-4 transition-transform ${editing ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
                      </button>
                    )}
                  </div>

                  {overview && editing && <div className="mt-3 space-y-3">
                    <dl className="grid gap-2 break-words text-sm sm:grid-cols-2"><div><dt>Puesto</dt><dd>{puestoName(puesto)}</dd></div><div><dt>Local</dt><dd>{storeName(u.storeId)}</dd></div><div><dt>Correo</dt><dd>{u.email || "Sin correo"}</dd></div><div><dt>Teléfono</dt><dd>{u.employeePhone || "Sin teléfono"}</dd></div></dl>
                    {u.active && !u.email && u.role === "STORE_MANAGER" && <button type="button" className={primaryBtn} onClick={() => setInviting({ id: u.id, name: title, phone: u.employeePhone })}>{u.employeeInviteExpiresAt ? "Crear nuevo enlace" : "Invitar a NorApp"}</button>}
                  </div>}
                  {!overview && editing && (
                    <div className="mt-4 border-t border-[var(--p-line)] pt-4">
                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                      <div className="min-w-0 space-y-3">
                      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Puesto y acceso</p>
                      <div className="grid gap-3">
                        <label className="text-xs text-[var(--p-muted)]">
                          Puesto
                          <NoraSelect value={puesto} onChange={(e) => call(`puesto-${u.id}`, "PATCH", { id: u.id, puesto: e.target.value })} disabled={!!busy} className={`${input} mt-1 w-full !bg-[var(--p-bg)] !border !border-[var(--p-line)]`}>
                            {PUESTOS.map((p) => (
                              <option key={p.key} value={p.key}>
                                {p.label}
                              </option>
                            ))}
                          </NoraSelect>
                        </label>
                        {u.role === "STORE_MANAGER" && stores.length > 1 && (
                          <label className="text-xs text-[var(--p-muted)]">
                            Local
                            <NoraSelect value={u.storeId ?? ""} onChange={(e) => call(`store-${u.id}`, "PATCH", { id: u.id, storeId: e.target.value })} disabled={!!busy} className={`${input} bg-[var(--p-surface)]`}>
                              <option value="">Todos los locales</option>
                              {stores.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </NoraSelect>
                          </label>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-[var(--p-muted)]">{PUESTOS.find((p) => p.key === puesto)!.hint}</p>
                      <div className="rounded-xl border border-[var(--p-line)] px-3 pb-3">
                        <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Permisos</p>
                      <div className="mt-2 divide-y divide-[var(--p-line)]">
                        {u.role === "STORE_MANAGER" && (Object.keys(EMPLOYEE_PERMISSIONS) as EmployeePermission[]).map((key) => (
                          <Toggle key={key} checked={key === "anular" ? canCancelOrder(u) : accessOf(u)[key]} onChange={(value) => !busy && call(`permission-${u.id}`, "PATCH", { id: u.id, employeePermissions: { ...u.employeePermissions, [key]: value } })} label={EMPLOYEE_PERMISSIONS[key]} />
                        ))}
                        {u.role !== "STORE_MANAGER" && <Toggle checked={u.seesTakings} onChange={(v) => !busy && call(`takings-${u.id}`, "PATCH", { id: u.id, seesTakings: v })} label="Ve lo recaudado" hint="Ventas del día, informes y caja." />}
                      </div>
                      {u.role === "STORE_MANAGER" && Object.keys(u.employeePermissions ?? {}).length > 0 &&
                        <button type="button" disabled={!!busy} onClick={() => call(`permission-${u.id}`, "PATCH", { id: u.id, employeePermissions: {} })} className={`${ghostBtn} mt-2 !min-h-10 !px-4 !py-0 text-sm`}>
                          Restaurar permisos del puesto
                        </button>
                      }
                      </div>
                      {isStation(puesto) && (
                        <div className="mt-2">
                          <p className="mb-2 text-xs text-[var(--p-muted)]">Secciones de la carta que {puesto === "COCINA" ? "cocina" : "barra"} ve en Pedidos:</p>
                          <Sections categories={categories} value={u.stationCategoryIds} disabled={!!busy} onChange={(ids) => call(`sec-${u.id}`, "PATCH", { id: u.id, stationCategoryIds: ids })} />
                        </div>
                      )}
                      </div>
                      <div className="min-w-0 space-y-3 rounded-xl border border-[var(--p-line)] p-3 sm:p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Seguridad y acceso</p>
                      {u.role === "STORE_MANAGER" && (
                        <form className="space-y-2" onSubmit={async (event) => {
                          event.preventDefault();
                          const form = event.currentTarget;
                          const cashPin = new FormData(form).get("cashPin");
                          if (await call(`pin-${u.id}`, "PATCH", { id: u.id, cashPin })) {
                            form.reset();
                            setPin("");
                            toast("PIN de Caja guardado", true);
                          }
                        }}>
                          <p className="text-sm font-semibold">PIN de Caja</p>
                          <p className="text-xs text-[var(--p-muted)]">{u.hasCashPin ? "PIN configurado" : "Sin PIN configurado"} · 4 cifras</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <PinFields value={pin} onChange={setPin} name="cashPin" disabled={!!busy} />
                            <button type="submit" disabled={!!busy || pin.length !== 4} className={`${ghostBtn} !min-h-10 !px-4 !py-0 text-sm`}>{u.hasCashPin ? "Cambiar PIN" : "Asignar PIN"}</button>
                            {u.hasCashPin && <button type="button" disabled={!!busy} onClick={async () => {
                              if (await ask("¿Quitar el PIN de empleado de este empleado?")) await call(`pin-${u.id}`, "PATCH", { id: u.id, cashPin: null });
                            }} className="min-h-10 px-3 text-sm text-red-700">Quitar PIN</button>}
                          </div>
                        </form>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--p-line)] pt-3">
                        {u.email && <button type="button" disabled={!!busy} onClick={async () => (await ask(`¿Crear una contraseña nueva para ${u.email}?`)) && call(`pw-${u.id}`, "PATCH", { id: u.id, resetPassword: true }, u.email ?? undefined)} className={`${ghostBtn} !min-h-10 !px-4 !py-0 text-sm`}>
                          Restablecer contraseña
                        </button>}
                        <button
                          type="button"
                          disabled={!!busy}
                          onClick={async () => (u.active ? await ask(`¿Desactivar a ${title}? No podrá entrar hasta que lo vuelvas a activar.`, { confirm: "Desactivar", danger: true }) : true) && call(`act-${u.id}`, "PATCH", { id: u.id, active: !u.active })}
                          className={`p-press min-h-10 rounded-full px-4 text-sm font-semibold ${u.active ? "text-red-600 hover:bg-red-50" : "bg-[var(--p-brand)] text-white"}`}
                        >
                          {u.active ? "Desactivar" : "Activar"}
                        </button>
                      </div>
                      </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Msg msg={msg} />

      </Card>

      {!overview && <><Card title="Qué ve cada puesto" description="Así se reparten las tareas. El gerente puede cambiar el puesto de cualquiera cuando quiera, y vale al momento.">
        <button type="button" onClick={() => setShowMatrix((v) => !v)} aria-expanded={showMatrix} className={`${primaryBtn} !min-h-11 !px-4 !py-0 text-sm inline-flex items-center gap-2 transition-transform active:scale-[0.97]`}>
          {showMatrix ? "Ocultar la tabla" : "Ver la tabla de permisos"} <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-4 w-4 transition-transform ${showMatrix ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6"/></svg>
        </button>
        {showMatrix && (
        <>
        <div className="-mx-1 mt-3 overflow-x-auto px-1">
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="text-left text-xs text-[var(--p-muted)]">
                <th className="py-2 pr-3 font-semibold"> </th>
                {PUESTOS.map((p) => (
                  <th key={p.key} className="px-2 py-2 text-center font-semibold">
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--p-line)]">
              {MATRIX.map((row) => (
                <tr key={row.label}>
                  <td className="py-2 pr-3">{row.label}</td>
                  {PUESTOS.map((p) => (
                    <td key={p.key} className="px-2 py-2 text-center" aria-label={row.on.includes(p.key) ? "Sí" : "No"}>
                      {row.on.includes(p.key) ? <span className="font-bold text-emerald-700">✓</span> : <span className="text-[var(--p-muted)]">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-[var(--p-muted)]">Cocina y barra solo ven las líneas de sus secciones y solo pueden marcar «preparando» y «listo». El camarero cobra si tiene marcado «Puede cobrar».</p>
        </>
        )}
      </Card>

      <Card title="Actividad del equipo" description="Últimas 50 operaciones del restaurante.">
        <button type="button" disabled={activityLoading} aria-busy={activityLoading} className={`${primaryBtn} !min-h-11 !px-4 !py-0 text-sm inline-flex items-center gap-2 transition-transform active:scale-[0.97] disabled:opacity-60`} onClick={loadActivity}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-4 w-4 ${activityLoading ? "animate-spin" : ""}`}><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 8a7 7 0 0 1 12-2l2 6M4 12l2 6a7 7 0 0 0 12-2"/></svg>
          {activityLoading ? "Actualizando…" : activity ? "Actualizar actividad" : "Ver actividad"}
        </button>
        <p role="status" className="mt-2 text-xs text-[var(--p-muted)]">{activityLoading ? "Consultando las últimas operaciones…" : activityUpdatedAt && !activityError ? `Actualizado a las ${activityUpdatedAt.toLocaleTimeString("es-ES")}` : ""}</p>
        {activityError && <p role="alert" className="mt-2 text-sm text-[var(--p-accent)]">No se pudo cargar la actividad.</p>}
        {activity?.length === 0 && <p className="mt-3 text-sm text-[var(--p-muted)]">Aún no hay operaciones registradas.</p>}
        {activity && activity.length > 0 && (
          <ul className="mt-3 divide-y divide-[var(--p-line)]">
            {activity.map((event) => {
              const actor = users?.find((user) => user.id === event.employeeId);
              return (
                <li key={event.id} className="grid gap-1 py-2 text-sm sm:grid-cols-[1fr_auto]">
                  <div>
                    <p className="font-semibold">{activityLabel[event.action] ?? event.action}</p>
                    {event.action === "TABLE_ROUND_COURTESY" && event.details?.reason && (
                      <p className="break-words text-sm">
                        {event.details.orderNumber != null && `Cuenta nº ${event.details.orderNumber} · `}Ronda {event.details.round} · {event.details.reason}
                      </p>
                    )}
                    <p className="text-[var(--p-muted)]">{actor?.name || actor?.email || "Usuario del panel"} · {event.storeId ? storeName(event.storeId) : "Restaurante"}</p>
                  </div>
                  <time dateTime={event.createdAt} className="text-xs tabular-nums text-[var(--p-muted)]">{new Date(event.createdAt).toLocaleString("es-ES")}</time>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div id="mi-contrasena" className="scroll-mt-24">
      <Card title="Mi contraseña" description="Al menos 10 caracteres.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-[var(--p-muted)]">
            Contraseña actual
            <input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={input} autoComplete="current-password" />
          </label>
          <label className="text-xs text-[var(--p-muted)]">
            Nueva contraseña
            <input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={input} autoComplete="new-password" />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" disabled={!pw.current || pw.next.length < 10} onClick={changePassword} className={primaryBtn}>
            Cambiar contraseña
          </button>
        </div>
      </Card>
      </div></>}
    </div>
  );
}

function SecretDialog({ secret, onClose }: { secret: { email: string; password: string; emailed: boolean }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <PanelPortal>
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Contraseña nueva">
        <div aria-hidden className="absolute inset-0 bg-black/45" />
        <div className="relative w-full max-w-sm rounded-[24px] bg-[var(--p-surface)] p-6 text-[var(--p-ink)] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)]">
          <p className="text-lg font-semibold">Contraseña de {secret.email}</p>
          <p className="mt-1 text-sm text-[var(--p-muted)]">Apúntala ahora: no se vuelve a mostrar.</p>
          <p className="mt-4 select-all break-all rounded-2xl bg-[var(--p-bg)] px-4 py-3 text-center font-mono text-xl font-semibold tracking-wide">{secret.password}</p>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(secret.password).then(() => setCopied(true), () => setCopied(false));
            }}
            className="p-press mt-3 min-h-12 w-full rounded-full bg-black/[0.05] text-sm font-semibold"
          >
            {copied ? "✓ Copiada" : "Copiar"}
          </button>
          <p className="mt-3 text-xs text-[var(--p-muted)]">{secret.emailed ? "También se la hemos enviado a su email. " : "Dásela a esa persona en mano. "}Entra con su email y esta contraseña, y puede cambiarla en «Mi cuenta».</p>
          <button type="button" onClick={onClose} className="p-press mt-4 min-h-12 w-full rounded-full bg-[var(--p-brand)] text-[15px] font-semibold text-[var(--p-on-brand)]">
            Ya la he apuntado
          </button>
        </div>
      </div>
    </PanelPortal>
  );
}
