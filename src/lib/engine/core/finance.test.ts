import { describe, expect, it } from "vitest";
import { costs } from "./costs.ts";
import { allocateDebt, averageFinance, establishmentFees, funding } from "./finance.ts";
import { earlwood } from "./test-inputs.ts";

describe("allocateDebt (equity first)", () => {
  it("uses equity on land first", () => {
    expect(allocateDebt(100, 300, 50, 400)).toEqual({ land: 200, softAndHolding: 50, hard: 400 });
  });

  it("moves on to soft + holding once land is covered", () => {
    expect(allocateDebt(330, 300, 50, 400)).toEqual({ land: 0, softAndHolding: 20, hard: 400 });
  });

  it("then to hard costs", () => {
    expect(allocateDebt(500, 300, 50, 400)).toEqual({ land: 0, softAndHolding: 0, hard: 250 });
  });

  it("needs no debt when equity covers everything", () => {
    expect(allocateDebt(1000, 300, 50, 400)).toEqual({ land: 0, softAndHolding: 0, hard: 0 });
  });

  it("puts everything on debt with no equity", () => {
    expect(allocateDebt(0, 300, 50, 400)).toEqual({ land: 300, softAndHolding: 50, hard: 400 });
  });
});

describe("funding", () => {
  it("splits pre-finance costs by LVR", () => {
    const f = funding(earlwood({ lvr: 70, rate: 12 }), 1000);
    expect(f.debt).toBe(700);
    expect(f.equity).toBe(300);
    expect(f.r).toBeCloseTo(0.01, 12);
  });
});

describe("averageFinance", () => {
  it("charges each debt slice for its average time outstanding", () => {
    const s = earlwood({ mApprove: 2, mBuild: 6, mSell: 1, rate: 12, estab: 1 });
    const c = { ...costs(s, 0, 0), land: 300, soft: 40, holding: 10, hard: 400, T: 9 };
    const f = { debt: 650, equity: 100, r: 0.01 };
    const res = averageFinance(s, c, f);
    expect(res.allocation).toEqual({ land: 200, softAndHolding: 50, hard: 400 });
    // 200 × 1% × 9 + 50 × 1% × (1 + 6 + 1) + 400 × 1% × (3 + 1)
    expect(res.interest).toBeCloseTo(18 + 4 + 16, 9);
    expect(res.fees).toBeCloseTo(6.5, 9);
  });

  it("reproduces the Earlwood interest and fees", () => {
    const s = earlwood();
    const c = costs(s, 2100000, 96787);
    const f = funding(s, c.pre);
    const res = averageFinance(s, c, f);
    expect(Math.abs(res.interest - 203887)).toBeLessThan(1);
    expect(Math.abs(res.fees - 26822)).toBeLessThan(1);
  });

  it("charges no interest at a 0% rate", () => {
    const s = earlwood({ rate: 0 });
    const c = costs(s, 2100000, 96787);
    expect(averageFinance(s, c, funding(s, c.pre)).interest).toBe(0);
  });
});

describe("establishmentFees", () => {
  it("is a % of debt", () => {
    expect(establishmentFees(earlwood({ estab: 1.5 }), 2000000)).toBe(30000);
  });
});
