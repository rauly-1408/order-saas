"use client";
import { useRef } from "react";
export default function PinFields({ value, onChange, disabled, name }: { value: string; onChange: (value: string) => void; disabled?: boolean; name?: string }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  return <div role="group" aria-label="PIN de cuatro cifras" className="flex gap-2">
    {name && <input type="hidden" name={name} value={value} />}
    {Array.from({ length: 4 }, (_, i) => <input key={i} ref={el => { refs.current[i] = el; }} aria-label={`Dígito ${i+1} del PIN`} type="password" inputMode="numeric" autoComplete="off" maxLength={1} required disabled={disabled} value={value[i] ?? ""} className="h-12 w-11 min-w-0 rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] text-center text-xl font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--p-brand)]" onFocus={e => e.currentTarget.select()} onChange={e => {
      const digit = e.target.value.replace(/[^0-9]/g, "").slice(-1);
      if (i > value.length) { refs.current[value.length]?.focus(); return; }
      onChange(value.slice(0,i) + digit + (digit ? value.slice(i+1) : ""));
      if (digit && i < 3) refs.current[i+1]?.focus();
    }} onKeyDown={e => { if (e.key === "Backspace" && !value[i] && i > 0) { e.preventDefault(); onChange(value.slice(0,i-1)); refs.current[i-1]?.focus(); } }} onPaste={e => { e.preventDefault(); const digits = e.clipboardData.getData("text").replace(/[^0-9]/g,"").slice(0,4); if (digits) { onChange(digits); refs.current[Math.min(digits.length,3)]?.focus(); } }} />)}
  </div>;
}
