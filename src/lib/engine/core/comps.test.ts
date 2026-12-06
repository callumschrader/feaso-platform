import { describe, expect, it } from "vitest";
import { compStats } from "./comps.ts";

describe("compStats", () => {
  it("returns zeros with no priced comps", () => {
    expect(compStats([])).toEqual({ n: 0, med: 0, rate: 0 });
    expect(compStats([{ p: 0, g: 100 }])).toEqual({ n: 0, med: 0, rate: 0 });
  });

  it("takes the middle value for an odd count", () => {
    expect(compStats([{ p: 3 }, { p: 1 }, { p: 2 }]).med).toBe(2);
  });

  it("averages the two middle values for an even count", () => {
    expect(compStats([{ p: 4 }, { p: 1 }, { p: 3 }, { p: 2 }]).med).toBe(2.5);
  });

  it("applies the adjustment % before taking the median", () => {
    const s = compStats([{ p: 1000000, adj: -10 }, { p: 1000000, adj: 10 }, { p: 950000 }]);
    expect(s.med).toBeCloseTo(950000, 6);
  });

  it("averages $/m² only over comps with a floor area", () => {
    const s = compStats([{ p: 1000000, g: 100 }, { p: 1200000, adj: 0, g: 200 }, { p: 900000, g: 0 }]);
    expect(s.n).toBe(3);
    expect(s.rate).toBeCloseTo((10000 + 6000) / 2, 6);
  });

  it("reproduces the Earlwood benchmark comps", () => {
    const s = compStats([
      { p: 2050000, adj: 0, g: 0 },
      { p: 2900000, adj: 0, g: 0 },
      { p: 2905000, adj: 0, g: 0 },
      { p: 3000000, adj: -7, g: 0 },
      { p: 2100000, adj: 3, g: 235 },
    ]);
    expect(s.n).toBe(5);
    expect(s.med).toBeCloseTo(2790000, 6);
    expect(s.rate).toBeCloseTo(2163000 / 235, 6);
  });
});
