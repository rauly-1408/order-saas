"use client";
import NoraSelect from "@/app/components/NoraSelect";

import PinFields from "../../../PinFields";
import { attendanceDuration } from "@/app/lib/attendance";
import { ask } from "@/app/lib/dialog";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Clock3, MailPlus, Search, UserPlus, Users, UserRoundX, X } from "lucide-react";
import { accessOf, canCancelOrder, defaultStationCategories, EMPLOYEE_PERMISSIONS, PUESTOS, puestoOf, type EmployeePermission, type EmployeePermissions, type Puesto } from "@/app/lib/roles";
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

type EmployeeChanges = {
  puesto?: Puesto;
  storeId?: string;
  employeePermissions?: EmployeePermissions;
  seesTakings?: boolean;
  stationCategoryIds?: string[];
  active?: boolean;
  cashPin?: string | null;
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
  const [overviewFilter, setOverviewFilter] = useState<"all" | "working" | "invite" | "disabled">("all");
  const [accessFilter, setAccessFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | keyof typeof workStates>("all");
  const [storeFilter, setStoreFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState<"all" | Puesto>("all");
  const [showMatrix, setShowMatrix] = useState(false); // la tabla de permisos, plegada
  const [secret, setSecret] = useState<{ email: string; password: string; emailed: boolean } | null>(null);
  const [changes, setChanges] = useState<EmployeeChanges>({});
  const pending = Object.keys(changes).length > 0;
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
          return fresh ? { ...u, attendanceStatus: fresh.attendanceStatus, attendanceSince: fresh.attendanceSince, attendanceTotals: fresh.attendanceTotals, active: fresh.active, employeePhone: fresh.employeePhone, email: fresh.email, employeeInviteExpiresAt: fresh.employeeInviteExpiresAt, employeeInviteExpired: fresh.employeeInviteExpired, hasCashPin: fresh.hasCashPin } : u;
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
      const error = e instanceof Error ? e.message : "Algo ha fallado";
      if (kind === "employee-save" || (overview && (kind === "new" || kind === "invite"))) setMsg({ ok: false, text: error });
      else toast(error, false);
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
  const accountState = (u: User) => !u.active ? "Desactivada" : u.email ? "Cuenta activa" : !u.employeeInviteExpiresAt ? "Sin invitar" :
    u.employeeInviteExpired ? "Enlace caducado" : "Activación pendiente";
  const summary = [
    { key: "all", label: "Empleados", icon: Users, matches: () => true },
    { key: "working", label: "En turno", icon: Clock3, matches: (u: User) => u.active && (workState(u) === "WORKING" || workState(u) === "ON_BREAK") },
    { key: "invite", label: "Por invitar", icon: MailPlus, matches: (u: User) => u.active && !u.email && (!u.employeeInviteExpiresAt || u.employeeInviteExpired) },
    { key: "disabled", label: "Desactivados", icon: UserRoundX, matches: (u: User) => !u.active },
  ] as const;
  const selectedSummary = summary.find(item => item.key === overviewFilter) ?? summary[0];
  const visibleUsers = (users ?? []).filter((u) => (!overview || (selectedSummary.matches(u) && (accessFilter === "all" || accountState(u) === accessFilter))) && (status === "all" || workState(u) === status) && (positionFilter === "all" || puestoOf(u) === positionFilter) && (!storeFilter || u.storeId === storeFilter) && `${u.name ?? ""} ${u.email ?? ""} ${u.employeePhone ?? ""} ${puestoName(puestoOf(u))}`.toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es")));
  const formHint = PUESTOS.find((p) => p.key === form.puesto)!.hint;

  function stage(patch: EmployeeChanges) {
    setChanges(current => Object.fromEntries(Object.entries({ ...current, ...patch }).filter(([, value]) => value !== undefined)));
    setMsg(null);
  }

  async function changeEditor(id: string | null) {
    if (busy || (pending && !(await ask("¿Descartar los cambios sin guardar?", { confirm: "Descartar cambios" })))) return;
    setChanges({});
    setMsg(null);
    setEdit(id);
  }

  const closeAdd = () => { setForm(empty); setAdding(false); setMsg(null); };
  const employeeForm = adding && (
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const body = { email: form.email, phone: form.puesto === "GERENTE" ? "" : form.phone, name: form.name, puesto: form.puesto, storeId: form.storeId, canCharge: form.canCharge, ...(form.stationCategoryIds && { stationCategoryIds: form.stationCategoryIds }) };
      if (await call("new", "POST", body, form.email.trim().toLowerCase())) {
        closeAdd();
        setOverviewFilter("all");
        setAccessFilter("all");
        setPositionFilter("all");
        setStoreFilter("");
        setSearch("");
      }
    }} className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Puesto</legend>
        <div className="flex flex-wrap gap-2">
          {PUESTOS.map(p => <button key={p.key} type="button" aria-pressed={form.puesto === p.key}
            className={form.puesto === p.key ? primaryBtn : ghostBtn}
            onClick={() => setForm({ ...form, puesto: p.key, ...(overview && { email: "" }), stationCategoryIds: null })}>{p.label}</button>)}
        </div>
        <p className="mt-2 text-xs text-[var(--p-muted)]">{formHint}</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Nombre y apellidos
          <input required={!form.email.trim()} name="name" autoComplete="name" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} className={input} />
        </label>
        {overview && form.puesto !== "GERENTE" && <label className="text-sm font-medium">Teléfono (opcional)
          <input type="tel" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} className={input} placeholder="+34 …" autoComplete="tel" />
        </label>}
        {(!overview || form.puesto === "GERENTE") && <label className="text-sm font-medium">{form.puesto === "GERENTE" ? "Correo electrónico" : "Correo electrónico (opcional)"}
          <input required={form.puesto === "GERENTE"} type="email" autoComplete="off" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} className={input} />
        </label>}
        {form.puesto !== "GERENTE" && stores.length > 1 && <label className="text-sm font-medium">Local
          <NoraSelect value={form.storeId} onChange={event => setForm({ ...form, storeId: event.target.value })} className={input}>
            <option value="">Todos los locales</option>
            {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
          </NoraSelect>
        </label>}
      </div>
      {form.puesto === "CAMARERO" && <Toggle checked={form.canCharge} onChange={canCharge => setForm({ ...form, canCharge })} label="Puede cobrar las mesas" />}
      {isStation(form.puesto) && <details>
        <summary className="cursor-pointer text-sm font-medium">Secciones de pedidos</summary>
        <div className="mt-2">
          <Sections categories={categories} value={form.stationCategoryIds ?? defaultStationCategories(form.puesto, categories)} onChange={stationCategoryIds => setForm({ ...form, stationCategoryIds })} />
        </div>
      </details>}
      {overview && <Msg msg={msg} />}
      <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--p-line)] pt-4">
        <button type="button" className={ghostBtn} onClick={closeAdd} disabled={busy === "new"}>Cancelar</button>
        <button className={primaryBtn} disabled={!!busy}>{busy === "new" ? "Creando…" : "Crear empleado"}</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-5">
      {inviting && <EmployeeDialog title={inviting.link ? "Invitación lista" : `Dar acceso a ${inviting.name}`} busy={busy === "invite"} onClose={() => { setInviting(null); setMsg(null); }}>
        <div className="space-y-4">
          <p className="text-sm text-[var(--p-muted)]">{inviting.link
            ? `Comparte este enlace con ${inviting.name}. Caduca en 48 horas y solo se puede usar una vez.`
            : "El empleado creará su cuenta y elegirá su PIN desde el enlace de invitación."}</p>
          {inviting.link ? <>
            <input aria-label="Enlace de activación" readOnly value={inviting.link} onFocus={event => event.currentTarget.select()} className={input} />
            <div className="flex flex-wrap gap-2">
              {inviting.phone && <a className={primaryBtn} target="_blank" rel="noopener noreferrer" href={`https://wa.me/${inviting.phone.slice(1)}?text=${encodeURIComponent(`Hola ${inviting.name}, tienes una invitación a NorApp. Activa tu cuenta aquí: ${inviting.link}`)}`}>Abrir WhatsApp</a>}
              <button type="button" className={inviting.phone ? ghostBtn : primaryBtn} onClick={async () => {
                try { await navigator.clipboard.writeText(inviting.link!); setMsg({ ok: true, text: "Enlace copiado" }); }
                catch { setMsg({ ok: false, text: "Selecciona y copia el enlace del campo." }); }
              }}>Copiar enlace</button>
            </div>
          </> : <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!busy) void call("invite", "PATCH", { id: inviting.id, invite: true, phone: inviting.phone }); }}>
            <label className="block text-sm font-medium">Teléfono para WhatsApp (opcional)
              <input type="tel" className={input} placeholder="+34 …" autoComplete="tel" value={inviting.phone ?? ""} onChange={event => setInviting({ ...inviting, phone: event.target.value })} />
            </label>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--p-line)] pt-4">
              <button type="button" className={ghostBtn} disabled={!!busy} onClick={() => { setInviting(null); setMsg(null); }}>Hacerlo después</button>
              <button disabled={!!busy} className={primaryBtn}>{busy === "invite" ? "Generando…" : "Crear enlace de invitación"}</button>
            </div>
          </form>}
          <Msg msg={msg} />
        </div>
      </EmployeeDialog>}
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}

      {overview && adding && <EmployeeDialog title="Nuevo empleado" onClose={closeAdd} busy={busy === "new"}>{employeeForm}</EmployeeDialog>}
      {overview ? <>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Empleados</h2>
          <button type="button" className={primaryBtn} disabled={!users} onClick={() => setAdding(true)}><UserPlus size={17} aria-hidden />Añadir empleado</button>
        </header>
        {users && <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summary.map(({ key, label, icon: Icon, matches }) => <button type="button" key={key} aria-pressed={overviewFilter === key} onClick={() => { setOverviewFilter(key); setAccessFilter("all"); }}
              className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left sm:p-4 ${overviewFilter === key ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)]" : "border-[var(--p-line)] bg-[var(--p-surface)]"}`}>
              <Icon size={20} className="hidden shrink-0 text-[var(--p-brand)] sm:block" aria-hidden />
              <span><span className="block text-xl font-semibold tabular-nums">{users.filter(matches).length}</span><span className="block text-xs font-medium text-[var(--p-muted)]">{label}</span></span>
            </button>)}
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
            <div className={`grid grid-cols-2 gap-2 border-b border-[var(--p-line)] p-3 sm:p-4 ${stores.length > 1 ? "lg:grid-cols-[minmax(12rem,2fr)_1fr_1fr_1fr]" : "lg:grid-cols-[minmax(12rem,2fr)_1fr_1fr]"}`}>
              <label className="relative col-span-2 lg:col-span-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)]" aria-hidden />
                <input aria-label="Buscar empleados" placeholder="Nombre, teléfono o correo" value={search} onChange={event => setSearch(event.target.value)} className={`${input} !mt-0 !pl-9`} />
              </label>
              <NoraSelect chevronIcon aria-label="Puesto" value={positionFilter} onChange={event => setPositionFilter(event.target.value as typeof positionFilter)} className={`${input} !mt-0`}>
                <option value="all">Cualquier puesto</option>{PUESTOS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
              </NoraSelect>
              <NoraSelect chevronIcon aria-label="Acceso" value={accessFilter} onChange={event => setAccessFilter(event.target.value)} className={`${input} !mt-0`}>
                <option value="all">Cualquier acceso</option>{["Cuenta activa", "Sin invitar", "Activación pendiente", "Enlace caducado", "Desactivada"].map(label => <option key={label}>{label}</option>)}
              </NoraSelect>
              {stores.length > 1 && <NoraSelect aria-label="Local" value={storeFilter} onChange={event => setStoreFilter(event.target.value)} className={`${input} !mt-0`}>
                <option value="">Todos los locales</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
              </NoraSelect>}
            </div>
            {visibleUsers.length === 0 ? <div className="px-4 py-10 text-center text-sm text-[var(--p-muted)]">
              {users.length === 0 ? "Aún no hay empleados. Pulsa «Añadir empleado» para empezar." : <>
                <p>No hay empleados que coincidan con los filtros.</p>
                <button type="button" className={`${ghostBtn} mt-3`} onClick={() => { setOverviewFilter("all"); setSearch(""); setAccessFilter("all"); setPositionFilter("all"); setStoreFilter(""); }}>Restablecer filtros</button>
              </>}
            </div> : <table className="w-full table-fixed text-left text-sm">
              <thead className="bg-[var(--p-bg)] text-xs text-[var(--p-muted)]"><tr>
                <th scope="col" className="w-1/2 px-3 py-3 font-medium sm:w-[34%] sm:px-4">Empleado</th>
                <th scope="col" className="hidden w-[22%] px-3 py-3 font-medium sm:table-cell">Teléfono</th>
                <th scope="col" className="hidden w-[20%] px-3 py-3 font-medium sm:table-cell">Jornada</th>
                <th scope="col" className="px-3 py-3 font-medium">Acceso</th>
              </tr></thead>
              <tbody className="divide-y divide-[var(--p-line)]">
                {visibleUsers.map(u => {
                  const name = u.name || u.email?.split("@")[0] || "Empleado";
                  const state = workStates[workState(u)];
                  return <tr key={u.id} className="hover:bg-[var(--p-bg)]">
                    <th scope="row" className="px-3 py-3 font-normal sm:px-4">
                      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                        <span aria-hidden className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--p-brand-soft)] font-semibold text-[var(--p-brand)] sm:grid">{name.charAt(0).toUpperCase()}</span>
                        <div className="min-w-0"><span className="block break-words font-semibold">{name}</span><span className="block text-xs text-[var(--p-muted)]">{puestoName(puestoOf(u))}{stores.length > 1 && ` · ${storeName(u.storeId)}`}</span><span className={`block text-xs sm:hidden ${state.color}`}>{state.label}</span></div>
                      </div>
                    </th>
                    <td className="hidden break-words px-3 py-3 tabular-nums sm:table-cell">{u.employeePhone || "—"}</td>
                    <td className={`hidden px-3 py-3 sm:table-cell ${state.color}`}>{state.label}</td>
                    <td className="px-3 py-2">
                      <button type="button" className="flex min-h-11 w-full items-center justify-between gap-1 text-left" aria-label={`Abrir ficha de ${name}`} onClick={() => setEdit(u.id)}>
                        <span className={`rounded-lg px-2 py-1 text-xs font-medium ${!u.active ? "bg-[var(--p-bg)] text-[var(--p-muted)]" : u.email ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-800"}`}>{accountState(u)}</span>
                        <ChevronRight className="shrink-0 text-[var(--p-muted)]" size={16} aria-hidden />
                      </button>
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>}
          </div>
          {users.filter(u => u.id === edit).map(u => <EmployeeDialog key={u.id} title={u.name || u.email || "Empleado"} onClose={() => setEdit(null)}>
            <dl className="grid grid-cols-2 gap-4 break-words text-sm">
              {[
                ["Puesto", puestoName(puestoOf(u))], ["Local", storeName(u.storeId)],
                ["Teléfono", u.employeePhone || "Sin teléfono"], ["Correo", u.email || "Sin correo"],
                ["Jornada", workStates[workState(u)].label], ["Acceso", accountState(u)],
              ].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--p-muted)]">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>)}
            </dl>
            {u.active && !u.email && u.role === "STORE_MANAGER" && <button type="button" className={`${primaryBtn} mt-5`} onClick={() => { setEdit(null); setInviting({ id: u.id, name: u.name || "Empleado", phone: u.employeePhone }); }}>{u.employeeInviteExpiresAt ? "Crear nuevo enlace" : "Invitar a NorApp"}</button>}
          </EmployeeDialog>)}
        </>}
        {!users && !msg && <p role="status" className="text-sm text-[var(--p-muted)]">Cargando empleados…</p>}
        {!inviting && !adding && <Msg msg={msg} />}
      </> : <Card title="Usuarios y permisos" description="Gestiona los accesos y permisos de cada puesto.">
        {adding ? <div className="mb-4">{employeeForm}</div> : <button type="button" className={`${primaryBtn} mb-4`} onClick={() => setAdding(true)}>Añadir empleado</button>}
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
              const draft = editing ? changes : {};
              const chosen = draft.puesto ?? puesto;
              const employee = chosen !== "GERENTE";
              const preview = {
                ...u,
                role: employee ? "STORE_MANAGER" : "TENANT_ADMIN",
                position: employee ? chosen : null,
                employeePermissions: draft.employeePermissions ?? u.employeePermissions,
              };
              const stationIds = draft.stationCategoryIds ?? (chosen === puesto ? u.stationCategoryIds :
                chosen === "COCINA" || chosen === "BARRA" ? defaultStationCategories(chosen, categories) : []);
              const pin = draft.cashPin ?? "";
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
                        {!u.active && <span className="text-xs font-semibold text-red-700">Cuenta desactivada</span>}
                      </p>
                      <p className="truncate text-xs text-[var(--p-muted)]">{editing ? u.email : meta.join(" · ")}</p>
                      {editing && <p className="line-clamp-2 text-xs text-[var(--p-muted)]">{meta.join(" · ")}</p>}
                      {u.attendanceTotals && <p className="mt-1 break-words text-xs text-[var(--p-muted)]">{`Entrada ${new Date(u.attendanceTotals.entry).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })} · ${attendanceDuration(u.attendanceTotals.work)} efectivas · ${attendanceDuration(u.attendanceTotals.breaks)} de pausa`}</p>}
                    </div>
                    {u.me ? (
                      <a href="#mi-contrasena" className="shrink-0 text-xs font-semibold text-[var(--p-muted)] hover:text-[var(--p-ink)]">
                        Mi contraseña
                      </a>
                    ) : (
                      <button type="button" disabled={!!busy} onClick={() => void changeEditor(editing ? null : u.id)} aria-expanded={editing} className={`${ghostBtn} !min-h-10 shrink-0 !px-4 !py-0 text-sm`}>
                        <span className="inline-flex items-center gap-2">{editing ? "Cerrar" : "Editar"}<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-4 w-4 transition-transform ${editing ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
                      </button>
                    )}
                  </div>

                  {editing && (
                    <div className="mt-4 border-t border-[var(--p-line)] pt-4">
                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                      <div className="min-w-0 space-y-3">
                      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Puesto y acceso</p>
                      <div className="grid gap-3">
                        <label className="text-xs text-[var(--p-muted)]">
                          Puesto
                          <NoraSelect value={chosen} onChange={event => { const next = event.target.value as Puesto; stage({ puesto: next === puesto ? undefined : next, stationCategoryIds: undefined }); }} disabled={!!busy} className={`${input} mt-1 w-full !bg-[var(--p-bg)] !border !border-[var(--p-line)]`}>
                            {PUESTOS.map((p) => (
                              <option key={p.key} value={p.key}>
                                {p.label}
                              </option>
                            ))}
                          </NoraSelect>
                        </label>
                        {employee && stores.length > 1 && (
                          <label className="text-xs text-[var(--p-muted)]">
                            Local
                            <NoraSelect value={draft.storeId ?? u.storeId ?? ""} onChange={event => stage({ storeId: event.target.value })} disabled={!!busy} className={`${input} bg-[var(--p-surface)]`}>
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
                      <p className="mt-2 text-xs text-[var(--p-muted)]">{PUESTOS.find((p) => p.key === chosen)!.hint}</p>
                      <div className="rounded-xl border border-[var(--p-line)] px-3 pb-3">
                        <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Permisos</p>
                      <div className="mt-2 divide-y divide-[var(--p-line)]">
                        {employee && (Object.keys(EMPLOYEE_PERMISSIONS) as EmployeePermission[]).map((key) => (
                          <Toggle key={key} checked={key === "anular" ? canCancelOrder(preview) : accessOf(preview)[key]} onChange={(value) => !busy && stage({ employeePermissions: { ...preview.employeePermissions, [key]: value } })} label={EMPLOYEE_PERMISSIONS[key]} />
                        ))}
                        {!employee && <Toggle checked={draft.seesTakings ?? u.seesTakings} onChange={value => !busy && stage({ seesTakings: value })} label="Ve lo recaudado" hint="Ventas del día, informes y caja." />}
                      </div>
                      {employee && Object.keys(preview.employeePermissions ?? {}).length > 0 &&
                        <button type="button" disabled={!!busy} onClick={() => stage({ employeePermissions: {} })} className={`${ghostBtn} mt-2 !min-h-10 !px-4 !py-0 text-sm`}>
                          Restaurar permisos del puesto
                        </button>
                      }
                      </div>
                      {isStation(chosen) && (
                        <div className="mt-2">
                          <p className="mb-2 text-xs text-[var(--p-muted)]">Secciones de la carta que {chosen === "COCINA" ? "cocina" : "barra"} ve en Pedidos:</p>
                          <Sections categories={categories} value={stationIds} disabled={!!busy} onChange={stationCategoryIds => stage({ stationCategoryIds })} />
                        </div>
                      )}
                      </div>
                      <div className="min-w-0 space-y-3 rounded-xl border border-[var(--p-line)] p-3 sm:p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Seguridad y acceso</p>
                      {employee && (
                        <div className="space-y-2">
                          <p className="text-sm font-semibold">PIN de Caja</p>
                          <p className="text-xs text-[var(--p-muted)]">{draft.cashPin === null ? "Se quitará al guardar" : u.hasCashPin ? "PIN configurado" : "Sin PIN configurado"} · 4 cifras</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <PinFields value={pin} onChange={value => stage({ cashPin: value || undefined })} disabled={!!busy} />
                            {u.hasCashPin && draft.cashPin !== null && <button type="button" disabled={!!busy} onClick={() => stage({ cashPin: null })} className="min-h-10 px-3 text-sm text-red-700">Quitar PIN</button>}
                          </div>
                          {pin && pin.length < 4 && <p className="text-xs text-[var(--p-muted)]">Completa las cuatro cifras para guardar.</p>}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--p-line)] pt-3">
                        {u.email && <button type="button" disabled={!!busy} onClick={async () => (await ask(`¿Crear una contraseña nueva para ${u.email}?`)) && call(`pw-${u.id}`, "PATCH", { id: u.id, resetPassword: true }, u.email ?? undefined)} className={`${ghostBtn} !min-h-10 !px-4 !py-0 text-sm`}>
                          Restablecer contraseña
                        </button>}
                        <button
                          type="button"
                          disabled={!!busy}
                          onClick={() => stage({ active: !(draft.active ?? u.active) })}
                          className={`p-press min-h-10 rounded-full px-4 text-sm font-semibold ${(draft.active ?? u.active) ? "text-red-600 hover:bg-red-50" : "bg-[var(--p-brand)] text-white"}`}
                        >
                          {(draft.active ?? u.active) ? "Desactivar" : "Activar"}
                        </button>
                      </div>
                      </div>
                      </div>
                      <div className="sticky bottom-2 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3 shadow-sm">
                        <p role="status" className="text-sm font-medium">{pending ? "Cambios sin guardar" : "Sin cambios pendientes"}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={ghostBtn} disabled={!pending || !!busy} onClick={() => { setChanges({}); setMsg(null); }}>Descartar</button>
                          <button type="button" className={primaryBtn} disabled={!pending || !!busy || (employee && pin.length > 0 && pin.length !== 4)} onClick={async () => {
                            if (draft.active === false && u.active && !(await ask(`¿Desactivar a ${title}? No podrá entrar hasta que lo vuelvas a activar.`, { confirm: "Desactivar", danger: true }))) return;
                            const payload = { ...draft, ...(employee ? {} : { cashPin: undefined, employeePermissions: undefined }) };
                            if (await call("employee-save", "PATCH", { id: u.id, ...payload })) {
                              setChanges({});
                              setMsg({ ok: true, text: "Cambios guardados" });
                            }
                          }}>{busy === "employee-save" ? "Guardando…" : "Guardar cambios"}</button>
                        </div>
                        <div className="w-full"><Msg msg={msg} /></div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!edit && <Msg msg={msg} />}

      </Card>}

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

function EmployeeDialog({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const openDialog = useCallback((element: HTMLDialogElement | null) => {
    if (element && !element.open) {
      element.showModal();
      element.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    }
  }, []);
  return <PanelPortal><dialog ref={openDialog} aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-5 text-[var(--p-ink)] shadow-xl backdrop:bg-black/50 sm:p-6">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 tabIndex={-1} className="min-w-0 break-words text-xl font-semibold !outline-none">{title}</h2>
      <button type="button" aria-label="Cerrar" className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-[var(--p-ink)] focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[var(--p-brand)] disabled:opacity-50" disabled={busy} onClick={onClose}><X size={20} aria-hidden /></button>
    </div>
    {children}
  </dialog></PanelPortal>;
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
