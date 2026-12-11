"use client";

import { ArrowUpRight, CalendarDays, ChevronRight, Clock3, Shield, UserRound } from "lucide-react";
import AttendanceHistory from "../equipo/AttendanceHistory";
import { useState, type ReactNode } from "react";

// Datos del usuario y cambio de contraseña (PUT /api/admin/[tenant]/users/me).
export default function CuentaClient({ tenant, email, role, seesTakings, jornada, workHref, canChangePin }: { tenant: string; email: string; role: string; seesTakings: boolean; jornada: ReactNode; workHref?: string; canChangePin: boolean }) {
  const [section, setSection] = useState<"jornada" | "historial" | "perfil">("jornada");
  const [credential, setCredential] = useState<"password" | "pin">("password");
  const [pw, setPw] = useState({ current: "", next: "", repeat: "" });
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = "mt-1 w-full rounded-lg border border-[var(--p-line)] bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--p-brand)]";

  async function save(mode: "password" | "pin") {
    setMsg(null);
    if (mode === "password" && pw.next.length < 10) return setMsg({ ok: false, text: "La nueva contraseña necesita al menos 10 caracteres." });
    if (mode === "password" && pw.next !== pw.repeat) return setMsg({ ok: false, text: "Las dos contraseñas nuevas no coinciden." });
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/${tenant}/users/me`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: pw.current, ...(mode === "pin" ? { pin } : { next: pw.next }) }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo cambiar");
      setPw({ current: "", next: "", repeat: "" });
      setPin("");
      setMsg({ ok: true, text: mode === "pin" ? "PIN actualizado." : "Contraseña cambiada. La próxima vez entra con la nueva." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo cambiar" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Mi cuenta</h1>
        {workHref && <a className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-4 text-sm font-semibold" href={workHref}>Ir a mi puesto<ArrowUpRight size={16} aria-hidden /></a>}
      </header>
      <nav aria-label="Mi cuenta" className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] p-1 sm:w-fit">
        {([["jornada", "Jornada", Clock3], ["historial", "Historial", CalendarDays], ["perfil", "Perfil", UserRound]] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold sm:gap-2 sm:px-5 sm:text-sm ${section === key ? "bg-[var(--p-brand-soft)] text-[var(--p-brand)]" : "text-[var(--p-muted)] hover:bg-[var(--p-bg)]"}`}><Icon size={16} className="shrink-0" aria-hidden />{label}</button>
        ))}
      </nav>
      <div hidden={section !== "jornada"} className="space-y-4">
        {jornada}
        <button type="button" onClick={() => setSection("historial")} className="group flex min-h-16 w-full items-center gap-3 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3.5 text-left hover:border-[var(--p-brand)] sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><CalendarDays size={19} aria-hidden /></span>
          <span className="flex-1 text-sm font-semibold">Consultar mis fichajes</span>
          <ChevronRight className="text-[var(--p-muted)]" size={18} aria-hidden />
        </button>
      </div>
      {section === "historial" && <AttendanceHistory tenant={tenant} personal />}
      {section === "perfil" && <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)]">
        <section className="rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-5">
          <span className="mb-3 grid size-11 place-items-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><UserRound size={20} aria-hidden /></span>
          <h2 className="font-semibold">Mis datos</h2>
          <p className="mt-2 break-all text-sm">{email}</p>
          <p className="mt-1 text-sm text-[var(--p-muted)]">{role}{seesTakings ? " · ve lo recaudado" : ""}</p>
        </section>
        <section className="rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Shield size={18} className="text-[var(--p-brand)]" aria-hidden />Seguridad</h2>
          {canChangePin && <div className="mt-3 flex flex-wrap gap-2" aria-label="Tipo de credencial">
            {([["password", "Contraseña"], ["pin", "PIN del terminal"]] as const).map(([key, label]) => <button
              type="button" key={key} aria-pressed={credential === key} disabled={busy}
              onClick={() => { setCredential(key); setMsg(null); }}
              className={`min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-medium ${credential === key ? "bg-[var(--p-brand-soft)] text-[var(--p-brand)]" : ""}`}>{label}</button>)}
          </div>}
          <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); if (!busy) void save(credential); }}>
            <label className="block text-sm">Contraseña actual
              <input required type="password" autoComplete="current-password" value={pw.current} onChange={event => setPw({ ...pw, current: event.target.value })} className={input} />
            </label>
            {credential === "password" ? <>
              <label className="block text-sm">Nueva contraseña (mínimo 10 caracteres)
                <input required type="password" autoComplete="new-password" minLength={10} value={pw.next} onChange={event => setPw({ ...pw, next: event.target.value })} className={input} />
              </label>
              <label className="block text-sm">Repite la nueva contraseña
                <input required type="password" autoComplete="new-password" value={pw.repeat} onChange={event => setPw({ ...pw, repeat: event.target.value })} className={input} />
              </label>
            </> : <label className="block text-sm">Nuevo PIN del terminal (4 cifras)
              <input required className={input} type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={event => setPin(event.target.value)} />
            </label>}
            {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-[var(--p-accent)]"}`} role="status">{msg.text}</p>}
            <button disabled={busy} className="p-press min-h-11 rounded-full bg-[var(--p-brand)] px-5 py-2.5 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50">
              {busy ? "Guardando…" : credential === "pin" ? "Cambiar PIN" : "Cambiar contraseña"}
            </button>
          </form>
        </section>
      </div>}
    </div>
  );
}
