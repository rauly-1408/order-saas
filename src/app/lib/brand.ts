// Identidad de marca (Panel → Configuración → Marca): imágenes, fuentes, paleta y
// presencia online. Funciones puras: las usan la API, la carta y el panel.
// Ver docs/PERSONALIZACION.md

// ── Imágenes ────────────────────────────────────────────────────────────
export type AssetKind = "FAVICON" | "LOGO" | "LOGO_MONO" | "LOGO_SQUARE" | "HERO" | "WELCOME_PROMO";

export const ASSETS: Record<AssetKind, { slug: string; brandingKey: string; title: string; help: string; maxSide: number; keepAlpha: boolean }> = {
  FAVICON: { slug: "favicon", brandingKey: "faviconUrl", title: "Favicon", help: "El icono pequeño de la pestaña del navegador. Cuadrado.", maxSide: 128, keepAlpha: true },
  LOGO: { slug: "logo", brandingKey: "logoUrl", title: "Logotipo principal", help: "Se muestra en la cabecera de tu carta. PNG con fondo transparente, formato horizontal.", maxSide: 1200, keepAlpha: true },
  LOGO_MONO: { slug: "logo-mono", brandingKey: "logoMonoUrl", title: "Logotipo en blanco y negro", help: "Para imprimir tickets y recibos. PNG con fondo transparente.", maxSide: 1200, keepAlpha: true },
  LOGO_SQUARE: { slug: "logo-square", brandingKey: "logoSquareUrl", title: "Logotipo cuadrado", help: "Icono de la app del panel y perfiles (1:1). PNG o JPG con color de fondo.", maxSide: 512, keepAlpha: true },
  HERO: { slug: "hero", brandingKey: "heroImageUrl", title: "Imagen de cabecera", help: "Foto de portada de la carta. Horizontal; se recorta en móvil.", maxSide: 1800, keepAlpha: false },
  WELCOME_PROMO: { slug: "welcome-promo", brandingKey: "welcomePromoImageUrl", title: "Cartel promocional", help: "Se muestra en un modal después de elegir cómo hacer el pedido. Quita la imagen para ocultarlo.", maxSide: 1800, keepAlpha: false },
};

export const ASSET_KINDS = Object.keys(ASSETS) as AssetKind[];
export const MAX_ASSET_BYTES = 1_500_000;
export const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"] as const;

export function assetKindFromSlug(slug: string): AssetKind | null {
  return ASSET_KINDS.find((k) => ASSETS[k].slug === slug) ?? null;
}

// Tipo real del archivo por sus primeros bytes (no nos fiamos de la cabecera).
export function sniffImage(bytes: Uint8Array): (typeof ALLOWED_MIME)[number] | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

// ── Fuentes ─────────────────────────────────────────────────────────────
// Todas se sirven desde nuestro dominio con next/font (ver brandFonts.ts): ninguna
// se pide a Google Fonts desde el navegador del cliente.
export type BrandFont = { name: string; css: string; kind: "texto" | "rótulo" | "elegante" };

export const BRAND_FONTS: BrandFont[] = [
  { name: "Inter", css: "var(--font-inter), -apple-system, BlinkMacSystemFont, system-ui, sans-serif", kind: "texto" },
  { name: "DM Sans", css: "var(--font-dm-sans), system-ui, sans-serif", kind: "texto" },
  { name: "Poppins", css: "var(--font-poppins), system-ui, sans-serif", kind: "texto" },
  { name: "Montserrat", css: "var(--font-montserrat), system-ui, sans-serif", kind: "texto" },
  { name: "Nunito", css: "var(--font-nunito), system-ui, sans-serif", kind: "texto" },
  { name: "Anton", css: "var(--font-display), Anton, Impact, sans-serif", kind: "rótulo" },
  { name: "Bebas Neue", css: "var(--font-bebas), Impact, sans-serif", kind: "rótulo" },
  { name: "Oswald", css: "var(--font-oswald), Impact, sans-serif", kind: "rótulo" },
  { name: "Archivo Black", css: "var(--font-archivo-black), Impact, sans-serif", kind: "rótulo" },
  { name: "Playfair Display", css: "var(--font-playfair), Georgia, serif", kind: "elegante" },
  { name: "DM Serif Display", css: "var(--font-dm-serif), Georgia, serif", kind: "elegante" },
  { name: "Lora", css: "var(--font-lora), Georgia, serif", kind: "elegante" },
  { name: "Pacifico", css: "var(--font-pacifico), cursive", kind: "elegante" },
];

export function fontByName(name: unknown): BrandFont | null {
  return BRAND_FONTS.find((f) => f.name === name) ?? null;
}


// ── Paleta ──────────────────────────────────────────────────────────────
export const COLOR_KEYS = [
  "primaryColor", // acento: botones principales ("Añadir", "Pedir")
  "headingColor", // títulos de las secciones de la carta
  "headerColor", // barra superior
  "backgroundColor", // fondo
  "secondaryColor", // avisos y descuentos
  "surfaceColor", // tarjetas
  "textPrimary",
  "textSecondary",
  "borderColor",
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

// Contraste WCAG entre dos colores (1–21).
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : Math.pow((c / 255 + 0.055) / 1.055, 2.4));
    return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ── Presencia online ────────────────────────────────────────────────────
export type OnlinePresence = {
  seoTitle: string | null;
  seoDescription: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  website: string | null;
  reviewsUrl: string | null; // reseñas de Google
  youtube: string | null;
  x: string | null;
  tripadvisor: string | null;
  shareImageUrl: string | null; // imagen al compartir el enlace (si no, la de cabecera)
  googleVerification: string | null; // código de Google Search Console (meta google-site-verification)
};

export const SOCIAL_FIELDS: { key: keyof OnlinePresence; label: string; placeholder: string }[] = [
  { key: "instagram", label: "Instagram", placeholder: "https://instagram.com/turestaurante" },
  { key: "facebook", label: "Facebook", placeholder: "https://facebook.com/turestaurante" },
  { key: "tiktok", label: "TikTok", placeholder: "https://tiktok.com/@turestaurante" },
  { key: "website", label: "Página web", placeholder: "https://turestaurante.com" },
  { key: "reviewsUrl", label: "Reseñas de Google", placeholder: "https://g.page/r/…/review" },
  { key: "youtube", label: "YouTube", placeholder: "https://youtube.com/@turestaurante" },
  { key: "x", label: "X (Twitter)", placeholder: "https://x.com/turestaurante" },
  { key: "tripadvisor", label: "Tripadvisor", placeholder: "https://tripadvisor.es/Restaurant_Review-…" },
];

export function parseOnline(raw: unknown): OnlinePresence {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const url = (v: unknown) => {
    const s = text(v, 300);
    if (!s) return null;
    try {
      const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
      return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
      return null;
    }
  };
  return {
    seoTitle: text(r.seoTitle, 70),
    seoDescription: text(r.seoDescription, 160),
    instagram: url(r.instagram),
    facebook: url(r.facebook),
    tiktok: url(r.tiktok),
    website: url(r.website),
    reviewsUrl: url(r.reviewsUrl),
    youtube: url(r.youtube),
    x: url(r.x),
    tripadvisor: url(r.tripadvisor),
    // Imagen de Archivos (ruta propia /api/…) o una dirección completa.
    shareImageUrl: typeof r.shareImageUrl === "string" && r.shareImageUrl.startsWith("/") ? (/^\/api\/[\w/.-]+(\?[\w=&.-]*)?$/.test(r.shareImageUrl) ? r.shareImageUrl : null) : url(r.shareImageUrl),
    // Solo el código (si pegan la etiqueta entera, se saca el content="…").
    googleVerification: (() => {
      const t = text(r.googleVerification, 400);
      const code = t ? (/content=["']([^"']+)["']/.exec(t)?.[1] ?? t) : null;
      return code && /^[\w-]{10,100}$/.test(code) ? code : null;
    })(),
  };
}

export const LOGO_ALIGNMENTS = [
  { value: "left", label: "Izquierda", className: "justify-self-start" },
  { value: "center", label: "Centro", className: "justify-self-center" },
  { value: "right", label: "Derecha", className: "justify-self-end" },
] as const;
export type LogoAlignment = (typeof LOGO_ALIGNMENTS)[number]["value"];

export function isLogoAlignment(value: unknown): value is LogoAlignment {
  return LOGO_ALIGNMENTS.some(alignment => alignment.value === value);
}

export function logoAlignmentClass(value: LogoAlignment): string {
  return LOGO_ALIGNMENTS.find(alignment => alignment.value === value)?.className ?? LOGO_ALIGNMENTS[0].className;
}

export const LOGO_SIZES = {
  compact: { label: "Compacto", row: 64, image: 36, width: 150 },
  regular: { label: "Mediano", row: 72, image: 48, width: 195 },
  large: { label: "Grande", row: 80, image: 64, width: 240 },
  extraLarge: { label: "Extra grande", row: 140, image: 120, width: 300 },
} as const;
export type LogoSize = keyof typeof LOGO_SIZES;

export function isLogoSize(value: unknown): value is LogoSize {
  return typeof value === "string" && Object.hasOwn(LOGO_SIZES, value);
}

// ── Validación de lo que guarda Personalización ─────────────────────────
export type BrandInput = {
  name: string;
  colors: Partial<Record<ColorKey, string | null>>;
  headingFontName: string;
  bodyFontName: string;
  headingCase: "normal" | "uppercase";
  borderRadius: string;
  menusPerRow: number;
  logoAlignment?: LogoAlignment;
  logoSize?: LogoSize;
  online: OnlinePresence;
};

export function parseBrand(body: unknown): BrandInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name || name.length > 60) return "El nombre de la marca es obligatorio (máx. 60 caracteres)";
  const rawColors = (b.colors ?? {}) as Record<string, unknown>;
  const colors: BrandInput["colors"] = {};
  for (const k of COLOR_KEYS) {
    const v = rawColors[k];
    if (v == null || v === "") colors[k] = null; // vacío = valor por defecto
    else if (isHex(v)) colors[k] = v.toLowerCase();
    else return `Color no válido: ${v}`;
  }
  if (!colors.primaryColor || !colors.backgroundColor) return "El color de acento y el de fondo son obligatorios";
  const heading = fontByName(b.headingFontName);
  const body_ = fontByName(b.bodyFontName);
  if (!heading || !body_) return "Fuente no válida";
  const radius = Number(b.borderRadius);
  if (!Number.isInteger(radius) || radius < 0 || radius > 28) return "Redondeo no válido";
  const perRow = Number(b.menusPerRow ?? 2);
  if (!Number.isInteger(perRow) || perRow < 2 || perRow > 5) return "Menús por fila no válido (2 a 5)";
  if (b.logoSize !== undefined && !isLogoSize(b.logoSize)) return "Tamaño del logo no válido";
  if (b.logoAlignment !== undefined && !isLogoAlignment(b.logoAlignment)) return "Alineación del logo no válida";
  return {
    name,
    colors,
    headingFontName: heading.name,
    bodyFontName: body_.name,
    headingCase: b.headingCase === "uppercase" ? "uppercase" : "normal",
    borderRadius: `${radius}px`,
    menusPerRow: perRow,
    ...(isLogoSize(b.logoSize) && { logoSize: b.logoSize }),
    ...(isLogoAlignment(b.logoAlignment) && { logoAlignment: b.logoAlignment }),
    online: parseOnline(b.online),
  };
}

// Nombre de la fuente a partir del CSS guardado (para marcas anteriores a este formulario).
export function fontNameFromCss(css: unknown, fallback: string): string {
  if (typeof css !== "string") return fallback;
  if (css.includes("--font-display")) return "Anton";
  if (css.includes("--font-inter")) return "Inter";
  return BRAND_FONTS.find((f) => css.includes(`'${f.name}'`) || css.startsWith(f.name))?.name ?? fallback;
}
