import { describe, expect, it } from "vitest";
import {
  compoundingFinanceStaged,
  principalRepayment,
  settlementSchedule,
  stagedEquityCashFlow,
  stagedProceeds,
  stagedProjectCashFlow,
} from "./sales-timing.ts";
import { compoundingFinance } from "./s-curve.ts";

describe("settlementSchedule", () => {
  it("spreads whole dwellings evenly over the selling months, remainder last", () => {
    expect(settlementSchedule(4, 3, 19).slice(17)).toEqual([1, 1, 2]);
    expect(settlementSchedule(5, 3, 10).slice(8)).toEqual([1, 2, 2]);
    expect(settlementSchedule(6, 3, 10).slice(8)).toEqual([2, 2, 2]);
  });

  it("settles nothing before the selling months and adds up to the dwellings sold", () => {
    const s = settlementSchedule(7, 4, 20);
    expect(s).toHaveLength(21);
    expect(s.slice(0, 17).every((v) => v === 0)).toBe(true);
    expect(s.reduce((a, v) => a + v, 0)).toBe(7);
  });

  it("leaves months empty when there are more selling months than dwellings", () => {
    expect(settlementSchedule(2, 4, 10).slice(7)).toEqual([0, 0, 1, 1]);
  });

  it("settles everything at T when there is no selling period", () => {
    expect(settlementSchedule(3, 0, 12)[12]).toBe(3);
    expect(settlementSchedule(3, 0, 12).reduce((a, v) => a + v, 0)).toBe(3);
  });

  it("settles nothing when nothing is sold", () => {
    expect(settlementSchedule(0, 3, 10).every((v) => v === 0)).toBe(true);
  });
});

describe("stagedProceeds", () => {
  it("shares the sale proceeds by dwellings settled", () => {
    expect(stagedProceeds(600, 4, [0, 1, 1, 2])).toEqual([0, 150, 150, 300]);
  });

  it("is zero when nothing is sold", () => {
    expect(stagedProceeds(-40000, 0, [0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe("principalRepayment", () => {
  it("repays principal first and saves simple interest for the months left", () => {
    const r = 0.01;
    const p = principalRepayment(1000, [0, 0, 400, 400, 400], r);
    expect(p.repaid).toEqual([0, 0, 400, 400, 200]);
    expect(p.interestSaved).toBeCloseTo(400 * r * 2 + 400 * r * 1, 12);
  });

  it("saves nothing for proceeds at T", () => {
    expect(principalRepayment(1000, [0, 0, 5000], 0.01).interestSaved).toBe(0);
  });

  it("never repays from a negative receipt or more than the debt", () => {
    const p = principalRepayment(100, [0, -50, 500, 500], 0.01);
    expect(p.repaid).toEqual([0, 0, 100, 0]);
  });
});

describe("compoundingFinanceStaged", () => {
  it("equals the at-end compounding when every receipt is at T", () => {
    const out = [1000, 200, 300, 400, 10];
    expect(compoundingFinanceStaged(out, [0, 0, 0, 0, 9999], 500, 0.01)).toBeCloseTo(compoundingFinance(out, 500, 0.01).interest, 12);
  });

  it("charges less interest when receipts come in earlier", () => {
    const out = [1000, 200, 300, 400, 10, 10];
    const late = compoundingFinanceStaged(out, [0, 0, 0, 0, 0, 3000], 500, 0.01);
    const early = compoundingFinanceStaged(out, [0, 0, 0, 0, 1500, 1500], 500, 0.01);
    expect(early).toBeLessThan(late);
  });

  it("stops charging interest once the balance is repaid", () => {
    // 500 debt from month 0, all repaid in month 1 after one month's interest.
    expect(compoundingFinanceStaged([1000, 0, 0], [0, 10000, 0], 500, 0.01)).toBeCloseTo(5, 12);
  });
});

describe("staged cash flows", () => {
  it("project: costs out, proceeds as they settle, kept value at T", () => {
    expect(stagedProjectCashFlow([100, 10, 10], [0, 50, 60], 30)).toEqual([-100, 40, 80]);
  });

  it("equity: pays costs first, then gets the surplus once the lender is repaid", () => {
    // equity 100 pays month 0; lender owed 200; proceeds 150 then 150; nothing kept.
    expect(stagedEquityCashFlow([100, 50, 50, 0], [0, 0, 150, 150], 100, 0, 200)).toEqual([-100, 0, 0, 100]);
  });

  it("equity: pays what is still owed at T and gets the kept value", () => {
    expect(stagedEquityCashFlow([100, 0], [0, 50], 100, 300, 200)).toEqual([-100, 50 - 50 + 300 - 150]);
  });

  it("matches the at-end equity flow when everything settles at T", () => {
    // at-end: ecf[T] = netRevenue − repayment − equity still needed in month T
    const e = stagedEquityCashFlow([100, 20, 20], [0, 0, 500], 110, 40, 300);
    expect(e).toEqual([-100, -10, 500 - 300 + 40]);
  });
});
