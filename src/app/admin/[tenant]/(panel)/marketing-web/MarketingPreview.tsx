"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Announcement, HeroBanner, MarketingContent, PromoPoster } from "@/app/lib/storefrontMarketing";
import { hasPromoPoster } from "@/app/lib/storefrontMarketing";
import { AnnouncementBar, HeaderPromotion, PromotionPosterVisual } from "@/app/pedir/[tenant]/PromotionVisuals";

type Preview =
  | { kind: "banners"; banner?: HeroBanner; fallbackImage: string | null; fallbackContent: MarketingContent }
  | { kind: "poster"; poster: PromoPoster }
  | { kind: "announcement"; announcement: Announcement };

export default function MarketingPreview({ preview, theme, name }: { preview: Preview; theme: Record<string, string>; name: string }) {
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const viewport = device === "mobile" ? 390 : 1024;
  const scale = width > 0 ? Math.min(width / viewport, 1) : 1;

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const previewStyle = { ...theme, width: viewport, zoom: scale, fontFamily: "var(--font-body)" } as CSSProperties;
  return (
    <aside className="min-w-0 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-base font-semibold">Vista previa</h2><p className="mt-0.5 text-xs text-[var(--p-muted)]">Incluye tus cambios sin publicar.</p></div>
        <div className="flex gap-1 rounded-full bg-[var(--p-bg)] p-1" role="group" aria-label="Dispositivo">
          {(["mobile", "desktop"] as const).map(item => (
            <button type="button" key={item} aria-pressed={device === item} onClick={() => setDevice(item)} className={`min-h-11 rounded-full px-3 text-xs font-semibold ${device === item ? "bg-[var(--p-surface)] shadow-sm" : "text-[var(--p-muted)]"}`}>
              {item === "mobile" ? "Móvil" : "Escritorio"}
            </button>
          ))}
        </div>
      </div>
      <div ref={frame} className={`mx-auto overflow-hidden border border-[var(--p-line)] bg-[var(--p-bg)] ${device === "mobile" ? "max-w-[390px] rounded-[26px]" : "rounded-xl"}`}>
        <div style={previewStyle} className="@container overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
          {preview.kind === "announcement" && <AnnouncementBar announcement={preview.announcement} preview />}
          <div className="flex h-16 items-center border-b border-[var(--border)] bg-[var(--header-bg)] px-4 font-bold @lg:px-8" style={{ color: theme["--text-primary"] }}>{name}</div>
          {preview.kind === "banners" && (
            <div className="relative flex min-h-[240px] flex-col justify-end px-4 py-7 @lg:min-h-[440px] @lg:px-8 @lg:py-16" style={{ backgroundColor: "var(--brand-accent)", backgroundImage: (preview.banner?.url || preview.fallbackImage) ? `linear-gradient(90deg,rgba(0,0,0,.75),rgba(0,0,0,.15)),url("${preview.banner?.url || preview.fallbackImage}")` : undefined, backgroundSize: "cover", backgroundPosition: "center" }}>
              <HeaderPromotion content={preview.banner?.content ?? preview.fallbackContent} preview />
            </div>
          )}
          {preview.kind === "poster" && hasPromoPoster(preview.poster) && (
            <div className="flex min-h-[360px] items-center justify-center bg-black/65 p-4 @lg:min-h-[480px]">
              <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-[var(--surface-0)] shadow-2xl">
                <span aria-hidden className="absolute top-2 right-2 grid size-11 place-items-center rounded-full bg-black/75 text-xl text-white">×</span>
                <div className={preview.poster.image ? "" : "pt-10"}>
                  <PromotionPosterVisual poster={preview.poster} imageAlt="Cartel promocional" preview />
                </div>
              </div>
            </div>
          )}
          {preview.kind === "poster" && !hasPromoPoster(preview.poster) && <p className="px-5 py-12 text-center text-sm">Añade una imagen o texto para ver el cartel.</p>}
          {preview.kind === "announcement" && !preview.announcement.enabled && <p className="px-5 py-12 text-center text-sm">El banner superior está desactivado.</p>}
        </div>
      </div>
    </aside>
  );
}
