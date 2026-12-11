"use client";

import { useState, type FormEvent } from "react";

const input = "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-3";
const button = "inline-block rounded-full bg-emerald-950 px-5 py-3 text-center font-semibold text-white disabled:opacity-50";

export default function ActivationForm({ tenant, token }: { tenant: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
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
      setDone(true);
    } catch (error) {
      setError(error instanceof Error && !(error instanceof SyntaxError) ? error.message : "No se pudo activar la cuenta. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <div className="mt-5 space-y-4">
    <p role="status">Cuenta activada. Entra con tu correo y contraseña para consultar tu jornada.</p>
    <a className={button} href={`${base}/login?acceso=cuenta&next=${encodeURIComponent(base + "/cuenta")}`}>Entrar en NorApp</a>
  </div>;

  return <form className="mt-5 grid gap-4 text-sm" onSubmit={submit}>
    <label>Correo electrónico<input className={input} name="email" type="email" autoComplete="email" maxLength={254} required /></label>
    <label>Contraseña (al menos 10 caracteres)<input className={input} name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
    <label>Repite la contraseña<input className={input} name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
    <label className="border-t border-stone-200 pt-4">PIN del terminal (4 cifras)<input className={input} name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} aria-describedby="terminal-pin-help" required /><span id="terminal-pin-help" className="mt-1 block text-xs text-stone-600">Lo usarás para identificarte en el terminal del local.</span></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <button className={button} disabled={busy}>{busy ? "Activando…" : "Activar cuenta"}</button>
  </form>;
}
