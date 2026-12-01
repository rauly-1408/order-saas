import { describe, expect, it } from "vitest";
import { emptyMarketingContent, parseMarketingPublication, readStorefrontMarketing, resolvePromoPoster } from "../storefrontMarketing";

const banner = { url: "/api/media/estafeten/cmx123", seconds: 5 };
const heading = { title: "Oferta", body: "Esta semana", actions: [{ label: "Ver la carta", href: "#carta" }] };

describe("storefront marketing", () => {
  it("preserves order, text and individual timings for up to five banners", () => {
    const banners = Array.from({ length: 5 }, (_, i) => ({ ...banner, content: heading, seconds: i + 1 }));
    expect(parseMarketingPublication({ section: "banners", banners })).toEqual({ section: "banners", banners });
    expect(parseMarketingPublication({ section: "banners", banners: [...banners, banner] })).toBeNull();
    expect(readStorefrontMarketing({ storefrontMarketing: { banners, promoDelay: 3 } })).toMatchObject({ banners, promoDelay: 3 });
  });

  it("retains a legacy poster until a published poster explicitly replaces it", () => {
    const legacy = "/brand/cartel.jpg";
    const marketing = readStorefrontMarketing({ storefrontMarketing: { banners: [], promoDelay: 3 } }, legacy);
    expect(resolvePromoPoster(marketing, legacy, "Lo quiero ya")).toMatchObject({ delay: 3, image: legacy });
    const poster = { image: null, delay: 0, content: emptyMarketingContent };
    expect(resolvePromoPoster(readStorefrontMarketing({ storefrontMarketing: { poster } }, legacy), legacy, "Lo quiero ya")).toEqual(poster);
  });

  it("validates only the section being published", () => {
    const announcement = { enabled: true, content: heading };
    expect(parseMarketingPublication({ section: "announcement", announcement, banners: "ignore" })).toEqual({ section: "announcement", announcement });
    expect(parseMarketingPublication({ section: "poster", poster: { image: null, delay: -1, content: heading } })).toBeNull();
    expect(parseMarketingPublication({ section: "banners", banners: [{ ...banner, seconds: 1.5 }] })).toBeNull();
    expect(parseMarketingPublication({ section: "announcement", announcement: { enabled: true, content: emptyMarketingContent } })).toBeNull();
  });

  it("accepts HTTPS, local destinations and poster continuation and rejects unsafe links", () => {
    for (const href of ["https://example.com/oferta", "/pedir/estafeten/reservar", "#carta"]) {
      const content = { ...heading, actions: [{ label: "Ir", href }] };
      expect(parseMarketingPublication({ section: "banners", banners: [{ ...banner, content }] })).not.toBeNull();
    }
    for (const href of ["javascript:alert(1)", "//example.com", "/\\example.com", "https://a:b@example.com", ""]) {
      const content = { ...heading, actions: [{ label: "Ir", href }] };
      expect(parseMarketingPublication({ section: "banners", banners: [{ ...banner, content }] })).toBeNull();
    }
    const poster = { image: banner.url, delay: 5, content: { ...heading, actions: [{ label: "Continuar", href: "" }] } };
    expect(parseMarketingPublication({ section: "poster", poster })).toEqual({ section: "poster", poster });
  });
});
