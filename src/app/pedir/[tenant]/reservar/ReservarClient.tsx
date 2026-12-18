"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { useEffect, useMemo, useState } from "react";
import { hasPromoPoster, type PromoPoster } from "@/app/lib/storefrontMarketing";
import WelcomePromo from "../WelcomePromo";
import { ui, type Lang } from "@/app/lib/i18n";

// Reserva en tres pasos en una sola pantalla: personas, día y hora, y datos.
// Usa las CSS vars del tema del restaurante. Ver docs/RESERVAS.md
type Slot = { at: string; time: string; available: boolean };
type Props = { tenant: string; name: string; logoUrl: string | null; cssVars: Record<string, string>; lang: Lang; enabled: boolean; storeId: string | null; maxGuests: number; note: string; days: string[]; phone: string | null; initialDay?: string; initialGuests?: number; poster: PromoPoster | null };

const pill = (on: boolean) =>
  `p-press shrink-0 rounded-2xl border-2 px-4 py-2.5 text-[15px] font-bold ${on ? "border-[var(--brand-accent)] bg-[var(--brand-accent)] text-[var(--on-accent)]" : "border-[var(--border)] bg-[var(--surface-0)] text-[var(--text-primary)]"}`;
const field = "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-0)] px-3.5 py-3 text-[16px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-accent)]";

export default function ReservarClient(p: Props) {
  const T = ui(p.lang);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const [guests, setGuests] = useState(p.initialGuests ?? 2);
  const [day, setDay] = useState(p.initialDay ?? p.days[0]);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [canWait, setCanWait] = useState(false);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [at, setAt] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", email: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ code: string; status: string } | null>(null);

  useEffect(() => {
    if (!p.enabled) return;
    let alive = true;
    setSlots(null);
    setAvailabilityError(false);
    setCanWait(false);
    setAt(null);
    fetch(`/api/reservas/${p.tenant}?fecha=${day}&personas=${guests}${p.storeId ? `&local=${p.storeId}` : ""}`, { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("availability"); return r.json(); })
      .then((d) => {
        if (!alive) return;
        setSlots(d.slots ?? []);
        setCanWait(d.waitlist === true);
      })
      .catch(() => { if (alive) { setAvailabilityError(true); setSlots([]); } });
    return () => {
      alive = false;
    };
  }, [p.tenant, p.enabled, p.storeId, day, guests, retry]);

  const [monthOffset, setMonthOffset] = useState(() => { const f = new Date(`${p.days[0]}T12:00:00`); const d = new Date(`${p.initialDay ?? p.days[0]}T12:00:00`); return (d.getFullYear()-f.getFullYear())*12+d.getMonth()-f.getMonth(); });
  const loc = p.lang === "en" ? "en-GB" : "es-ES";
  const first = new Date(`${p.days[0]}T12:00:00`);
  const month = new Date(first.getFullYear(), first.getMonth() + monthOffset, 1, 12);
  const last = new Date(`${p.days[p.days.length - 1]}T12:00:00`);
  const maxMonth = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth();
  const leading = (month.getDay() + 6) % 7;
  const monthDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const dateKey = (n: number) => `${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,"0")}-${String(n).padStart(2,"0")}`;
  const groups = useMemo(() => {
    const list = slots ?? [];
    return [
      { title: T.bookMorning, items: list.filter((s) => Number(s.time.slice(0, 2)) < 12) },
      { title: T.bookLunch, items: list.filter((s) => Number(s.time.slice(0, 2)) >= 12 && Number(s.time.slice(0, 2)) < 17) },
      { title: T.bookDinner, items: list.filter((s) => Number(s.time.slice(0, 2)) >= 17) },
    ].filter((g) => g.items.length);
  }, [slots, T]);
  const chosen = slots?.find((s) => s.at === at) ?? null;
  // Hora completa elegida = apuntarse a la lista de espera.
  const waiting = !!chosen && !chosen.available;
  const anyFull = !!slots?.some((s) => !s.available);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!at) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/reservas/${p.tenant}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ at, guests, ...form, storeId: p.storeId, lang: p.lang, waitlist: waiting }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "No se pudo reservar");
      setDone(d);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reservar");
    } finally {
      setBusy(false);
    }
  }

  const when = chosen ? `${new Date(chosen.at).toLocaleDateString(p.lang === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long" })} · ${chosen.time}` : "";

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)]" style={{ ...(p.cssVars as React.CSSProperties), fontFamily: p.cssVars["--font-body"] }}>
      {!promoDismissed && !done && p.poster && hasPromoPoster(p.poster) && <WelcomePromo poster={p.poster} tenantName={p.name} lang={p.lang} onContinue={() => setPromoDismissed(true)} />}
      <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-0)] px-4 sm:px-8">
        <a href={`/pedir/${p.tenant}`} className="p-press flex h-11 w-11 items-center justify-center rounded-full bg-black/[0.05] text-[20px] no-underline text-[var(--text-primary)]" aria-label={T.backToMenu}>
          ‹
        </a>
        {/* eslint-disable-next-line @next/next/no-img-element -- logo del restaurante, cualquier tamaño */}
        {p.logoUrl ? <img src={p.logoUrl} alt={p.name} className="h-9 w-auto max-w-[150px] object-contain" /> : <span className="truncate text-[16px] font-semibold">{p.name}</span>}
      </header>

      <main className="mx-auto max-w-2xl px-4 pb-16 pt-8 sm:px-6">
        {done ? (
          <section className="rounded-[26px] bg-[var(--surface-0)] p-6 text-center shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-8" role="status">
            <p className="text-[44px]" aria-hidden>{done.status === "PENDING" || done.status === "WAITLIST" ? "🕓" : <NoraCheckmark />}</p>
            <h1 className="mt-2 text-[28px] font-bold">{done.status === "WAITLIST" ? T.bookWaitDone : done.status === "PENDING" ? T.bookPending : T.bookDone}</h1>
            <p className="mt-2 text-[17px] font-semibold first-letter:uppercase">{when}</p>
            <p className="text-[15px] text-[var(--text-secondary)]">{T.bookPeopleN(guests)} · {form.name}</p>
            <p className="mt-4 text-[15px]">{done.status === "WAITLIST" ? T.bookWaitDoneText : done.status === "PENDING" ? T.bookPendingText : T.bookSeeYou}</p>
            <a href={`/pedir/${p.tenant}/reserva/${done.code}`} className="p-press mt-6 inline-flex rounded-full bg-[var(--brand-accent)] px-6 py-3.5 text-[15px] font-bold text-[var(--on-accent)] no-underline">
              {T.bookViewLink}
            </a>
          </section>
        ) : !p.enabled ? (
          <section className="rounded-[26px] bg-[var(--surface-0)] p-6 text-center sm:p-8">
            <h1 className="text-[26px] font-bold">{T.bookTitle}</h1>
            <p className="mt-3 text-[16px] text-[var(--text-secondary)]">{T.bookClosed}</p>
            {p.phone && <p className="mt-4 text-[17px] font-bold">{T.bookCallUs}: <span className="select-all">{p.phone}</span></p>}
          </section>
        ) : (
          <form onSubmit={submit} className="space-y-4 sm:space-y-5">
            <div>
              <h1 className="text-[28px] font-bold leading-tight sm:text-[36px]">{T.bookTitle}</h1>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">{p.lang === "en" ? "Choose your guests, date and time." : "Elige cuántos sois, el día y la hora."}</p>
              {p.note && <p className="mt-2 text-[15px] text-[var(--text-secondary)]">{p.note}</p>}
            </div>

            <section aria-labelledby="b-people" className="rounded-2xl bg-[var(--surface-0)] p-4 sm:p-5">
              <h2 id="b-people" className="mb-3 flex items-center gap-2 text-[17px] font-bold"><span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-accent)] text-xs text-[var(--on-accent)]">1</span>{T.bookPeople}</h2>
              <div className="flex items-center justify-between gap-4 py-2">
                <button type="button" aria-label={p.lang === "en" ? "Remove guest" : "Quitar persona"} disabled={guests <= 1} onClick={() => setGuests(n => Math.max(1, n - 1))} className="p-press flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-[var(--brand-accent)] text-3xl font-semibold text-[var(--brand-accent)] disabled:opacity-30">−</button>
                <div className="text-center" aria-live="polite"><div className="text-3xl font-bold tabular-nums">{guests}</div><div className="text-sm text-[var(--text-secondary)]">{p.lang === "en" ? (guests === 1 ? "Guest" : "Guests") : (guests === 1 ? "Persona" : "Personas")}</div></div>
                <button type="button" aria-label={p.lang === "en" ? "Add guest" : "Añadir persona"} disabled={guests >= p.maxGuests} onClick={() => setGuests(n => Math.min(p.maxGuests, n + 1))} className="p-press flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--brand-accent)] text-3xl font-semibold text-[var(--on-accent)] disabled:opacity-30">+</button>
              </div>
              {p.phone && <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{T.bookMore(p.maxGuests)}: <a className="font-semibold underline" href={`tel:${p.phone.replace(/[^+\\d]/g, "")}`}>{p.phone}</a></p>}
            </section>

            <section aria-labelledby="b-day" className="rounded-2xl bg-[var(--surface-0)] p-4 sm:p-5">
              <h2 id="b-day" className="mb-3 flex items-center gap-2 text-[17px] font-bold"><span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-accent)] text-xs text-[var(--on-accent)]">2</span>{T.bookDay}</h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" aria-label={p.lang === "en" ? "Previous month" : "Mes anterior"} disabled={monthOffset === 0} onClick={() => setMonthOffset(n => n - 1)} className="h-11 w-11 rounded-full border border-[var(--border)] text-2xl disabled:opacity-30">‹</button>
                  <span className="font-bold capitalize">{month.toLocaleDateString(loc, {month:"long",year:"numeric"})}</span>
                  <button type="button" aria-label={p.lang === "en" ? "Next month" : "Mes siguiente"} disabled={monthOffset >= maxMonth} onClick={() => setMonthOffset(n => n + 1)} className="h-11 w-11 rounded-full border border-[var(--border)] text-2xl disabled:opacity-30">›</button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center">
                  {(p.lang === "en" ? ["Mo","Tu","We","Th","Fr","Sa","Su"] : ["L","M","X","J","V","S","D"]).map((label,i) => <span key={i} className="py-2 text-xs font-semibold text-[var(--text-secondary)]">{label}</span>)}
                  {Array.from({length:leading},(_,i)=><span key={`blank-${i}`}/>)}
                  {Array.from({length:monthDays},(_,i)=>{const n=i+1;const d=dateKey(n);return <button key={d} type="button" disabled={!p.days.includes(d)} aria-label={new Date(`${d}T12:00:00`).toLocaleDateString(loc,{dateStyle:"full"})} aria-pressed={day===d} onClick={()=>setDay(d)} className={`min-h-11 rounded-xl text-sm font-semibold tabular-nums disabled:opacity-25 ${day===d?"bg-[var(--brand-accent)] text-[var(--on-accent)]":"text-[var(--text-primary)]"} ${d===p.days[0]&&day!==d?"border border-[var(--brand-accent)]":""}`}>{n}</button>})}
                </div>
                <p className="text-center text-sm font-semibold capitalize text-[var(--text-secondary)]">{new Date(`${day}T12:00:00`).toLocaleDateString(loc,{dateStyle:"full"})}</p>
              </div>
            </section>

            <section aria-labelledby="b-time" aria-live="polite" className="rounded-2xl bg-[var(--surface-0)] p-4 sm:p-5">
              <h2 id="b-time" className="mb-3 flex items-center gap-2 text-[17px] font-bold"><span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-accent)] text-xs text-[var(--on-accent)]">3</span>{T.bookTime}</h2>
              {availabilityError ? (
                <div role="alert" className="rounded-xl border border-[var(--border)] p-3 text-sm"><p>{p.lang === "en" ? "Availability could not be loaded." : "No hemos podido consultar la disponibilidad."}</p><button type="button" className="mt-2 font-bold underline" onClick={() => setRetry((n) => n + 1)}>{p.lang === "en" ? "Try again" : "Reintentar"}</button></div>
              ) : slots === null ? (
                <p className="text-[15px] text-[var(--text-secondary)]">{T.bookLoading}</p>
              ) : groups.length === 0 ? (
                <div className="rounded-xl border border-[var(--border)] p-4 text-sm text-[var(--text-secondary)]"><p>{T.bookNoSlots}</p>{p.days.indexOf(day) < p.days.length - 1 && <button type="button" onClick={() => { const next = p.days[p.days.indexOf(day) + 1]; const d = new Date(`${next}T12:00:00`); setMonthOffset((d.getFullYear()-first.getFullYear())*12+d.getMonth()-first.getMonth()); setDay(next); }} className="mt-3 w-full rounded-xl bg-[var(--brand-accent)] px-3 py-3 font-bold text-[var(--on-accent)]">{p.lang === "en" ? "Check next day" : "Consultar siguiente día"} →</button>}</div>
              ) : (
                <div className="space-y-4">
                  {canWait && anyFull && <p className="text-[14px] text-[var(--text-secondary)]">{T.bookWaitHint}</p>}
                  {groups.map((g) => (
                    <div key={g.title}>
                      <p className="mb-2 text-[13px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">{g.title}</p>
                      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                        {g.items.map((s) => (
                          <button key={s.at} type="button" disabled={!s.available && !canWait} onClick={() => setAt(s.at)} aria-pressed={at === s.at} className={`${pill(at === s.at)} px-0 tabular-nums disabled:cursor-not-allowed disabled:opacity-35 ${s.available ? "" : at === s.at ? "line-through" : "line-through opacity-45"}`}>
                            {s.time}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {at && (
              <section aria-labelledby="b-data" className="space-y-3 rounded-[26px] bg-[var(--surface-0)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-6">
                <h2 id="b-data" className="text-[18px] font-bold">{waiting ? T.bookWaitTitle : T.bookYourData}</h2>
                <p className="text-[15px] font-semibold text-[var(--text-secondary)] first-letter:uppercase">{when} · {T.bookPeopleN(guests)}</p>
                {waiting && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[14px] text-amber-900">{T.bookWaitText}</p>}
                <label className="block text-[14px] font-semibold">
                  {T.yourName}
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" className={field} />
                </label>
                <label className="block text-[14px] font-semibold">
                  {T.phone}
                  <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="6XX XXX XXX" className={field} />
                </label>
                <label className="block text-[14px] font-semibold">
                  {waiting ? T.bookEmailReq : T.bookEmailOpt}
                  <input type="email" required={waiting} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" className={field} />
                </label>
                <label className="block text-[14px] font-semibold">
                  {T.bookNotes}
                  <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value.slice(0, 300) })} rows={2} placeholder={T.bookNotesPh} className={field} />
                </label>
                {error && <p className="text-[14px] font-semibold text-red-600" role="alert">{error}</p>}
                <button type="submit" disabled={busy} className="p-press w-full rounded-full bg-[var(--brand-accent)] py-4 text-[16px] font-bold text-[var(--on-accent)] disabled:opacity-60">
                  {busy ? T.bookSending : waiting ? T.bookWaitJoin : `${T.bookConfirm} · ${T.bookPeopleN(guests)}`}
                </button>
              </section>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
