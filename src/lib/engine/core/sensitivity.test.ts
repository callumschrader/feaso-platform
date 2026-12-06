import { describe, expect, it } from "vitest";
import { calc } from "./calc.ts";
import { sensitivity, SENSITIVITY_STEPS } from "./sensitivity.ts";
import { earlwood } from "./test-inputs.ts";

describe("sensitivity", () => {
  const g = sensitivity(earlwood());

  it("is 5×5 with ±10% steps", () => {
    expect(SENSITIVITY_STEPS).toEqual([-0.1, -0.05, 0, 0.05, 0.1]);
    expect(g.grid).toHaveLength(5);
    expect(g.grid.every((r) => r.length === 5)).toBe(true);
  });

  it("has the base margin in the centre", () => {
    expect(g.grid[2][2]).toBe(calc(earlwood()).marginOnCost);
  });

  it("rises with sale price across each row and falls with build cost down each column", () => {
    for (let i = 0; i < 5; i++) {
      for (let j = 1; j < 5; j++) expect(g.grid[i][j]).toBeGreaterThan(g.grid[i][j - 1]);
    }
    for (let j = 0; j < 5; j++) {
      for (let i = 1; i < 5; i++) expect(g.grid[i][j]).toBeLessThan(g.grid[i - 1][j]);
    }
  });

  it("puts build-cost changes on rows and price changes on columns", () => {
    expect(g.grid[0][4]).toBe(calc(earlwood(), { cf: 0.9, pf: 1.1 }).marginOnCost);
  });
});
