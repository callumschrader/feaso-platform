import { describe, expect, it } from "vitest";
import { revenue } from "./revenue.ts";
import { earlwood } from "./test-inputs.ts";

describe("revenue", () => {
  it("reproduces the Earlwood sell-both figures", () => {
    const r = revenue(earlwood(), 2650000, 2100000);
    expect(r.grv).toBe(5300000);
    expect(r.soldGRV).toBe(5300000);
    expect(r.salesCost).toBe(138000);
    expect(r.gst).toBeCloseTo(3200000 / 11, 6);
    expect(r.retained).toBe(0);
    expect(r.netRevenue).toBeCloseTo(5300000 - 138000 - 3200000 / 11, 6);
  });

  it("keeps one dwelling at market value and apportions land to the one sold", () => {
    const r = revenue(earlwood({ sold: 1 }), 2650000, 2100000);
    expect(r.soldGRV).toBe(2650000);
    expect(r.salesCost).toBe(2650000 * 0.02 + 25000 + 3500);
    expect(r.gst).toBeCloseTo((2650000 - 1050000) / 11, 6);
    expect(r.retained).toBe(2650000);
    expect(r.netRevenue).toBeCloseTo(r.saleNet + 2650000, 6);
  });

  it("never charges negative GST", () => {
    expect(revenue(earlwood(), 900000, 2100000).gst).toBe(0);
  });

  it("apportions land by dwelling count for townhouse-sized schemes", () => {
    const r = revenue(earlwood({ dwellings: 5, sold: 3 }), 1000000, 2000000);
    expect(r.grv).toBe(5000000);
    expect(r.gst).toBeCloseTo((3000000 - 1200000) / 11, 6);
    expect(r.retained).toBe(2000000);
  });
});
