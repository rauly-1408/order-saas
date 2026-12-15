"use client";

import { storefrontImageSize } from "@/app/lib/media";
import { mixBg } from "@/app/lib/cssCompat";
import type { CSSProperties } from "react";
import DietBadges from "./DietBadges";
import { AllergenRow } from "./FoodIcons";
import type { DietTag } from "@/app/lib/diet";
import { promotionConditions, type PromotionRule } from "@/app/lib/promotions";
import type { ComboSlotDef } from "@/app/lib/combos";
import { ui, type Lang } from "@/app/lib/i18n";

// Tarjetas de la tienda pública: promoción, menú (combo) y producto. Cada una
// con su propio aspecto para que no parezcan todas iguales. Usan las CSS vars
// del theme del tenant (definidas en MenuClient).

const euros = (cents: number) => (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

type Heading = { upperHeadings: boolean; lang?: Lang };
const headingStyle = (upper: boolean): CSSProperties => ({
  fontFamily: "var(--font-heading)",
  textTransform: upper ? "uppercase" : "none",
  fontWeight: upper ? 400 : 800,
  lineHeight: 0.95,
});

// ── Promoción: el número grande manda ("−15 %", "Envío gratis") ──────────
function bigValue(p: PromotionRule, lang: Lang): { value: string; caption: string } {
  const T = ui(lang);
  if (p.kind === "FREE_DELIVERY") return { value: T.freeDelivery, caption: T.athome };
  if (p.kind === "SECOND_UNIT_PERCENT") return { value: `−${p.value} %`, caption: lang === "en" ? "on the second item" : "en la segunda unidad" };
  if (p.kind === "ORDER_PERCENT") return { value: `−${p.value} %`, caption: T.onYourOrder };
  return { value: `−${euros(p.value).replace(",00", "")}`, caption: T.onYourOrder };
}

export function PromoTile({ promo, tone, upperHeadings, lang = "es" }: { promo: PromotionRule; tone: "accent" | "secondary" } & Heading) {
  const { value, caption } = bigValue(promo, lang);
  const cond = promotionConditions(promo, lang);
  const bg = tone === "accent" ? "var(--brand-accent)" : "var(--brand-secondary)";
  const fg = tone === "accent" ? "var(--on-accent)" : "var(--on-secondary)";
  return (
    <article className="s-shine p-lift relative flex min-h-[188px] w-[78vw] max-w-[320px] shrink-0 flex-col justify-between rounded-[22px] p-5 sm:w-[300px]" style={{ backgroundColor: bg, color: fg }}>
      {/* Formas decorativas en el tono de fondo de la carta */}
      <span aria-hidden className="absolute -right-10 -top-10 h-36 w-36 rounded-full opacity-15" style={{ backgroundColor: "var(--bg-base)" }} />
      <span aria-hidden className="absolute -bottom-12 right-8 h-24 w-24 rounded-full opacity-10" style={{ backgroundColor: "var(--bg-base)" }} />
      <p className="relative text-[11px] font-bold uppercase tracking-[0.1em] opacity-80">🏷️ {promo.name}</p>
      <div className="relative">
        <p className="text-[44px]" style={headingStyle(upperHeadings)}>
          {value}
        </p>
        <p className="mt-1 text-[13px] font-semibold opacity-90">{caption}</p>
      </div>
      <p className="relative text-[12px] opacity-85">{cond ? `${cond.charAt(0).toUpperCase()}${cond.slice(1)} · ` : ""}{ui(lang).appliesAlone}</p>
    </article>
  );
}

// ── Menú / combo: tarjeta ancha con los pasos numerados y el precio cerrado ─
export function ComboCard({
  name,
  description,
  priceCents,
  slots,
  qty,
  onAdd,
  upperHeadings,
  imageUrl,
  lang = "es",
}: { name: string; description: string; priceCents: number; slots: ComboSlotDef[]; qty: number; onAdd?: () => void; imageUrl?: string | null } & Heading) {
  const T = ui(lang);
  const steps = slots.map((s) => {
    const t = s.name.replace(/^elige (tu |un |una )?/i, "");
    // Pasos opcionales (p. ej. «Complementos») marcados como tales.
    return t.charAt(0).toUpperCase() + t.slice(1) + (s.required === false ? ` (${T.optionalStep.toLowerCase()})` : "");
  });
  return (
    <article
      // @max-[420px]: versión compacta cuando la tarjeta es estrecha (dos por pantalla en el móvil, 4-5 por fila en ordenador).
      className="p-lift group relative flex h-full flex-col overflow-hidden rounded-[26px] p-6 sm:p-7 @max-[420px]:p-4"
      // backgroundColor primero: en navegadores sin color-mix (Safari de iPad antiguos)
      // el degradado no se aplica y queda el color de la marca, no un fondo vacío.
      style={{ /* compat-ok: backgroundColor es la reserva */ backgroundColor: "var(--brand-accent)", backgroundImage: "linear-gradient(135deg, var(--brand-accent) 0%, color-mix(in srgb, var(--brand-accent) 78%, black) 100%)", color: "var(--on-accent)" }}
    >
      {/* Foto del menú (Carta → editar el menú → Imagen), arriba como en los productos. */}
      {imageUrl && (
        <div className="relative -mx-6 -mt-6 mb-5 overflow-hidden sm:-mx-7 sm:-mt-7 @max-[420px]:-mx-4 @max-[420px]:-mt-4 @max-[420px]:mb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={storefrontImageSize(imageUrl, 640)} alt={name} loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover transition-transform duration-700 group-hover:scale-105" />
        </div>
      )}
      <span aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full opacity-10" style={{ backgroundColor: "var(--bg-base)" }} />
      <div className="relative flex items-start justify-between gap-3">
        <span className="rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ backgroundColor: "var(--brand-secondary)", color: "var(--on-secondary)" }}>
          {T.menuBadge}
        </span>
        {qty > 0 && <span className="rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-semibold">{T.inYourOrder(qty)}</span>}
      </div>
      <h3 className="relative mt-4 text-[34px] sm:text-[40px] @max-[420px]:mt-2 @max-[420px]:text-[22px] @max-[420px]:leading-tight" style={headingStyle(upperHeadings)}>
        {name}
      </h3>
      {description && <p className="relative mt-2 max-w-md text-[14px] opacity-85 @max-[420px]:text-[12px]">{description}</p>}
      {/* Pasos: chips compactos para que quepan en una línea en ordenador y en dos en el móvil. */}
      <ol className="relative mt-5 flex flex-wrap items-center gap-1.5 @max-[420px]:mt-3 @max-[420px]:gap-1" aria-label={T.menuSteps}>
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span className="flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pr-2.5 pl-0.5 text-[12px] font-semibold @max-[420px]:pr-2 @max-[420px]:text-[11px]" style={mixBg("color-mix(in srgb, var(--bg-base) 18%, transparent)", "rgba(255,255,255,0.18)")}>
              <span className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold" style={{ backgroundColor: "var(--bg-base)", color: "var(--brand-accent)" }}>
                {i + 1}
              </span>
              {s}
            </span>
            {i < steps.length - 1 && <span aria-hidden className="text-[12px] opacity-60">+</span>}
          </li>
        ))}
      </ol>
      {/* Precio y botón siempre abajo: así dos menús en la misma fila miden lo mismo. */}
      <div className="relative mt-auto flex items-end justify-between gap-4 pt-6 @max-[420px]:flex-col @max-[420px]:items-stretch @max-[420px]:gap-2 @max-[420px]:pt-4">
        <div>
          <p className="text-[12px] opacity-75 @max-[420px]:text-[11px]">{T.allFor}</p>
          <p className="text-[38px] @max-[420px]:text-[26px]" style={headingStyle(upperHeadings)}>
            {euros(priceCents)}
          </p>
        </div>
        {onAdd && <button onClick={onAdd} className="p-press shrink-0 rounded-full px-5 py-3 text-[15px] font-bold shadow-[0_10px_24px_-10px_rgba(0,0,0,0.5)] @max-[420px]:w-full @max-[420px]:px-3 @max-[420px]:py-2.5 @max-[420px]:text-[13px]" style={{ backgroundColor: "var(--bg-base)", color: "var(--brand-accent)" }}>
          {T.buildMenu}
        </button>}
      </div>
    </article>
  );
}

// ── Producto: tarjeta clara con botón redondo "+" ─────────────────────────
export function ProductCard({
  name,
  description,
  priceCents,
  imageUrl,
  allergens,
  allergenKeys = [],
  dietTags = [],
  qty,
  simple,
  onAdd,
  onOpen,
  onInc,
  onDec,
  lang = "es",
  badge = null,
}: {
  name: string;
  description: string;
  priceCents: number;
  imageUrl?: string | null;
  allergens?: string[];
  allergenKeys?: string[]; // claves oficiales (en español) para los iconos
  dietTags?: DietTag[];
  qty: number;
  // «Recomendado» (lo marca el restaurante) o «Lo más pedido» (sale solo de las ventas).
  badge?: "featured" | "bestseller" | null;
  simple: boolean; // sin opciones: se puede sumar/restar aquí mismo
  onAdd?: () => void;
  onOpen?: () => void; // abre la ficha del producto (foto grande, descripción completa)
  onInc: () => void;
  onDec: () => void;
  lang?: Lang;
}) {
  const T = ui(lang);
  const stepper = simple && qty > 0;
  return (
    <article
      className={`p-lift group relative flex h-full flex-col overflow-hidden rounded-[var(--border-radius)] bg-[var(--surface-1)] ${imageUrl ? "min-h-[152px] sm:min-h-0" : ""}`}
      style={{ boxShadow: qty > 0 ? "0 0 0 2px var(--brand-accent)" : "0 1px 2px rgba(0,0,0,0.05)" }}
    >
      {/* Móvil: fila con los ingredientes a la izquierda y la foto a la derecha (como las apps de reparto).
          Desde tableta: tarjeta con la foto arriba. */}
      <button type="button" onClick={onOpen} aria-label={T.seeDetails(name)} className="flex flex-1 flex-row-reverse items-start text-left outline-offset-[-3px] sm:flex-col sm:items-stretch">
      {imageUrl && (
        <div className="relative m-3 ml-0 w-28 shrink-0 overflow-hidden rounded-xl sm:m-0 sm:w-full sm:rounded-none">
          {/* Cuadrada: las fotos de producto suelen serlo y así se ven enteras, sin recortar el bocadillo. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={storefrontImageSize(imageUrl, 256)}
            srcSet={storefrontImageSize(imageUrl, 256) !== imageUrl
              ? `${storefrontImageSize(imageUrl, 256)} 256w, ${storefrontImageSize(imageUrl, 640)} 640w`
              : undefined}
            sizes="(max-width: 639px) 112px, 320px"
            alt={name} loading="lazy" decoding="async" className="aspect-square w-full object-cover transition-transform duration-700 group-hover:scale-105" />
          {/* Sellos de dieta sobre la foto: arriba a la izquierda en el móvil;
              desde tableta, abajo, porque arriba va «Recomendado» */}
          <DietBadges tags={dietTags} lang={lang} size={24} className="absolute top-1.5 left-1.5 sm:top-auto sm:bottom-2 sm:left-2" />
        </div>
      )}
      {/* Sin foto: un recuadro con la inicial, para que la rejilla quede pareja */}
      {!imageUrl && (
        <div aria-hidden className="hidden aspect-square w-full items-center sm:flex justify-center" style={mixBg("color-mix(in srgb, var(--brand-accent) 7%, var(--surface-1))", "var(--surface-1)")}>
          <span className="text-[56px] leading-none text-[var(--brand-accent)] opacity-25" style={{ fontFamily: "var(--font-heading)" }}>
            {name.trim().charAt(0).toUpperCase()}
          </span>
        </div>
      )}
      {badge && (
        <span className="absolute left-2 top-2 hidden sm:block">
          <ProductBadge kind={badge} lang={lang} />
        </span>
      )}
      {qty > 0 && (
        <span className={`absolute right-4 top-4 h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold sm:right-2 sm:top-2 ${imageUrl ? "flex" : "hidden sm:flex"}`} style={{ backgroundColor: "var(--brand-accent)", color: "var(--on-accent)" }}>
          {qty}
        </span>
      )}
      {/* Los ingredientes se leen de un vistazo: hasta 4 líneas en el móvil y 3 en la tarjeta */}
      <div className="flex min-w-0 flex-1 flex-col p-3 pb-0 sm:px-4 sm:pt-3.5">
        {badge && <ProductBadge kind={badge} lang={lang} className="mb-1.5 self-start sm:hidden" />}
        {!imageUrl && dietTags.length > 0 && <DietBadges tags={dietTags} lang={lang} size={22} className="mb-1.5" />}
        <h3 className="line-clamp-2 text-[16px] font-bold leading-tight tracking-[-0.01em] text-[var(--text-primary)] [text-wrap:balance]">{name}</h3>
        {description && <p className="mt-1 line-clamp-4 text-[13px] leading-snug text-[var(--text-secondary)] sm:line-clamp-3">{description}</p>}
        {/* Alérgenos con iconos; sin claves (datos antiguos), en texto */}
        {allergenKeys.length > 0 ? (
          <span className="mt-2 block">
            <AllergenRow names={allergenKeys} lang={lang} size={20} />
          </span>
        ) : (
          allergens && allergens.length > 0 && <p className="mt-1 line-clamp-1 text-[11px] text-[var(--text-secondary)]">{T.allergens}: {allergens.join(", ")}</p>
        )}
      </div>
      </button>
      <div className={`flex items-center justify-between gap-2 px-3 pt-2 pb-3 sm:px-4 sm:pt-2.5 sm:pb-4 ${stepper ? "sm:flex-wrap" : ""}`}>
        <span className="text-[16px] font-bold tabular-nums text-[var(--brand-secondary)] sm:text-[17px]">{euros(priceCents)}</span>
        {onAdd && (stepper ? (
          <div className="flex w-28 items-center shadow-[0_8px_18px_-10px_rgba(0,0,0,0.5)] sm:w-full sm:shadow-none justify-between rounded-full bg-[var(--brand-accent)] p-1 text-[var(--on-accent)]">
            <button onClick={onDec} aria-label={T.removeOne(name)} className="p-press flex h-9 w-9 items-center justify-center rounded-full text-xl font-bold hover:bg-white/15">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M2.5 8h11" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
            </button>
            <span className="text-[15px] font-bold tabular-nums">{qty}</span>
            <button onClick={onInc} aria-label={T.addAnother(name)} className="p-press flex h-9 w-9 items-center justify-center rounded-full text-xl font-bold hover:bg-white/15">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
            </button>
          </div>
        ) : (
          <button
            onClick={onAdd}
            aria-label={T.addX(name)}
            title={T.add}
            className="p-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--brand-accent)] text-[22px] font-semibold leading-none text-[var(--on-accent)] shadow-[0_8px_18px_-10px_rgba(0,0,0,0.5)] transition-transform [@media(hover:hover)]:group-hover:scale-110"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
          </button>
        ))}
      </div>
    </article>
  );
}

function ProductBadge({ kind, lang, className = "" }: { kind: "featured" | "bestseller"; lang: Lang; className?: string }) {
  const T = ui(lang);
  return (
    <span
      className={`${className} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide shadow-[0_4px_12px_-6px_rgba(0,0,0,0.45)]`}
      style={kind === "featured" ? { backgroundColor: "var(--brand-accent)", color: "var(--on-accent)" } : { backgroundColor: "var(--surface-1)", color: "var(--brand-secondary)", boxShadow: "inset 0 0 0 1.5px var(--brand-secondary)" }}
    >
      {kind === "featured" ? <><span aria-hidden>★</span> {T.badgeFeatured}</> : T.badgeBestSeller}
    </span>
  );
}
