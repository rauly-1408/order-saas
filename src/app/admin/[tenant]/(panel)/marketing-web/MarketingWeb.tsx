"use client";

import { useState } from "react";
import { DEFAULT_BANNER_SECONDS, MAX_HERO_BANNERS, MAX_MARKETING_SECONDS, type StorefrontMarketing } from "@/app/lib/storefrontMarketing";
import ImagePicker from "../archivos/ImagePicker";
import ImageField from "../personalizacion/ImageField";
import { card, input, ghostBtn, primaryBtn } from "../configuracion/ui";

export default function MarketingWeb({ tenant, initial, promoImage }: { tenant: string; initial: StorefrontMarketing; promoImage: string | null }) {
  const [banners, setBanners] = useState(() => initial.banners.map((banner, id) => ({ ...banner, id: String(id) })));
  const [delay, setDelay] = useState(initial.promoDelay);
  const [image, setImage] = useState(promoImage);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ message: "", error: false });

  async function save() {
    setBusy(true);
    setFeedback({ message: "", error: false });
    try {
      const response = await fetch(`/api/admin/${tenant}/marketing-web`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ banners: banners.map(({ url, seconds }) => ({ url, seconds })), promoDelay: delay }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "No se pudieron guardar los cambios.");
      setFeedback({ message: "Cambios publicados en tu carta.", error: false });
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "No se pudieron guardar los cambios.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Promoción web</h1>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <fieldset disabled={busy} className={`${card} min-w-0 space-y-4 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Banners de cabecera</h2>
            <span className="text-sm text-[var(--p-muted)]">{banners.length} de {MAX_HERO_BANNERS}</span>
          </div>
          <p className="text-sm text-[var(--p-muted)]">Con dos o más imágenes, la portada se reproduce en bucle. Si dejas la lista vacía se usa la imagen de Marca.</p>
          {banners.map((banner, index) => (
            <div key={banner.id} className="space-y-3 rounded-xl border border-[var(--p-line)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Banner {index + 1}</h3>
                <div className="flex flex-wrap gap-1">
                  {([-1, 1] as const).map((direction) => (
                    <button key={direction} type="button" className={ghostBtn} aria-label={`Mover banner ${index + 1} ${direction < 0 ? "arriba" : "abajo"}`} disabled={!banners[index + direction]} onClick={() => setBanners(old => {
                      const next = [...old];
                      [next[index], next[index + direction]] = [next[index + direction], next[index]];
                      return next;
                    })}>{direction < 0 ? "↑" : "↓"}</button>
                  ))}
                  <button type="button" className={ghostBtn} onClick={() => setBanners(old => old.filter(item => item.id !== banner.id))}>Eliminar</button>
                </div>
              </div>
              <ImagePicker tenant={tenant} value={banner.url} onChange={(url) => setBanners(old => old.map(item => item.id === banner.id ? { ...item, url } : item))} />
              <label className="block text-sm font-medium">Duración (segundos)
                <input className={`${input} mt-1 max-w-32`} type="number" min={1} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(banner.seconds) ? "" : banner.seconds} onChange={event => {
                  const seconds = event.currentTarget.valueAsNumber;
                  setBanners(old => old.map(item => item.id === banner.id ? { ...item, seconds } : item));
                }} />
              </label>
            </div>
          ))}
          <button type="button" className={ghostBtn} disabled={banners.length >= MAX_HERO_BANNERS} onClick={() => {
            const id = crypto.randomUUID();
            setBanners(old => old.length < MAX_HERO_BANNERS ? [...old, { id, url: "", seconds: DEFAULT_BANNER_SECONDS }] : old);
          }}>+ Añadir banner</button>
        </fieldset>
        <section className={`${card} p-4 sm:p-5`}>
          <ImageField tenant={tenant} kind="WELCOME_PROMO" url={image} onChange={setImage} compact />
          <label className="mt-4 block text-sm font-medium">Mostrar después de (segundos)
            <input className={`${input} mt-1 block max-w-32`} type="number" min={0} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(delay) ? "" : delay} disabled={busy} onChange={event => setDelay(event.currentTarget.valueAsNumber)} />
          </label>
          <p className="mt-1 text-xs text-[var(--p-muted)]">El tiempo cuenta desde que el cliente elige cómo pedir o reservar. Usa 0 para mostrarlo al instante. La imagen del cartel se guarda al elegirla.</p>
        </section>
        <button type="submit" className={primaryBtn} disabled={busy || banners.some(banner => !banner.url)}>{busy ? "Publicando…" : "Publicar banners y tiempo del cartel"}</button>
        {feedback.message && <p role={feedback.error ? "alert" : "status"} className="text-sm">{feedback.message}</p>}
      </form>
    </div>
  );
}
