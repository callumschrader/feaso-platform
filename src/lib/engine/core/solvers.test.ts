import { describe, expect, it } from "vitest";
import { calc } from "./calc.ts";
import { bisect, breakEvenPrice, residualLandValue } from "./solvers.ts";
import { earlwood } from "./test-inputs.ts";

describe("bisect", () => {
  it("finds the root of a decreasing function", () => {
    expect(bisect((x) => 10 - x, 0, 100)).toBeCloseTo(10, 9);
    expect(bisect((x) => 2 - x * x, 0, 2)).toBeCloseTo(Math.SQRT2, 9);
  });

  it("returns the bound when the root is outside the range", () => {
    expect(bisect((x) => 500 - x, 0, 100)).toBeCloseTo(100, 9);
    expect(bisect((x) => -1 - x, 0, 100)).toBeCloseTo(0, 9);
  });
});

describe("residualLandValue", () => {
  it("converges: profit at the RLV is exactly the target margin", () => {
    const s = earlwood();
    const rlv = residualLandValue(s, calc(s));
    const x = calc(s, { purchase: rlv });
    expect(x.profit - 0.2 * x.totalDevelopmentCost).toBeCloseTo(0, 3);
  });

  it("falls as the target margin rises", () => {
    const lo = earlwood({ target: 15 });
    const hi = earlwood({ target: 25 });
    expect(residualLandValue(hi, calc(hi))).toBeLessThan(residualLandValue(lo, calc(lo)));
  });

  it("ignores the duty override", () => {
    const a = earlwood();
    const b = earlwood({ dutyOverride: 1 });
    expect(residualLandValue(b, calc(b))).toBe(residualLandValue(a, calc(a)));
  });

  it("converges with the S-curve option too", () => {
    const s = earlwood();
    const o = { drawMethod: "sCurve" as const };
    const rlv = residualLandValue(s, calc(s, {}, o), o);
    const x = calc(s, { purchase: rlv }, o);
    expect(x.profit - 0.2 * x.totalDevelopmentCost).toBeCloseTo(0, 3);
  });
});

describe("breakEvenPrice", () => {
  it("converges: profit is zero at the break-even price", () => {
    const s = earlwood();
    const be = breakEvenPrice(s, calc(s));
    expect(calc(s, { price: be }).profit).toBeCloseTo(0, 3);
  });

  it("converges for the keep-one exit", () => {
    const s = earlwood({ sold: 1 });
    const be = breakEvenPrice(s, calc(s));
    expect(calc(s, { price: be }).profit).toBeCloseTo(0, 3);
  });

  it("searches up to $5m when there is no price", () => {
    const s = earlwood({ priceOverride: 0, comps: [] });
    const base = calc(s);
    expect(base.pricePerDwelling).toBe(0);
    const be = breakEvenPrice(s, base);
    expect(be).toBeGreaterThan(0);
    expect(calc(s, { price: be }).profit).toBeCloseTo(0, 3);
  });
});
