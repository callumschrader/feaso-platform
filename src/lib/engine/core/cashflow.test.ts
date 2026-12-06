import { describe, expect, it } from "vitest";
import { equityCashFlow, evenHardDraw, monthlyOutflows, projectCashFlow } from "./cashflow.ts";
import { costs } from "./costs.ts";
import { earlwood } from "./test-inputs.ts";

const small = (o = {}) => {
  const s = earlwood({ mApprove: 2, mBuild: 3, mSell: 1, ...o });
  const c = { ...costs(s, 0, 0), land: 1000, soft: 200, hard: 900, holdingPerYear: 120, T: s.mApprove + s.mBuild + s.mSell };
  return { s, c };
};

describe("monthlyOutflows", () => {
  it("times land, soft, hard and holding", () => {
    const { s, c } = small();
    expect(monthlyOutflows(s, c, evenHardDraw(c.hard, s.mBuild))).toEqual([1000, 110, 110, 310, 310, 310, 10]);
  });

  it("puts soft costs at month 0 when there is no approval period", () => {
    const { s, c } = small({ mApprove: 0 });
    expect(monthlyOutflows(s, c, evenHardDraw(c.hard, s.mBuild))).toEqual([1200, 310, 310, 310, 10]);
  });

  it("uses the draw function for build months", () => {
    const { s, c } = small();
    const out = monthlyOutflows(s, c, (k) => k * 100);
    expect(out.slice(3, 6)).toEqual([110, 210, 310]);
  });
});

describe("projectCashFlow", () => {
  it("negates costs and adds net revenue at T", () => {
    expect(projectCashFlow([1000, 100, 50], 2000)).toEqual([-1000, -100, 1950]);
  });
});

describe("equityCashFlow", () => {
  it("funds costs with equity until it runs out, then repays debt at T", () => {
    const cf = [-1000, -500, -500, 2600];
    // Equity 1200: month 0 takes 1000, month 1 takes 200, then debt.
    const e = equityCashFlow(cf, 1200, 2700, 900);
    expect(e[0]).toBe(-1000);
    expect(e[1]).toBe(-200);
    expect(e[2]).toBe(-0);
    expect(e[3]).toBeCloseTo(2700 - 900, 9);
  });

  it("uses leftover equity for month T's costs", () => {
    const cf = [-100, -50, 1000 - 30];
    const e = equityCashFlow(cf, 1000, 1000, 0);
    expect(e[0]).toBe(-100);
    expect(e[1]).toBe(-50);
    expect(e[2]).toBeCloseTo(1000 - 30, 9);
  });
});
