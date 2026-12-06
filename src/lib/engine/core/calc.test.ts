import { describe, expect, it } from "vitest";
import { calc } from "./calc.ts";
import { npv } from "./irr.ts";
import { earlwood } from "./test-inputs.ts";

describe("calc", () => {
  it("defaults to the average draw method", () => {
    expect(calc(earlwood()).drawMethod).toBe("average");
    expect(calc(earlwood()).debtAllocation).not.toBeNull();
  });

  it("uses the median of the comps when there is no price override", () => {
    const c = calc(earlwood({ priceOverride: 0 }));
    expect(c.pricePerDwelling).toBeCloseTo(2790000, 6);
  });

  it("applies the price factor after choosing the price", () => {
    expect(calc(earlwood(), { pf: 0.9 }).pricePerDwelling).toBeCloseTo(2650000 * 0.9, 6);
    expect(calc(earlwood(), { price: 2000000, pf: 1.05 }).pricePerDwelling).toBeCloseTo(2100000, 6);
  });

  it("uses the duty override, except when trialling another purchase price", () => {
    const s = earlwood({ dutyOverride: 50000 });
    expect(calc(s).transferDuty).toBe(50000);
    expect(calc(s, { purchase: 2100000 }).transferDuty).toBeCloseTo(96787, 6);
  });

  it("ties the totals together", () => {
    const c = calc(earlwood());
    expect(c.debt + c.equity).toBeCloseTo(c.preFinanceCost, 6);
    expect(c.totalDevelopmentCost).toBeCloseTo(c.preFinanceCost + c.interest + c.fees, 6);
    expect(c.profit).toBeCloseTo(c.netRevenue - c.totalDevelopmentCost, 6);
    expect(c.marginOnCost).toBeCloseTo(c.profit / c.totalDevelopmentCost, 12);
    expect(c.returnOnEquity).toBeCloseTo(c.profit / c.equity, 12);
    expect(c.shortfall).toBe(0);
  });

  it("reports the shortfall for the keep-one exit", () => {
    const c = calc(earlwood({ sold: 1 }));
    expect(c.retainedValue).toBe(2650000);
    expect(c.shortfall).toBeCloseTo(c.totalDevelopmentCost - c.saleNet, 6);
  });

  it("produces cash flows whose IRRs have zero NPV", () => {
    const c = calc(earlwood());
    expect(c.projectCashFlow).toHaveLength(16);
    expect(c.projectCashFlow.reduce((a, v) => a + v, 0)).toBeCloseTo(c.netRevenue - c.preFinanceCost, 3);
    const m = Math.pow(1 + c.projectIRR, 1 / 12) - 1;
    expect(npv(c.projectCashFlow, m)).toBeCloseTo(0, 2);
  });

  it("works for more than two dwellings (the townhouse slot)", () => {
    const c = calc(earlwood({ dwellings: 5, sold: 4, gfaEach: 140, priceOverride: 1500000 }));
    expect(c.gfa).toBe(700);
    expect(c.grossRevenue).toBe(7500000);
    expect(c.soldRevenue).toBe(6000000);
    expect(c.gstMarginScheme).toBeCloseTo((6000000 - (2100000 * 4) / 5) / 11, 6);
    expect(c.retainedValue).toBe(1500000);
  });
});

describe("calc with the S-curve option", () => {
  const avg = calc(earlwood());
  const sc = calc(earlwood(), {}, { drawMethod: "sCurve" });

  it("changes only finance and the figures that depend on it", () => {
    expect(sc.drawMethod).toBe("sCurve");
    expect(sc.debtAllocation).toBeNull();
    for (const k of ["landCost", "softCosts", "hardCosts", "holding", "preFinanceCost", "debt", "equity", "fees", "netRevenue"] as const) {
      expect(sc[k]).toBe(avg[k]);
    }
    expect(sc.interest).not.toBe(avg.interest);
    expect(sc.totalDevelopmentCost).toBeCloseTo(sc.preFinanceCost + sc.interest + sc.fees, 6);
  });

  it("draws hard costs on the S-curve in the project cash flow", () => {
    const build = sc.projectCashFlow.slice(4, 14).map((v) => -v - (4500 + 12000 + 6000) / 12);
    expect(build.reduce((a, v) => a + v, 0)).toBeCloseTo(sc.hardCosts, 4);
    expect(build[4]).toBeGreaterThan(build[0]);
    expect(build[0]).toBeCloseTo(build[9], 4);
  });

  it("charges no interest at a 0% rate", () => {
    expect(calc(earlwood({ rate: 0 }), {}, { drawMethod: "sCurve" }).interest).toBe(0);
  });

  it("charges the same compounding interest whatever the draw shape when all costs are equity-funded", () => {
    expect(calc(earlwood({ lvr: 0 }), {}, { drawMethod: "sCurve" }).interest).toBe(0);
  });

  it("matches the closed form: each debt draw compounds until T", () => {
    // interest = Σ draw_m × ((1 + r)^(T − m) − 1), with equity used first in time order.
    const c = calc(earlwood(), {}, { drawMethod: "sCurve" });
    const r = 8.5 / 100 / 12;
    const T = c.months;
    const out = c.projectCashFlow.map((v, m) => (m === T ? -(v - c.netRevenue) : -v));
    let left = c.equity;
    let expected = 0;
    out.forEach((cost, m) => {
      const e = Math.min(left, cost);
      left -= e;
      expected += (cost - e) * (Math.pow(1 + r, T - m) - 1);
    });
    expect(c.interest).toBeCloseTo(expected, 4);
  });
});
