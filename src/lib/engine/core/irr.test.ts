import { describe, expect, it } from "vitest";
import { irr, monthlyIrr, npv } from "./irr.ts";

describe("npv", () => {
  it("discounts month i by (1 + r)^i", () => {
    expect(npv([-100, 110], 0.1)).toBeCloseTo(0, 12);
    expect(npv([-100, 0, 121], 0.1)).toBeCloseTo(0, 12);
  });
});

describe("irr", () => {
  it("finds the monthly rate and annualises it", () => {
    expect(monthlyIrr([-100, 101])).toBeCloseTo(0.01, 10);
    expect(irr([-100, 101])).toBeCloseTo(1.01 ** 12 - 1, 10);
  });

  it("handles a multi-month project", () => {
    // At 2% a month: 1000 × 1.02³ + 500 × 1.02² back at month 3.
    const cf = [-1000, -500, 0, 1000 * 1.02 ** 3 + 500 * 1.02 ** 2];
    expect(monthlyIrr(cf)).toBeCloseTo(0.02, 10);
  });

  it("returns a negative rate for a loss", () => {
    expect(irr([-100, 90])).toBeLessThan(0);
  });

  it("returns NaN when there is no sign change", () => {
    expect(irr([-100, -50])).toBeNaN();
    expect(irr([100, 50])).toBeNaN();
  });

  it("returns NaN when the rate is beyond 100% a month", () => {
    expect(irr([-1, 10])).toBeNaN();
  });
});
