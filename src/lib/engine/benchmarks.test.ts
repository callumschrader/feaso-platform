/**
 * Reproduces docs/benchmarks.json (the current tool's results for two sites)
 * to within the file's own tolerances: $1 for money, 0.0001 for ratios.
 */
import { describe, expect, it } from "vitest";
import benchmarks from "../../../docs/benchmarks.json";
import { analyse, type Analysis } from "./core/analyse.ts";
import { duplexToCore, duplexWithDefaults } from "./duplex/index.ts";

const RATIO_KEYS = new Set(["marginOnCost", "marginOnRevenue", "projectIRR", "equityIRR"]);
const { money: MONEY_TOL, ratio: RATIO_TOL } = benchmarks.tolerance;

type Expected = (typeof benchmarks.sites)[number]["expected"];
type ScalarKey = Exclude<keyof Expected, "sensitivityMarginOnCost">;

describe.each(benchmarks.sites)("benchmark: $name", (site) => {
  // Benchmark inputs carry no duty table id; withDefaults adds the default (NSW-2026-27).
  const result: Analysis = analyse(duplexToCore(duplexWithDefaults(site.inputs)));
  const expected = site.expected;
  const scalarKeys = (Object.keys(expected) as (keyof Expected)[]).filter((k): k is ScalarKey => k !== "sensitivityMarginOnCost");

  it("uses the average draw method (the default)", () => {
    expect(result.drawMethod).toBe("average");
  });

  it.each(scalarKeys)("%s", (key) => {
    const tol = RATIO_KEYS.has(key) ? RATIO_TOL : MONEY_TOL;
    const got = result[key];
    expect(Number.isFinite(got)).toBe(true);
    expect(Math.abs(got - expected[key]), `${key}: got ${got}, expected ${expected[key]}`).toBeLessThanOrEqual(tol);
  });

  it("sensitivity grid axes", () => {
    expect(result.sensitivityMarginOnCost.rows_buildCostChange).toEqual(expected.sensitivityMarginOnCost.rows_buildCostChange);
    expect(result.sensitivityMarginOnCost.cols_salePriceChange).toEqual(expected.sensitivityMarginOnCost.cols_salePriceChange);
  });

  const cells = expected.sensitivityMarginOnCost.grid.flatMap((row, i) => row.map((v, j) => ({ i, j, v })));
  it.each(cells)("sensitivity grid [$i][$j]", ({ i, j, v }) => {
    const got = result.sensitivityMarginOnCost.grid[i][j];
    expect(Math.abs(got - v), `grid[${i}][${j}]: got ${got}, expected ${v}`).toBeLessThanOrEqual(RATIO_TOL);
  });
});
