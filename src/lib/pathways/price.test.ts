import { describe, expect, it } from "vitest";
import { priceAnchor, scaledPrice } from "./price";

const comps = [
  { p: 2_000_000, g: 150 },
  { p: 2_600_000, adj: -10, g: 200 },
  { p: 3_000_000, g: 240 },
];

describe("priceAnchor", () => {
  it("3 comparables with a floor area: their median adjusted price at their median area", () => {
    expect(priceAnchor({ comps: [...comps, { p: 9_000_000 }], priceOverride: 1_000_000, gfaEach: 100 })).toMatchObject({ price: 2_340_000, gfa: 200, confirmed: true });
  });
  it("fewer: the site's own price at its modelled floor area, Unconfirmed", () => {
    const two = comps.slice(0, 2);
    expect(priceAnchor({ comps: two, priceOverride: 2_650_000, gfaEach: 154 })).toMatchObject({ price: 2_650_000, gfa: 154, confirmed: false });
    expect(priceAnchor({ comps: two, priceOverride: 0, gfaEach: 154 })).toMatchObject({ price: 2_170_000, gfa: 154, confirmed: false });
  });
  it("no price or no floor area: nothing to scale from", () => {
    expect(priceAnchor({ comps: [], priceOverride: 0, gfaEach: 154 })).toBeNull();
    expect(priceAnchor({ comps: [], priceOverride: 2_000_000, gfaEach: 0 })).toBeNull();
  });
});

describe("scaledPrice", () => {
  const a = { price: 1_000_000, gfa: 100, confirmed: false, basis: "" };
  it("price × (area ÷ known area)^e", () => {
    expect(scaledPrice(a, 100, 0.75)).toBe(1_000_000);
    expect(scaledPrice(a, 200, 0.75)).toBeCloseTo(1_681_792.83, 1);
    expect([scaledPrice(a, 200, 0), scaledPrice(a, 200, 1)]).toEqual([1_000_000, 2_000_000]);
  });
});
