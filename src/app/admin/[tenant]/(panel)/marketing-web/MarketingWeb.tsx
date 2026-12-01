"use client";

import { useState } from "react";
import { Image, Layers, PanelTop, Plus } from "lucide-react";
import {
  DEFAULT_BANNER_SECONDS, MAX_HERO_BANNERS, MAX_MARKETING_SECONDS, emptyMarketingContent,
  type Announcement, type HeroBanner, type MarketingContent, type MarketingPublication, type PromoPoster, type StorefrontMarketing,
} from "@/app/lib/storefrontMarketing";
import ImagePicker from "../archivos/ImagePicker";
import { ghostBtn, input, primaryBtn } from "../configuracion/ui";
import MarketingPreview from "./MarketingPreview";

const sections = [
  { id: "banners", name: "Cabecera", title: "Banners de cabecera", icon: Image, publish: "Publicar cabecera" },
  { id: "poster", name: "Cartel promocional", title: "Cartel promocional", icon: Layers, publish: "Publicar cartel" },
  { id: "announcement", name: "Banner superior", title: "Banner superior", icon: PanelTop, publish: "Publicar banner superior" },
] as const;
type Section = MarketingPublication["section"];

function CopyFields({ content, onChange, tenant, poster = false }: { content: MarketingContent; onChange: (content: MarketingContent) => void; tenant: string; poster?: boolean }) {
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">Título
        <input className={input} placeholder="Ej. Los favoritos de la semana" maxLength={100} value={content.title} onChange={event => onChange({ ...content, title: event.target.value })} />
      </label>
      <label className="block text-sm font-medium">Texto
        <textarea className={input} rows={2} placeholder="Añade los detalles de la promoción" maxLength={250} value={content.body} onChange={event => onChange({ ...content, body: event.target.value })} />
      </label>
      <div className="space-y-3 border-t border-[var(--p-line)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Botones de acción</h3>
          {content.actions.length < 2 && <button type="button" className={ghostBtn} onClick={() => onChange({ ...content, actions: [...content.actions, { label: "", href: "" }] })}>+ Añadir botón</button>}
        </div>
        {content.actions.map((action, index) => (
          <div key={index} className="space-y-2 rounded-xl bg-[var(--p-bg)] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">{index === 0 ? "Botón principal" : "Segundo botón"}</p>
              <button type="button" className="min-h-9 px-2 text-xs font-semibold text-[var(--p-accent)]" onClick={() => onChange({ ...content, actions: content.actions.filter((_, n) => n !== index) })}>Quitar</button>
            </div>
            <label className="block text-sm font-medium">Texto del botón
              <input className={input} required maxLength={36} placeholder="Ej. Ver la carta" value={action.label} onChange={event => onChange({ ...content, actions: content.actions.map((item, n) => n === index ? { ...item, label: event.target.value } : item) })} />
            </label>
            <label className="block text-sm font-medium">Enlace
              <input className={input} required={!poster} maxLength={500} placeholder={poster ? "Vacío para continuar el pedido" : `#carta o /pedir/${tenant}/reservar`} value={action.href} onChange={event => onChange({ ...content, actions: content.actions.map((item, n) => n === index ? { ...item, href: event.target.value } : item) })} />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function MarketingWeb({ tenant, initial, initialPoster, theme, name, fallbackImage }: {
  tenant: string;
  initial: StorefrontMarketing;
  initialPoster: PromoPoster;
  theme: Record<string, string>;
  name: string;
  fallbackImage: string | null;
}) {
  const [section, setSection] = useState<Section>("banners");
  const [banners, setBanners] = useState(() => initial.banners.map((banner, index) => ({ ...banner, editorId: String(index) })));
  const [active, setActive] = useState(0);
  const [poster, setPoster] = useState(initialPoster);
  const [announcement, setAnnouncement] = useState<Announcement>(initial.announcement ?? { enabled: false, content: emptyMarketingContent });
  const [busy, setBusy] = useState<Section | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<Section, { message: string; error: boolean }>>>({});
  const current = sections.find(item => item.id === section)!;
  const banner = banners[active];
  const fallbackContent = {
    title: tenant === "estafeten" ? "¿Qué te apetece hoy?" : name,
    body: tenant === "estafeten" ? "Molletes tiernos y esponjosos." : "",
    actions: [{ label: "Ver la carta", href: "#carta" }],
  };

  function updateBanner(changes: Partial<HeroBanner>) {
    setFeedback(value => ({ ...value, banners: undefined }));
    setBanners(old => old.map(item => item.editorId === banner?.editorId ? { ...item, ...changes } : item));
  }

  function updatePoster(next: PromoPoster) {
    setFeedback(value => ({ ...value, poster: undefined }));
    setPoster(next);
  }

  function updateAnnouncement(next: Announcement) {
    setFeedback(value => ({ ...value, announcement: undefined }));
    setAnnouncement(next);
  }

  function moveBanner(direction: -1 | 1) {
    const to = active + direction;
    if (!banners[to]) return;
    const items = [...banners];
    [items[active], items[to]] = [items[to], items[active]];
    setBanners(items);
    setActive(to);
    setFeedback(value => ({ ...value, banners: undefined }));
  }

  async function publish() {
    const payload: MarketingPublication = section === "banners" ? { section, banners: banners.map(({ url, seconds, content }) => ({ url, seconds, content })) }
      : section === "poster" ? { section, poster } : { section, announcement };
    setBusy(section);
    setFeedback(value => ({ ...value, [section]: undefined }));
    try {
      const response = await fetch(`/api/admin/${tenant}/marketing-web`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "No se pudo publicar.");
      setFeedback(value => ({ ...value, [section]: { message: "Publicado en tu web.", error: false } }));
    } catch (error) {
      setFeedback(value => ({ ...value, [section]: { message: error instanceof Error ? error.message : "No se pudo publicar.", error: true } }));
    } finally {
      setBusy(null);
    }
  }

  const preview = section === "banners" ? { kind: "banners" as const, banner, fallbackImage, fallbackContent }
    : section === "poster" ? { kind: "poster" as const, poster } : { kind: "announcement" as const, announcement };
  const message = feedback[section];

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Promoción web</h1>
      <div className="grid gap-2 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-2 sm:grid-cols-3" role="group" aria-label="Editar sección de la web">
        {sections.map(({ id, name, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setSection(id)} aria-pressed={section === id} className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold transition-colors ${section === id ? "bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "text-[var(--p-muted)] hover:bg-[var(--p-bg)]"}`}>
            <Icon aria-hidden size={18} /> {name}
          </button>
        ))}
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <form className="min-w-0 rounded-3xl border border-[var(--p-line)] bg-[var(--p-surface)]" onSubmit={event => { event.preventDefault(); void publish(); }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--p-line)] px-4 py-4 sm:px-5">
            <h2 className="text-lg font-semibold">{current.title}</h2>
            <button type="submit" className={primaryBtn} disabled={busy !== null || (section === "banners" && banners.some(item => !item.url))}>{busy === section ? "Publicando…" : current.publish}</button>
          </div>
          <fieldset disabled={busy !== null} className="min-w-0 space-y-4 p-4 sm:p-5">
            {section === "banners" && <>
              <div className="flex flex-wrap items-center gap-2">
                {banners.map((item, index) => (
                  <button type="button" key={item.editorId} aria-pressed={index === active} className={`min-h-11 rounded-full border border-[var(--p-line)] px-3 text-sm font-semibold ${index === active ? "bg-[var(--p-bg)]" : ""}`} onClick={() => setActive(index)}>Banner {index + 1}</button>
                ))}
                {banners.length < MAX_HERO_BANNERS && <button type="button" className={ghostBtn} onClick={() => {
                  setActive(banners.length);
                  setBanners([...banners, { url: "", seconds: DEFAULT_BANNER_SECONDS, content: emptyMarketingContent, editorId: crypto.randomUUID() }]);
                  setFeedback(value => ({ ...value, banners: undefined }));
                }}><Plus aria-hidden size={16} className="mr-1 inline" />Añadir banner</button>}
              </div>
              {banner ? (
                <div className="space-y-4" key={banner.editorId}>
                  <ImagePicker tenant={tenant} value={banner.url} onChange={url => updateBanner({ url })} />
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <label className="block text-sm font-medium">Duración en segundos
                      <input className={`${input} block max-w-24`} type="number" min={1} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(banner.seconds) ? "" : banner.seconds} onChange={event => updateBanner({ seconds: event.currentTarget.valueAsNumber })} />
                    </label>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className={ghostBtn} disabled={active === 0} onClick={() => moveBanner(-1)} aria-label="Mover banner antes">←</button>
                      <button type="button" className={ghostBtn} disabled={active === banners.length - 1} onClick={() => moveBanner(1)} aria-label="Mover banner después">→</button>
                      <button type="button" className={ghostBtn} onClick={() => {
                        setBanners(banners.filter((_, index) => index !== active));
                        setActive(Math.max(0, active - 1));
                        setFeedback(value => ({ ...value, banners: undefined }));
                      }}>Eliminar</button>
                    </div>
                  </div>
                  <CopyFields tenant={tenant} content={banner.content ?? fallbackContent} onChange={content => updateBanner({ content })} />
                </div>
              ) : <p className="text-sm text-[var(--p-muted)]">Añade hasta cinco imágenes. Con dos o más, la cabecera se reproduce en bucle. Con la lista vacía se muestra la imagen de Marca.</p>}
            </>}
            {section === "poster" && <>
              <ImagePicker tenant={tenant} value={poster.image ?? ""} onChange={image => updatePoster({ ...poster, image: image || null })} />
              <label className="block text-sm font-medium">Mostrar después de (segundos)
                <input className={`${input} block max-w-24`} type="number" min={0} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(poster.delay) ? "" : poster.delay} onChange={event => updatePoster({ ...poster, delay: event.currentTarget.valueAsNumber })} />
              </label>
              <CopyFields tenant={tenant} content={poster.content} onChange={content => updatePoster({ ...poster, content })} poster />
            </>}
            {section === "announcement" && <>
              <label className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--p-bg)] px-3 text-sm font-medium">
                <input type="checkbox" checked={announcement.enabled} onChange={event => updateAnnouncement({ ...announcement, enabled: event.target.checked })} />
                Mostrar encima de la cabecera
              </label>
              <CopyFields tenant={tenant} content={announcement.content} onChange={content => updateAnnouncement({ ...announcement, content })} />
            </>}
            {message && <p role={message.error ? "alert" : "status"} className={`text-sm font-medium ${message.error ? "text-[var(--p-accent)]" : "text-[var(--p-brand)]"}`}>{message.message}</p>}
          </fieldset>
        </form>
        <MarketingPreview preview={preview} theme={theme} name={name} />
      </div>
    </div>
  );
}
