import { describe, expect, it } from "vitest";
import { compoundingFinance, sCurveCumulative, sCurveDraws } from "./s-curve.ts";

describe("sCurveCumulative", () => {
  it("runs from 0 to 1 and is half-way at mid-build", () => {
    expect(sCurveCumulative(0)).toBe(0);
    expect(sCurveCumulative(1)).toBe(1);
    expect(sCurveCumulative(0.5)).toBeCloseTo(0.5, 12);
  });
});

describe("sCurveDraws", () => {
  it.each([1, 2, 3, 10, 18])("adds up to the total exactly over %i months", (n) => {
    const d = sCurveDraws(1234567.89, n);
    expect(d).toHaveLength(n);
    expect(d.reduce((a, x) => a + x, 0)).toBeCloseTo(1234567.89, 6);
    expect(d.every((x) => x > 0)).toBe(true);
  });

  it("puts everything in one month for a one-month build", () => {
    expect(sCurveDraws(500, 1)).toEqual([500]);
  });

  it("is symmetric and heaviest in the middle", () => {
    const d = sCurveDraws(1000, 10);
    for (let k = 0; k < 5; k++) expect(d[k]).toBeCloseTo(d[9 - k], 9);
    expect(d[4]).toBeGreaterThan(d[1]);
    expect(d[1]).toBeGreaterThan(d[0]);
  });

  it("returns nothing for zero months", () => {
    expect(sCurveDraws(1000, 0)).toEqual([]);
  });
});

describe("compoundingFinance", () => {
  it("uses equity first, in time order", () => {
    const res = compoundingFinance([100, 50, 50], 120, 0);
    expect(res.debtDraws).toEqual([0, 30, 50]);
    expect(res.interest).toBe(0);
    expect(res.balanceAtT).toBe(80);
  });

  it("compounds interest on the opening balance each month", () => {
    // 1,000 drawn at month 0, held 3 months at 1% a month.
    const res = compoundingFinance([1000, 0, 0, 0], 0, 0.01);
    expect(res.balanceAtT).toBeCloseTo(1000 * 1.01 ** 3, 9);
    expect(res.interest).toBeCloseTo(1000 * (1.01 ** 3 - 1), 9);
  });

  it("charges no interest on a draw made in the final month", () => {
    const res = compoundingFinance([0, 0, 500], 0, 0.01);
    expect(res.interest).toBe(0);
  });

  it("charges interest on interest", () => {
    const simple = 1000 * 0.01 * 12;
    const res = compoundingFinance([1000, ...Array(12).fill(0)], 0, 0.01);
    expect(res.interest).toBeGreaterThan(simple);
  });
});
