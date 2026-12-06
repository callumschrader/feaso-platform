import { describe, expect, it } from "vitest";
import { analyse } from "./analyse.ts";
import { calc } from "./calc.ts";
import { earlwood } from "./test-inputs.ts";
import { EngineInputError } from "./validate.ts";

describe("analyse", () => {
  it("adds the derived measures to the model result", () => {
    const a = analyse(earlwood());
    expect(a.profit).toBe(calc(earlwood()).profit);
    expect(Math.abs(a.residualLandValueAtTarget - 2096952)).toBeLessThan(1);
    expect(a.landHeadroom).toBeCloseTo(a.residualLandValueAtTarget - 2100000, 6);
    expect(Math.abs(a.breakEvenPricePerDwelling - 2195264)).toBeLessThan(1);
    expect(a.sensitivityMarginOnCost.grid[2][2]).toBe(a.marginOnCost);
  });

  it("validates first", () => {
    expect(() => analyse(earlwood({ mBuild: 0 }))).toThrow(EngineInputError);
  });

  it("passes the draw method through to every measure", () => {
    const a = analyse(earlwood(), { drawMethod: "sCurve" });
    expect(a.drawMethod).toBe("sCurve");
    expect(a.sensitivityMarginOnCost.grid[2][2]).toBe(a.marginOnCost);
  });
});
