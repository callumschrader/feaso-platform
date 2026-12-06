/**
 * Reproduces docs/benchmarks-townhouses.json: the townhouse worked example
 * (docs/worked-examples/townhouses-4), calculated independently of the engine
 * and signed off by the owner on 6 Dec 2026. Same tolerances as the duplex
 * benchmarks: $1 for money, 0.0001 for ratios.
 */
import { describe, expect, it } from "vitest";
import benchmarks from "../../../docs/benchmarks-townhouses.json";
import { analyse, type Analysis } from "./core/analyse.ts";
import { townhouseToCore, townhouseWithDefaults } from "./townhouses/index.ts";
import { applyTownhouseProduct, type TownhouseProduct } from "./townhouses/product.ts";
import { townhouseStandards } from "./townhouses/standards.ts";

const RATIO_KEYS = new Set(["marginOnCost", "marginOnRevenue", "projectIRR", "equityIRR"]);
const { money: MONEY_TOL, ratio: RATIO_TOL } = benchmarks.tolerance;

describe.each(benchmarks.sites)("townhouse benchmark: $name", (bench) => {
  // Benchmark inputs carry no duty table id; withDefaults adds the default (NSW-2026-27) and nothing else.
  const withDefaults = townhouseWithDefaults(bench.inputs) as Record<string, unknown>;
  const result: Analysis = analyse(townhouseToCore(withDefaults));
  const expected = bench.expected as Record<string, number>;
  const scalar = (a: Analysis, key: string): number => (key === "interestSaved" ? (a.staged?.interestSaved ?? Number.NaN) : (a as unknown as Record<string, number>)[key]);

  it("only the duty table comes from the defaults", () => {
    expect(Object.keys(withDefaults).filter((k) => !(k in bench.inputs))).toEqual(["dutyTable"]);
  });

  it("uses the average draw method (the default)", () => {
    expect(result.drawMethod).toBe("average");
  });

  it.each(Object.keys(expected))("%s", (key) => {
    const got = scalar(result, key);
    const tol = RATIO_KEYS.has(key) ? RATIO_TOL : MONEY_TOL;
    expect(Number.isFinite(got), key).toBe(true);
    expect(Math.abs(got - expected[key]), `${key}: got ${got}, expected ${expected[key]}`).toBeLessThanOrEqual(tol);
  });

  it("settles as the worked example does", () => {
    if ("expectedSettlements" in bench && bench.expectedSettlements) {
      const { months, dwellings } = bench.expectedSettlements;
      expect(months.map((m) => result.staged!.settlements[m])).toEqual(dwellings);
      expect(result.staged!.settlements.reduce((a, b) => a + b, 0)).toBe(4);
    } else {
      expect(result.staged).toBeUndefined();
    }
  });

  it("the product rules and the townhouse defaults give exactly the benchmark's inputs", () => {
    const lines = applyTownhouseProduct(bench.product as TownhouseProduct, bench.site);
    const { scenario, salesTiming, purchase, priceOverride, comps } = bench.inputs;
    const built = townhouseWithDefaults({ scenario, salesTiming, purchase, priceOverride, comps, ...lines }) as Record<string, unknown>;
    for (const [k, v] of Object.entries(bench.inputs)) expect(built[k], k).toEqual(v);
  });

  it("passes the standards with FSR exactly on the limit (no subdivision test for strata)", () => {
    const tests = townhouseStandards(
      { ...bench.site, permit: "Permitted", minLot: 700, sitePerDwelling: 200, minFront: 15, maxHt: 9.5, proposedHeight: 8.5, title: "Strata" },
      bench.inputs.dwellings,
      bench.inputs.gfaEach,
    );
    expect(tests.map((t) => t.id)).not.toContain("subdivision");
    expect(tests.every((t) => t.status === "pass")).toBe(true);
  });
});
