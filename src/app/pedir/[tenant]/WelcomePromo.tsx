"use client";

import { useEffect, useRef, useState } from "react";
import { PromotionPosterVisual } from "./PromotionVisuals";
import type { PromoPoster } from "@/app/lib/storefrontMarketing";
import type { Lang } from "@/app/lib/i18n";

export default function WelcomePromo({ poster, tenantName, lang, onContinue, onNavigate = onContinue }: {
  poster: PromoPoster;
  tenantName: string;
  lang: Lang;
  onContinue: () => void;
  onNavigate?: () => void;
}) {
  const delaySeconds = poster.delay;
  const dialog = useRef<HTMLDialogElement>(null);
  const english = lang === "en";
  const [ready, setReady] = useState(delaySeconds === 0);
  useEffect(() => {
    if (!delaySeconds) return;
    const timer = window.setTimeout(() => setReady(true), delaySeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [delaySeconds]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, [ready]);

  if (!ready) return null;

  return (
    <dialog
      ref={dialog}
      aria-label={english ? `Promotion from ${tenantName}` : `Promoción de ${tenantName}`}
      onCancel={(event) => { event.preventDefault(); onContinue(); }}
      className="p-dialog-rise fixed inset-0 m-auto w-[calc(100%-2rem)] max-h-[90dvh] max-w-md overflow-y-auto rounded-2xl bg-[var(--surface-0)] p-0 text-[var(--text-primary)] shadow-2xl backdrop:bg-black/65"
    >
      <div className={`relative @container ${poster.image ? "" : "pt-10"}`}>
        <PromotionPosterVisual poster={poster} imageAlt={english ? `Promotional poster from ${tenantName}` : `Cartel promocional de ${tenantName}`} onContinue={onContinue} onNavigate={onNavigate} />
        <button type="button" onClick={onContinue} aria-label={english ? "Close promotion" : "Cerrar promoción"} className="p-press absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-full bg-black/75 text-xl text-white">
          <span aria-hidden>×</span>
        </button>
      </div>
    </dialog>
  );
}
