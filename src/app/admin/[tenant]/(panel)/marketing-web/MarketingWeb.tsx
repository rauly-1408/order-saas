"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, Image, Layers, PanelTop, Plus, ShoppingBag } from "lucide-react";
import {
  DEFAULT_BANNER_SECONDS, MAX_HERO_BANNERS, MAX_MARKETING_SECONDS, emptyMarketingContent,
  type Announcement, type HeroBanner, type MarketingContent, type MarketingPublication, type PromoPoster, type StorefrontMarketing,
} from "@/app/lib/storefrontMarketing";
import ImagePicker from "../archivos/ImagePicker";
import { ghostBtn, input, primaryBtn } from "../configuracion/ui";
import MarketingPreview from "./MarketingPreview";
import { PromoActionPreview } from "@/app/pedir/[tenant]/PromotionVisuals";

const sections = [
  { id: "banners", name: "Cabecera", description: "Imágenes principales de la carta", icon: Image, publish: "Publicar cabecera" },
  { id: "poster", name: "Cartel promocional", description: "Ventana al elegir cómo pedir", icon: Layers, publish: "Publicar cartel" },
  { id: "announcement", name: "Banner superior", description: "Franja encima de la web", icon: PanelTop, publish: "Publicar banner superior" },
  { id: "drink", name: "Sugerencia en el carrito", description: "Recomienda un producto antes del pago", icon: ShoppingBag },
] as const;
type Section = MarketingPublication["section"];
type Tool = Section | "drink";

function CopyFields({ content, onChange, tenant, variant, theme }: {
  content: MarketingContent;
  onChange: (content: MarketingContent) => void;
  tenant: string;
  variant: "hero" | "poster" | "announcement";
  theme: Record<string, string>;
}) {
  const poster = variant === "poster";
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
          <h3 className="text-sm font-semibold">Botones</h3>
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
            <div className="space-y-1">
              <p className="text-xs text-[var(--p-muted)]">Vista previa del botón</p>
              <div style={{ ...theme, fontFamily: "var(--font-body)" } as CSSProperties}
                className={`min-w-0 rounded-lg p-2 ${variant === "poster" ? "bg-[var(--surface-0)] text-[var(--text-primary)]" : "bg-neutral-950 text-white"}`}>
                <PromoActionPreview label={action.label} variant={variant} index={index} count={content.actions.length} />
              </div>
            </div>
            <label className="block text-sm font-medium">Enlace
              <input className={input} required={!poster} maxLength={500} placeholder={poster ? "Vacío para continuar el pedido" : `#carta o /pedir/${tenant}/reservar`} value={action.href} onChange={event => onChange({ ...content, actions: content.actions.map((item, n) => n === index ? { ...item, href: event.target.value } : item) })} />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function MarketingWeb({ tenant, initial, initialPoster, theme, name, fallbackImage, drinkSettings }: {
  tenant: string;
  initial: StorefrontMarketing;
  initialPoster: PromoPoster;
  theme: Record<string, string>;
  name: string;
  fallbackImage: string | null;
  drinkSettings: ReactNode;
}) {
  const [section, setSection] = useState<Tool>("banners");
  const [mobileView, setMobileView] = useState<"editor" | "preview">("editor");
  const [banners, setBanners] = useState(() => initial.banners.map((banner, index) => ({ ...banner, editorId: String(index) })));
  const [active, setActive] = useState(0);
  const [poster, setPoster] = useState(initialPoster);
  const [announcement, setAnnouncement] = useState<Announcement>(initial.announcement ?? { enabled: false, content: emptyMarketingContent });
  const [busy, setBusy] = useState<Section | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<Section, { message: string; error: boolean }>>>({});
  const current = sections.find(item => item.id === section)!;
  const [published, setPublished] = useState(() => ({
    banners: JSON.stringify(initial.banners),
    poster: JSON.stringify(initialPoster),
    announcement: JSON.stringify(initial.announcement ?? { enabled: false, content: emptyMarketingContent }),
  }));
  const bannerValues = banners.map(({ url, seconds, content }) => ({ url, seconds, content }));
  const dirty = {
    banners: JSON.stringify(bannerValues) !== published.banners,
    poster: JSON.stringify(poster) !== published.poster,
    announcement: JSON.stringify(announcement) !== published.announcement,
  };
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
    if (section === "drink" || busy) return;
    const payload: MarketingPublication = section === "banners" ? { section, banners: bannerValues }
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
      const snapshot = payload.section === "banners" ? payload.banners : payload.section === "poster" ? payload.poster : payload.announcement;
      setPublished(value => ({ ...value, [section]: JSON.stringify(snapshot) }));
      setFeedback(value => ({ ...value, [section]: { message: "Publicado en tu web.", error: false } }));
    } catch (error) {
      setFeedback(value => ({ ...value, [section]: { message: error instanceof Error ? error.message : "No se pudo publicar.", error: true } }));
    } finally {
      setBusy(null);
    }
  }

  const preview = section === "banners" ? { kind: "banners" as const, banner, fallbackImage, fallbackContent }
    : section === "poster" ? { kind: "poster" as const, poster } : { kind: "announcement" as const, announcement };
  const message = section === "drink" ? undefined : feedback[section];
  const previewOnly = mobileView === "preview";
  const missingImage = section === "banners" && banners.some(item => !item.url);

  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-5 sm:space-y-7">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Promoción web</h1>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Elige qué quieres mostrar en la web de pedidos.</p>
      </header>

      <nav className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" aria-label="Herramientas de promoción web">
        {sections.map(({ id, name, description, icon: Icon }) => (
          <button key={id} type="button" onClick={() => { setSection(id); setMobileView("editor"); }} aria-pressed={section === id} aria-label={name} aria-describedby={`marketing-help-${id}${id !== "drink" && dirty[id] ? ` marketing-draft-${id}` : ""}`}
            className={`flex min-w-0 flex-col items-start gap-2 rounded-2xl border px-3 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--p-brand)] sm:px-4 ${section === id ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)]" : "border-[var(--p-line)] bg-[var(--p-surface)] hover:bg-[var(--p-bg)]"}`}>
            <span className="flex w-full items-center justify-between gap-2">
              <Icon aria-hidden size={19} className="shrink-0 text-[var(--p-brand)]" />
              {id !== "drink" && dirty[id] && <span id={`marketing-draft-${id}`} className="text-[11px] font-medium text-[var(--p-muted)]">Sin publicar</span>}
            </span>
            <span>
              <span className="block text-sm font-semibold leading-tight">{name}</span>
              <span id={`marketing-help-${id}`} className="mt-1 block text-xs leading-snug text-[var(--p-muted)]">{description}</span>
            </span>
          </button>
        ))}
      </nav>

      <div hidden={section !== "drink"}>{drinkSettings}</div>

      {section !== "drink" && "publish" in current && <>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 xl:hidden">
          <span className="text-sm font-semibold">{current.name}</span>
          <button type="button" className={ghostBtn} aria-expanded={previewOnly} aria-controls="marketing-preview"
            onClick={() => setMobileView(previewOnly ? "editor" : "preview")}>
            {previewOnly ? <ArrowLeft aria-hidden size={16} className="mr-2 inline align-middle" /> : <Eye aria-hidden size={17} className="mr-2 inline align-middle" />}
            {previewOnly ? "Volver a editar" : "Ver vista previa"}
          </button>
        </div>
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
          <form className={`min-w-0 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] ${previewOnly ? "hidden xl:block" : ""}`} onSubmit={event => { event.preventDefault(); void publish(); }}>
            <div className="border-b border-[var(--p-line)] px-4 py-4 sm:px-5">
              <h2 className="sr-only text-lg font-semibold xl:not-sr-only">{current.name}</h2>
              <p className="text-sm text-[var(--p-muted)] xl:mt-1">{section === "banners" ? "Puedes añadir hasta cinco imágenes. Con dos o más, se alternan solas." : section === "poster" ? "Se abre después de elegir cómo pedir o reservar. Puedes usar una imagen, texto o ambos." : "El aviso aparece encima de la cabecera de la web."}</p>
            </div>
            <fieldset disabled={busy !== null} className="min-w-0 space-y-5 p-4 sm:p-5">
              {section === "banners" && <>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Imágenes de cabecera">
                  {banners.map((item, index) => (
                    <button type="button" key={item.editorId} aria-pressed={index === active} className={`min-h-11 rounded-full border border-[var(--p-line)] px-3 text-sm font-semibold ${index === active ? "bg-[var(--p-bg)]" : ""}`} onClick={() => setActive(index)}>Banner {index + 1}</button>
                  ))}
                  {banners.length < MAX_HERO_BANNERS && <button type="button" className={ghostBtn} onClick={() => {
                    setActive(banners.length);
                    setBanners([...banners, { url: "", seconds: DEFAULT_BANNER_SECONDS, content: emptyMarketingContent, editorId: crypto.randomUUID() }]);
                    setFeedback(value => ({ ...value, banners: undefined }));
                  }}><Plus aria-hidden size={16} className="mr-1 inline" />Nuevo banner</button>}
                </div>
                {banner ? (
                  <div className="space-y-4" key={banner.editorId}>
                    <ImagePicker tenant={tenant} hideDragHint value={banner.url} onChange={url => updateBanner({ url })} />
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <label className="block text-sm font-medium">Duración en segundos
                        <input className={`${input} block max-w-24`} type="number" min={1} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(banner.seconds) ? "" : banner.seconds} onChange={event => updateBanner({ seconds: event.currentTarget.valueAsNumber })} />
                      </label>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className={ghostBtn} disabled={active === 0} onClick={() => moveBanner(-1)} aria-label="Subir imagen en el orden"><ArrowUp aria-hidden size={16} /></button>
                        <button type="button" className={ghostBtn} disabled={active === banners.length - 1} onClick={() => moveBanner(1)} aria-label="Bajar imagen en el orden"><ArrowDown aria-hidden size={16} /></button>
                        <button type="button" className={ghostBtn} onClick={() => {
                          setBanners(banners.filter((_, index) => index !== active));
                          setActive(Math.max(0, active - 1));
                          setFeedback(value => ({ ...value, banners: undefined }));
                        }}>Eliminar</button>
                      </div>
                    </div>
                    <CopyFields tenant={tenant} theme={theme} variant="hero" content={banner.content ?? fallbackContent} onChange={content => updateBanner({ content })} />
                  </div>
                ) : <p className="text-sm text-[var(--p-muted)]">Ahora se muestra la imagen de Marca. Añade una imagen para personalizar la cabecera.</p>}
              </>}
              {section === "poster" && <>
                <ImagePicker tenant={tenant} hideDragHint value={poster.image ?? ""} onChange={image => updatePoster({ ...poster, image: image || null })} />
                <label className="block text-sm font-medium">Retraso al mostrar (segundos)
                  <input className={`${input} block max-w-24`} type="number" min={0} max={MAX_MARKETING_SECONDS} required value={Number.isNaN(poster.delay) ? "" : poster.delay} onChange={event => updatePoster({ ...poster, delay: event.currentTarget.valueAsNumber })} />
                </label>
                <CopyFields tenant={tenant} theme={theme} variant="poster" content={poster.content} onChange={content => updatePoster({ ...poster, content })} />
              </>}
              {section === "announcement" && <>
                <label className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--p-bg)] px-3 text-sm font-medium">
                  <input type="checkbox" checked={announcement.enabled} onChange={event => updateAnnouncement({ ...announcement, enabled: event.target.checked })} />
                  Mostrar encima de la cabecera
                </label>
                <CopyFields tenant={tenant} theme={theme} variant="announcement" content={announcement.content} onChange={content => updateAnnouncement({ ...announcement, content })} />
              </>}
            </fieldset>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--p-line)] p-4 sm:px-5">
              <div className="min-w-0 grow text-sm text-[var(--p-muted)]">
                {message ? <p role={message.error ? "alert" : "status"} className={message.error ? "font-semibold text-[var(--p-accent)]" : "font-semibold text-[var(--p-brand)]"}>{message.message}</p>
                  : missingImage ? "Añade una imagen a cada banner para publicar."
                    : dirty[section] ? "Cambios sin publicar" : "Sin cambios pendientes"}
              </div>
              <button type="submit" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy !== null || missingImage || !dirty[section]}>
                {busy === section ? "Publicando…" : current.publish}
              </button>
            </footer>
          </form>
          <div id="marketing-preview" className={`min-w-0 xl:sticky xl:top-6 ${previewOnly ? "" : "hidden xl:block"}`}>
            <MarketingPreview preview={preview} theme={theme} name={name} />
          </div>
        </div>
      </>}
    </div>
  );
}
