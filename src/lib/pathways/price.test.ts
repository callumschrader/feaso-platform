import { describe, expect, it } from "vitest";
import { assumedText, baseText, salesBase, scaledPrice, similarMedian, similarSize } from "./price";

const comps = [
  { p: 2_000_000, adj: 0, g: 180 },
  { p: 2_400_000, adj: 0, g: 200 },
  { p: 2_600_000, adj: -10, g: 220 },
];

describe("scaledPrice", () => {
  it("scales by floor area to the power of the elasticity", () => {
    expect(scaledPrice({ price: 2_650_000, gfa: 154 }, 228, 0.75)).toBeCloseTo(2_650_000 * Math.pow(228 / 154, 0.75), 6);
    expect(scaledPrice({ price: 1_000_000, gfa: 150 }, 150, 0.75)).toBe(1_000_000);
    expect(scaledPrice({ price: 1_000_000, gfa: 100 }, 200, 1)).toBe(2_000_000);
  });
});

describe("salesBase", () => {
  it("the median adjusted price at the median floor area, of the sales that have one", () => {
    expect(salesBase([...comps, { p: 9_000_000 }])).toEqual({ from: "sales", price: 2_340_000, gfa: 200, sales: 3, confirmed: true });
    expect(salesBase(comps.slice(0, 2))).toMatchObject({ price: 2_200_000, gfa: 190, sales: 2, confirmed: false });
  });
  it("no floor area on any: nothing to scale from", () => {
    expect(salesBase([{ p: 2_000_000 }, { p: 0, g: 100 }])).toBeNull();
  });
});

describe("similarMedian", () => {
  it("needs 3 sales within 25% of the floor area, and leaves out the others", () => {
    const m = similarMedian([...comps, { p: 9_000_000, g: 400 }], 210, 0.75)!;
    expect(m).toMatchObject({ median: 2_340_000, medianGfa: 200, count: 3 });
    expect(m.price).toBe(Math.round(2_340_000 * Math.pow(210 / 200, 0.75)));
    expect(similarMedian(comps, 250, 0.75)).toBeNull(); // 180 is outside 187.5
    expect(similarMedian(comps, null, 0.75)).toBeNull();
  });
  it("the band includes exactly 25%", () => {
    expect([similarSize(150, 200), similarSize(250, 200), similarSize(149, 200)]).toEqual([true, true, false]);
  });
});

describe("baseText", () => {
  it("one or two sales are only counted, never priced: Viewers can read it", () => {
    expect(baseText(salesBase(comps)!)).toBe("$2,340,000 at 200 m²");
    expect(baseText(salesBase(comps.slice(0, 1))!)).toBe("1 sale with a floor area");
    expect(assumedText({ from: "typed", price: 2_650_000, gfa: 154, sales: 0, confirmed: false })).toBe("Assumed, from $2,650,000 at 154 m²");
  });
});
