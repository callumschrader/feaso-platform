import { describe, expect, it } from "vitest";
import { costs, LSL_THRESHOLD } from "./costs.ts";
import { earlwood } from "./test-inputs.ts";

describe("costs", () => {
  const c = costs(earlwood(), 2100000, 96787);

  it("reproduces the Earlwood cost lines", () => {
    expect(c.gfa).toBe(308);
    expect(c.land).toBe(2206287);
    expect(c.soft).toBe(211000);
    expect(c.buildNet).toBeCloseTo(1272480, 6);
    expect(c.hbcf).toBeCloseTo(15269.76, 6);
    expect(c.lsl).toBeCloseTo(3181.2, 6);
    expect(c.cont).toBeCloseTo(95436, 6);
    expect(c.hard).toBeCloseTo(1272480 + 15269.76 + 3181.2 + 95436, 6);
    expect(c.T).toBe(15);
    expect(c.holding).toBe(28125);
    expect(c.pre).toBeCloseTo(c.land + c.soft + c.hard + c.holding, 6);
  });

  it("scales GFA by the number of dwellings", () => {
    expect(costs(earlwood({ dwellings: 5 }), 0, 0).gfa).toBe(770);
  });

  it("applies the build-cost factor to trade cost, external and extras, not demolition", () => {
    const s = earlwood({ extras: 75000 });
    const up = costs(s, 0, 0, 1.1);
    expect(up.buildNet).toBeCloseTo((308 * 3500 + 80000 + 75000) * 1.1 * 1.06 + 45000, 6);
  });

  describe("long service levy threshold", () => {
    // buildNet = gfa × rate × 1.06 with no other build lines.
    const at = (buildNet: number) =>
      costs(earlwood({ gfaEach: 0.5, buildRate: buildNet / 1.06, external: 0, extras: 0, demo: 0, dwellings: 2 }), 0, 0);

    it("is charged at exactly the threshold", () => {
      const c = at(LSL_THRESHOLD);
      expect(c.buildNet).toBeCloseTo(LSL_THRESHOLD, 6);
      // Construct an exact threshold to avoid floating error.
      const exact = costs(earlwood({ gfaEach: 0, external: 0, extras: 0, demo: LSL_THRESHOLD }), 0, 0);
      expect(exact.buildNet).toBe(LSL_THRESHOLD);
      expect(exact.lsl).toBe(LSL_THRESHOLD * 0.0025);
    });

    it("is not charged below the threshold", () => {
      const c = costs(earlwood({ gfaEach: 0, external: 0, extras: 0, demo: LSL_THRESHOLD - 0.01 }), 0, 0);
      expect(c.lsl).toBe(0);
      expect(c.hard).toBeCloseTo(c.buildNet * (1 + 0.012 + 0.075), 6);
    });
  });
});
