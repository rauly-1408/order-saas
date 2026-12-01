export const MAX_HERO_BANNERS = 5;
export const DEFAULT_BANNER_SECONDS = 5;
export const MAX_MARKETING_SECONDS = 120;

export type HeroBanner = { url: string; seconds: number };
export type StorefrontMarketing = { banners: HeroBanner[]; promoDelay: number };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export const validMarketingSeconds = (value: unknown, min: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= MAX_MARKETING_SECONDS;

export function parseStorefrontMarketing(value: unknown): StorefrontMarketing | null {
  const { banners, promoDelay } = record(value);
  if (!Array.isArray(banners) || banners.length > MAX_HERO_BANNERS || !validMarketingSeconds(promoDelay, 0)) return null;
  const parsed: HeroBanner[] = [];
  for (const raw of banners) {
    const { url, seconds } = record(raw);
    if (typeof url !== "string" || !/^\/api\/media\/[a-z\d-]+\/[a-z\d]+$/i.test(url) || !validMarketingSeconds(seconds, 1)) return null;
    parsed.push({ url, seconds });
  }
  return { banners: parsed, promoDelay };
}

export function readStorefrontMarketing(settings: unknown): StorefrontMarketing {
  return parseStorefrontMarketing(record(settings).storefrontMarketing) ?? { banners: [], promoDelay: 0 };
}
