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

describe("calc with staged sales (townhouses)", () => {
  const th = earlwood({ dwellings: 4, sold: 4, gfaEach: 150, priceOverride: 1750000, purchase: 1500000, mApprove: 4, mBuild: 12, mSell: 3 });
  const end = calc(th);
  const staged = calc({ ...th, salesTiming: "staged" });

  it("leaves at-end results exactly as they were (no staged key)", () => {
    expect(calc({ ...th, salesTiming: "end" })).toEqual(end);
    expect("staged" in end).toBe(false);
    expect("staged" in calc(earlwood())).toBe(false);
  });

  it("changes only interest and what depends on it", () => {
    for (const k of ["landCost", "softCosts", "hardCosts", "holding", "preFinanceCost", "debt", "equity", "fees", "netRevenue", "grossRevenue"] as const) {
      expect(staged[k]).toBe(end[k]);
    }
    expect(staged.interest).toBeCloseTo(end.interest - staged.staged!.interestSaved!, 6);
    expect(staged.totalDevelopmentCost).toBeCloseTo(staged.preFinanceCost + staged.interest + staged.fees, 6);
    expect(staged.profit).toBeGreaterThan(end.profit);
  });

  it("settles 1, 1, 2 dwellings over a 3-month selling period and saves interest on the early ones", () => {
    const s = staged.staged!;
    expect(s.settlements.slice(17)).toEqual([1, 1, 2]);
    expect(s.proceeds.reduce((a, v) => a + v, 0)).toBeCloseTo(staged.saleNet, 6);
    const r = 0.085 / 12;
    const first = Math.min(staged.debt, s.proceeds[17]);
    const second = Math.min(staged.debt - first, s.proceeds[18]);
    expect(second).toBeLessThan(s.proceeds[18]); // this debt is cleared by the second settlement
    expect(s.interestSaved).toBeCloseTo(first * r * 2 + second * r * 1, 6);
  });

  it("brings proceeds into the project cash flow as they settle", () => {
    expect(staged.projectCashFlow.reduce((a, v) => a + v, 0)).toBeCloseTo(end.projectCashFlow.reduce((a, v) => a + v, 0), 4);
    expect(staged.projectCashFlow[17]).toBeGreaterThan(0);
    expect(staged.projectIRR).toBeGreaterThan(end.projectIRR);
    const m = Math.pow(1 + staged.equityIRR, 1 / 12) - 1;
    expect(npv(staged.equityCashFlow, m)).toBeCloseTo(0, 2);
  });

  it("equals at-end when there is no selling period", () => {
    const a = calc({ ...th, mSell: 0 });
    const b = calc({ ...th, mSell: 0, salesTiming: "staged" });
    for (const k of ["interest", "profit", "projectIRR", "equityIRR"] as const) expect(b[k]).toBeCloseTo(a[k], 9);
    expect(b.staged!.interestSaved).toBe(0);
  });

  it("works with kept dwellings: they count at T", () => {
    const k = calc({ ...th, sold: 3, salesTiming: "staged" });
    expect(k.staged!.settlements.reduce((a, v) => a + v, 0)).toBe(3);
    expect(k.retainedValue).toBe(1750000);
    expect(k.projectCashFlow[19]).toBeCloseTo(k.staged!.proceeds[19] + k.retainedValue - (4500 + 12000 + 6000) / 12, 4);
  });

  it("works with the S-curve: less interest than S-curve at end", () => {
    const sc = calc(th, {}, { drawMethod: "sCurve" });
    const scs = calc({ ...th, salesTiming: "staged" }, {}, { drawMethod: "sCurve" });
    expect(scs.interest).toBeLessThan(sc.interest);
    expect(scs.staged!.interestSaved).toBeNull();
    expect(scs.fees).toBe(sc.fees);
  });
});
