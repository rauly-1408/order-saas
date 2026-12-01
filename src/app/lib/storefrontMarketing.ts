export const MAX_HERO_BANNERS = 5;
export const DEFAULT_BANNER_SECONDS = 5;
export const MAX_MARKETING_SECONDS = 120;

export type MarketingAction = { label: string; href: string };
export type MarketingContent = { title: string; body: string; actions: MarketingAction[] };
export type HeroBanner = { url: string; seconds: number; content?: MarketingContent };
export type PromoPoster = { image: string | null; delay: number; content: MarketingContent };
export type Announcement = { enabled: boolean; content: MarketingContent };
export type StorefrontMarketing = { banners: HeroBanner[]; promoDelay: number; poster?: PromoPoster; announcement?: Announcement };
export type MarketingPublication =
  | { section: "banners"; banners: HeroBanner[] }
  | { section: "poster"; poster: PromoPoster }
  | { section: "announcement"; announcement: Announcement };

export const emptyMarketingContent: MarketingContent = { title: "", body: "", actions: [] };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const isText = (value: unknown, length: number): value is string => typeof value === "string" && value.length <= length;
const isMedia = (value: unknown): value is string => typeof value === "string" && /^\/api\/media\/[a-z\d-]+\/[a-z\d]+$/i.test(value);
export const validMarketingSeconds = (value: unknown, min: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= MAX_MARKETING_SECONDS;

function validDestination(href: string) {
  if (/[\u0000-\u0020\u007f\\]/.test(href)) return false;
  if (href.startsWith("#")) return /^#[a-z\d_-]+$/i.test(href);
  if (href.startsWith("/")) return !href.startsWith("//");
  if (!href.startsWith("https://")) return false;
  try {
    const url = new URL(href);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

function parseContent(raw: unknown, allowContinue = false): MarketingContent | null {
  const { title, body, actions } = record(raw);
  if (!isText(title, 100) || !isText(body, 250) || !Array.isArray(actions) || actions.length > 2) return null;
  const parsed: MarketingAction[] = [];
  for (const rawAction of actions) {
    const { label, href } = record(rawAction);
    if (!isText(label, 36) || !label.trim() || !isText(href, 500)) return null;
    const destination = href.trim();
    if (!(allowContinue && !destination) && !validDestination(destination)) return null;
    parsed.push({ label: label.trim(), href: destination });
  }
  return { title: title.trim(), body: body.trim(), actions: parsed };
}

function parseBanners(raw: unknown): HeroBanner[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_HERO_BANNERS) return null;
  const banners: HeroBanner[] = [];
  for (const entry of raw) {
    const { url, seconds, content } = record(entry);
    if (!isMedia(url) || !validMarketingSeconds(seconds, 1)) return null;
    if (content === undefined) banners.push({ url, seconds });
    else {
      const parsed = parseContent(content);
      if (!parsed) return null;
      banners.push({ url, seconds, content: parsed });
    }
  }
  return banners;
}

function parsePoster(raw: unknown, legacyImage?: string | null): PromoPoster | null {
  const { image, delay, content } = record(raw);
  const parsed = parseContent(content, true);
  if (!parsed || !validMarketingSeconds(delay, 0) || !(image === null || isMedia(image) || (typeof image === "string" && !!legacyImage && image === legacyImage))) return null;
  return { image, delay, content: parsed };
}

function parseAnnouncement(raw: unknown): Announcement | null {
  const { enabled, content } = record(raw);
  const parsed = parseContent(content);
  if (typeof enabled !== "boolean" || !parsed || (enabled && !parsed.title)) return null;
  return { enabled, content: parsed };
}

export function parseMarketingPublication(value: unknown, legacyImage?: string | null): MarketingPublication | null {
  const data = record(value);
  switch (data.section) {
    case "banners": {
      const banners = parseBanners(data.banners);
      return banners ? { section: "banners", banners } : null;
    }
    case "poster": {
      const poster = parsePoster(data.poster, legacyImage);
      return poster ? { section: "poster", poster } : null;
    }
    case "announcement": {
      const announcement = parseAnnouncement(data.announcement);
      return announcement ? { section: "announcement", announcement } : null;
    }
    default: return null;
  }
}

export function readStorefrontMarketing(settings: unknown, legacyImage?: string | null): StorefrontMarketing {
  const value = record(record(settings).storefrontMarketing);
  return {
    banners: parseBanners(value.banners) ?? [],
    promoDelay: validMarketingSeconds(value.promoDelay, 0) ? value.promoDelay : 0,
    poster: parsePoster(value.poster, legacyImage) ?? undefined,
    announcement: parseAnnouncement(value.announcement) ?? undefined,
  };
}

export function resolvePromoPoster(marketing: StorefrontMarketing | undefined, image: string | null, label: string): PromoPoster {
  return marketing?.poster ?? { image, delay: marketing?.promoDelay ?? 0, content: { ...emptyMarketingContent, actions: image ? [{ label, href: "" }] : [] } };
}

export function hasPromoPoster(poster: PromoPoster): boolean {
  return Boolean(poster.image || poster.content.title || poster.content.body);
}
