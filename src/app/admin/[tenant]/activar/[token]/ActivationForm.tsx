"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { ArrowRight, KeyRound } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import PinFields from "../../PinFields";

const input = "mt-1 w-full rounded-xl border border-[#dfcbbd] bg-white px-3 py-3 text-base outline-none focus:border-[#c94c09] focus:ring-2 focus:ring-[#ff6a13]/25";
const button = "flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-[#ff6a13] px-4 py-3 text-left font-bold text-[#21140d] transition-colors hover:bg-[#ff8139] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21140d] disabled:opacity-50";

export default function ActivationForm({ tenant, token }: { tenant: string; token: string }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const activatedCredentials = useRef<{ email: string; password: string } | null>(null);
  const base = `/admin/${encodeURIComponent(tenant)}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = Object.fromEntries(new FormData(event.currentTarget));
    if (form.password !== form.confirm) return setError("Las contraseñas no coinciden.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api${base}/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email: form.email, password: form.password, pin: form.pin }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      activatedCredentials.current = { email: String(form.email), password: String(form.password) };
      setDone(true);
    } catch (error) {
      setError(error instanceof Error && !(error instanceof SyntaxError) ? error.message : "No se pudo activar la cuenta. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  async function enter() {
    if (busy) return;
    const credentials = activatedCredentials.current;
    const login = `${base}/login?acceso=cuenta&next=${encodeURIComponent(base + "/cuenta")}`;
    if (!credentials) {
      window.location.assign(login);
      return;
    }
    activatedCredentials.current = null;
    setBusy(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...credentials, tenant }),
      });
      window.location.assign(response.ok ? `${base}/cuenta` : login);
    } catch {
      window.location.assign(login);
    }
  }

  if (done) return <div className="space-y-5">
    <div role="status" className="flex items-start gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#ffeadb] text-[#9b3804]"><NoraCheckmark size={25} /></span>
      <div><h1 className="text-3xl font-bold tracking-tight">Cuenta activada</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#62544b]">Ya puedes entrar para consultar tu jornada.</p>
      </div>
    </div>
    <button type="button" className={button} disabled={busy} onClick={() => void enter()}>
      {busy ? "Entrando…" : "Entrar en NorApp"} <ArrowRight size={19} aria-hidden />
    </button>
  </div>;

  return <>
    <h1 className="text-[clamp(1.65rem,5vw,2.1rem)] font-bold leading-tight tracking-tight">Activa tu cuenta de empleado</h1>
    <form className="mt-5 grid gap-3.5 text-sm font-medium" onSubmit={submit}>
    <label>Correo electrónico<input className={input} name="email" type="email" autoComplete="email" maxLength={254} required /></label>
    <label>Contraseña (al menos 10 caracteres)<input className={input} name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
    <label>Repite la contraseña<input className={input} name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
      <fieldset aria-describedby="terminal-pin-help" className="min-w-0 rounded-xl bg-[#f8eadd] p-3">
        <legend className="sr-only">PIN del terminal</legend>
        <p className="mb-2 flex items-center gap-2"><KeyRound size={15} aria-hidden /> PIN del terminal (4 cifras)</p>
        <div className="[--p-bg:white] [--p-brand:#c94c09] [--p-line:#dfcbbd]">
          <PinFields name="pin" value={pin} onChange={setPin} />
        </div>
        <p id="terminal-pin-help" className="mt-2 text-xs text-[#62544b]">Lo usarás para identificarte en el terminal del local.</p>
      </fieldset>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-800">{error}</p>}
      <button className={button} disabled={busy}>{busy ? "Activando…" : "Activar cuenta"}<ArrowRight size={19} aria-hidden /></button>
    </form>
  </>;
}
