import { describe, expect, it } from "vitest";
import benchmarks from "../../../docs/benchmarks.json";
import { ENGINE_VERSION } from "../engine/index";
import {
  canonicalJson,
  evaluateSite,
  friendlyIssue,
  hash53,
  isCurrent,
  jsonSafe,
  readStoredResults,
  RESULTS_SCHEMA,
  verdictFor,
} from "./results";
import { benchmarkBundle, CONTROLS } from "./test-bundle";

const allClear = Object.fromEntries(
  ["Heritage item or conservation area"].map((i) => [i, { s: "Clear / complies", n: "" }]),
);
const NOW = new Date("2026-12-06T01:02:03Z");

describe("evaluateSite", () => {
  it.each([0, 1] as const)("reproduces the benchmark figures through database rows (site %i)", (i) => {
    const r = evaluateSite(benchmarkBundle(i), NOW);
    const e = benchmarks.sites[i].expected;
    expect(r.status).toBe("ok");
    expect(Math.abs(r.summary!.profit! - e.profit)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.summary!.marginOnCost! - e.marginOnCost)).toBeLessThanOrEqual(1e-4);
    expect(Math.abs(r.summary!.equityIRR! - e.equityIRR)).toBeLessThanOrEqual(1e-4);
    expect(Math.abs(r.summary!.residualLandValue! - e.residualLandValueAtTarget)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.summary!.breakEvenPrice! - e.breakEvenPricePerDwelling)).toBeLessThanOrEqual(1);
    expect(r.analysis!.sensitivityMarginOnCost.grid[0][0]).toBeCloseTo(e.sensitivityMarginOnCost.grid[0][0], 4);
  });

  it.each([0, 1] as const)("STORED results (after the JSON round trip and readStoredResults) match every benchmark value (site %i)", (i) => {
    const site = benchmarks.sites[i];
    const stored = readStoredResults(JSON.parse(JSON.stringify(evaluateSite(benchmarkBundle(i), NOW))));
    expect(stored).not.toBeNull();
    const a = stored!.analysis as unknown as Record<string, unknown>;
    const ratio = new Set(["marginOnCost", "marginOnRevenue", "projectIRR", "equityIRR"]);
    const { sensitivityMarginOnCost: sens, ...scalars } = site.expected;
    for (const [key, want] of Object.entries(scalars)) {
      const got = a[key];
      expect(typeof got, key).toBe("number");
      const tol = ratio.has(key) ? benchmarks.tolerance.ratio : benchmarks.tolerance.money;
      expect(Math.abs((got as number) - want), `${key}: got ${got}, expected ${want}`).toBeLessThanOrEqual(tol);
    }
    const grid = stored!.analysis!.sensitivityMarginOnCost;
    expect(grid.rows_buildCostChange).toEqual(sens.rows_buildCostChange);
    expect(grid.cols_salePriceChange).toEqual(sens.cols_salePriceChange);
    sens.grid.forEach((row, r) =>
      row.forEach((want, c) => expect(Math.abs(grid.grid[r][c]! - want), `grid[${r}][${c}]`).toBeLessThanOrEqual(benchmarks.tolerance.ratio)),
    );
    // The summary the Sites list shows agrees with the analysis.
    expect(stored!.summary!.profit).toBe(a.profit);
    expect(stored!.summary!.marginOnCost).toBe(a.marginOnCost);
  });

  it("records version, time, hash and verdicts", () => {
    const r = evaluateSite(benchmarkBundle(1, { site: { checks: allClear } }), NOW);
    expect(r).toMatchObject({ schema: RESULTS_SCHEMA, engineVersion: ENGINE_VERSION, computedAt: "2026-12-06T01:02:03.000Z", issues: [], unconfirmed: [] });
    expect(r.requestHash).toMatch(/^[0-9a-z]+$/);
    expect(r.summary).toMatchObject({ verdictQuick: "go", verdictFull: "marginal", targetPct: 20 });
    expect(r.standards).toHaveLength(6);
    expect(r.quickChecks).toHaveLength(4);
  });

  it("is JSON-safe (no NaN) and survives a round trip unchanged", () => {
    // No price → the IRR has no answer (NaN), which must be stored as null.
    const r = evaluateSite(benchmarkBundle(1, { inputs: { priceOverride: 0 }, sales: [] }), NOW);
    expect(r.summary!.equityIRR).toBeNull();
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });

  it("caps the verdict at Marginal when a control is unconfirmed (Q3)", () => {
    const b = benchmarkBundle(1, { site: { controls: { ...CONTROLS, minFront: { value: 12, source: "imported", accepted: false } } } });
    const r = evaluateSite(b, NOW);
    expect(r.unconfirmed).toEqual(["minFront"]);
    expect(r.summary!.verdictQuick).toBe("marginal");
    expect(r.quick!.reasons).toContain("Unconfirmed: Frontage ≥ min");
  });

  it("is incomplete, with the money still shown, when site values are missing", () => {
    const r = evaluateSite(benchmarkBundle(1, { site: { site_area_m2: null, controls: { ...CONTROLS, maxHt: { value: null } } } }), NOW);
    expect(r.status).toBe("incomplete");
    expect(r.issues).toEqual(["Site area: missing", "Max height: missing"]);
    expect(r.summary!.profit).not.toBeNull();
    expect(r.summary!.verdictFull).toBeNull();
    expect(r.standards).toBeNull();
  });

  it("is incomplete without figures when the scenario inputs are unusable", () => {
    const r = evaluateSite(benchmarkBundle(1, { inputs: { purchase: "lots", scenario: "Sell all" } }), NOW);
    expect(r.status).toBe("incomplete");
    expect(r.issues).toEqual(['Exit strategy: must be one of "Sell both", "Sell one, keep one"', "Purchase price: must be a number"]);
    expect(r.summary).toBeNull();
    expect(r.analysis).toBeNull();
  });

  it("refuses development types the app doesn't know", () => {
    const b = benchmarkBundle(1);
    b.scenario!.dev_type = "apartments";
    expect(evaluateSite(b, NOW)).toMatchObject({ status: "incomplete", issues: ['Development type "apartments" isn\'t available yet'] });
  });

  it("runs the townhouse module for a townhouse scenario (duplex inputs are refused in plain words)", () => {
    const b = benchmarkBundle(1);
    b.scenario!.dev_type = "townhouses";
    expect(evaluateSite(b, NOW)).toMatchObject({
      status: "incomplete",
      issues: ["Dwellings: must be a whole number from 3 to 12", 'Exit strategy: must be one of "Sell all", "Sell all but N, keep N"'],
    });
  });
});

describe("staleness", () => {
  it("is current for the same request and engine version", () => {
    const b = benchmarkBundle(1);
    const stored = readStoredResults(jsonSafe(evaluateSite(b, NOW)));
    expect(isCurrent(stored, b)).toBe(true);
  });

  it("is stale after any input, sale, control or org-target change", () => {
    const b = benchmarkBundle(1);
    const stored = readStoredResults(jsonSafe(evaluateSite(b, NOW)));
    expect(isCurrent(stored, benchmarkBundle(1, { inputs: { purchase: 2400000 } }))).toBe(false);
    const fewer = benchmarkBundle(1);
    fewer.sales.pop();
    expect(isCurrent(stored, fewer)).toBe(false);
    expect(isCurrent(stored, benchmarkBundle(1, { site: { frontage_m: 14 } }))).toBe(false);
    expect(isCurrent(stored, benchmarkBundle(1, { orgDefaults: { targetMarginPct: 18 } }))).toBe(false);
  });

  it("isn't affected by fields the engine doesn't use", () => {
    const b = benchmarkBundle(1);
    const stored = readStoredResults(jsonSafe(evaluateSite(b, NOW)));
    expect(isCurrent(stored, benchmarkBundle(1, { site: { name: "Renamed", updated_at: "2027-01-01T00:00:00Z" } }))).toBe(true);
  });

  it("is stale when nothing is stored or the engine version differs", () => {
    const b = benchmarkBundle(1);
    expect(isCurrent(null, b)).toBe(false);
    const stored = readStoredResults(jsonSafe(evaluateSite(b, NOW)))!;
    expect(isCurrent({ ...stored, engineVersion: "0.9.0" }, b)).toBe(false);
  });
});

describe("readStoredResults", () => {
  it("rejects missing or foreign shapes", () => {
    expect(readStoredResults(null)).toBeNull();
    expect(readStoredResults({})).toBeNull();
    expect(readStoredResults({ schema: 2, status: "ok", requestHash: "x", engineVersion: "1" })).toBeNull();
    expect(readStoredResults({ schema: 1, status: "weird", requestHash: "x", engineVersion: "1" })).toBeNull();
  });
});

describe("helpers", () => {
  it("canonicalJson sorts keys and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: undefined, c: 3 }] })).toBe('{"a":[2,{"c":3}],"b":1}');
    expect(hash53(canonicalJson({ a: 1, b: 2 }))).toBe(hash53(canonicalJson({ b: 2, a: 1 })));
    expect(hash53("a")).not.toBe(hash53("b"));
  });

  it("friendlyIssue names the field", () => {
    expect(friendlyIssue("site.minSub: missing")).toBe("Min subdivision lot: missing");
    expect(friendlyIssue("lvr: can't exceed 100%")).toBe("lvr: can't exceed 100%");
    expect(friendlyIssue("no colon")).toBe("no colon");
  });

  it("verdictFor picks the verdict of the current view", () => {
    const s = { verdictQuick: "go" as const, verdictFull: "marginal" as const };
    expect(verdictFor(s, "quick")).toBe("go");
    expect(verdictFor(s, "full")).toBe("marginal");
    expect(verdictFor(null, "full")).toBeNull();
  });
});
