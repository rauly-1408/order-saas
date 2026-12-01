import { describe, expect, it } from "vitest";
import { parseStorefrontMarketing, readStorefrontMarketing } from "../storefrontMarketing";

const banner = { url: "/api/media/estafeten/cmx123", seconds: 5 };

describe("storefront marketing", () => {
  it("preserves order and individual timings for up to five banners", () => {
    const banners = Array.from({ length: 5 }, (_, i) => ({ ...banner, seconds: i + 1 }));
    expect(parseStorefrontMarketing({ banners, promoDelay: 3 })).toEqual({ banners, promoDelay: 3 });
    expect(parseStorefrontMarketing({ banners: [...banners, banner], promoDelay: 3 })).toBeNull();
  });

  it("accepts an empty configuration and preserves immediate display for legacy stores", () => {
    const empty = { banners: [], promoDelay: 0 };
    expect(parseStorefrontMarketing(empty)).toEqual(empty);
    expect(readStorefrontMarketing({ deliveryEnabled: true })).toEqual(empty);
  });

  it("rejects fractional, out-of-range and non-media values", () => {
    for (const seconds of [0, 3.5, 121]) {
      expect(parseStorefrontMarketing({ banners: [{ ...banner, seconds }], promoDelay: 0 })).toBeNull();
    }
    expect(parseStorefrontMarketing({ banners: [], promoDelay: -1 })).toBeNull();
    expect(parseStorefrontMarketing({ banners: [{ ...banner, url: "https://example.com/image.jpg" }], promoDelay: 0 })).toBeNull();
  });
});
