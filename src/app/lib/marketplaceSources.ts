export const MARKETPLACE_SOURCES = {
  GLOVO: "Glovo",
  UBER_EATS: "Uber Eats",
  JUST_EAT: "Just Eat",
} as const;

export type MarketplaceSource = keyof typeof MARKETPLACE_SOURCES;

export function isMarketplaceSource(source: string): source is MarketplaceSource {
  return Object.hasOwn(MARKETPLACE_SOURCES, source);
}
