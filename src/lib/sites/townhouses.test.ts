/**
 * Townhouse sites through the app's pure layers (Phase 4c-2): database rows →
 * engine request → stored results, and editing. Uses the worked example
 * (docs/worked-examples/townhouses-4.md) as rows.
 */
import { describe, expect, it } from "vitest";
import { applyEdit, parseEdit, parseNewSite, tabInputs } from "./edit";
import { buildEngineRequest, readVariations, targetMarginPct, unconfirmedKeys } from "./engine-request";
import { evaluateSite, readStoredResults } from "./results";
import { benchmarkBundle, ORG_DEFAULTS, TOWNHOUSE_CONTROLS, townhouseBundle } from "./test-bundle";

const NOW = new Date("2026-12-06T01:02:03Z");
const errorsOf = (r: ReturnType<typeof parseEdit>) => (r.ok ? [] : r.errors);

describe("buildEngineRequest (townhouses)", () => {
  const req = buildEngineRequest(townhouseBundle());

  it("uses the townhouse defaults ahead of the organisation's duplex-sized ones", () => {
    expect(req.inputs).toMatchObject({ mApprove: 4, mBuild: 12, mSell: 3, marketing: 40000, landTax: 18000, salesTiming: "end", target: 20 });
  });

  it("passes the townhouse controls and the product's title; a blank min subdivision lot is left out", () => {
    expect(req.site).toMatchObject({ siteArea: 1000, frontage: 20, minLot: 700, sitePerDwelling: 200, maxFSR: 0.6, maxHt: 9.5, title: "Strata", permit: "Permitted" });
    expect(req.site.minSub).toBeUndefined();
  });

  it("marks site area per dwelling unconfirmed (townhouses only)", () => {
    const controls = { ...TOWNHOUSE_CONTROLS, sitePerDwelling: { ...TOWNHOUSE_CONTROLS.sitePerDwelling, accepted: false } };
    expect(unconfirmedKeys(townhouseBundle({ site: { controls } }))).toEqual(["sitePerDwelling"]);
    // A duplex site ignores the townhouse control entirely.
    expect(unconfirmedKeys(benchmarkBundle(0, { site: { controls } }))).toEqual([]);
  });

  it("reads a variation on site area per dwelling for townhouses only", () => {
    const variations = { sitePerDwelling: { clause: "cl 4.6", note: "n", setBy: null, setAt: null } };
    expect(buildEngineRequest(townhouseBundle({ site: { variations } })).site.variations).toEqual(["sitePerDwelling"]);
    expect(buildEngineRequest(benchmarkBundle(0, { site: { variations } })).site.variations).toBeUndefined();
    expect(Object.keys(readVariations(variations, "townhouses"))).toEqual(["sitePerDwelling"]);
    expect(Object.keys(readVariations(variations))).toEqual([]);
  });

  it("takes the townhouse target, falling back to the general one; duplex keeps the general target", () => {
    const org = { ...ORG_DEFAULTS, targetMarginPct: 18, targetMarginByType: { townhouses: 22.5 } };
    expect(buildEngineRequest(townhouseBundle({ orgDefaults: org })).inputs.target).toBe(22.5);
    expect(buildEngineRequest(townhouseBundle({ orgDefaults: { ...ORG_DEFAULTS, targetMarginPct: 18 } })).inputs.target).toBe(18);
    expect(buildEngineRequest(benchmarkBundle(0, { orgDefaults: org })).inputs.target).toBe(18);
    expect(targetMarginPct(org, "townhouses")).toBe(22.5);
    expect(targetMarginPct(org)).toBe(18);
    expect(targetMarginPct({ targetMarginByType: { townhouses: "x" } }, "townhouses")).toBe(20);
  });
});

describe("evaluateSite (townhouses)", () => {
  it("reproduces the worked example through database rows (sales at the end)", () => {
    const r = readStoredResults(JSON.parse(JSON.stringify(evaluateSite(townhouseBundle(), NOW))))!;
    expect(r.status).toBe("ok");
    expect(r.summary!.profit!).toBeCloseTo(1105002.26, 2);
    expect(r.summary!.marginOnCost!).toBeCloseTo(0.21246, 5);
    expect(r.summary!.residualLandValue!).toBeCloseTo(1549725.05, 1);
    expect(r.summary!.breakEvenPrice!).toBeCloseTo(1439288.73, 1);
    expect(r.summary!.verdictQuick).toBe("go");
    expect(r.summary!.verdictFull).toBe("marginal");
    expect(r.standards!.map((t) => t.id)).toEqual(["permissibility", "siteArea", "sitePerDwelling", "frontage", "fsr", "height"]);
  });

  it("reproduces the staged figures when sales are staged", () => {
    const r = evaluateSite(townhouseBundle({ inputs: { salesTiming: "staged" } }), NOW);
    expect(r.summary!.profit!).toBeCloseTo(1138502.89, 2);
    expect(r.analysis!.staged!.settlements.slice(17)).toEqual([1, 1, 2]);
  });

  it("asks for the min subdivision lot only for Torrens title", () => {
    const r = evaluateSite(townhouseBundle({ product: { title: "Torrens" } }), NOW);
    expect(r.status).toBe("incomplete");
    expect(r.issues).toEqual(["Min subdivision lot: missing (needed for Torrens title)"]);
    expect(r.summary!.profit).not.toBeNull(); // the money still shows
  });

  it("keeps N dwellings", () => {
    const r = evaluateSite(townhouseBundle({ inputs: { scenario: "Sell all but N, keep N", keep: 1 } }), NOW);
    expect(r.analysis!.sold).toBe(3);
    expect(r.analysis!.retainedValue).toBe(1750000);
  });
});

describe("editing a townhouse site", () => {
  it("lets the Sales tab change dwellings kept and sales timing for townhouses only", () => {
    expect(tabInputs("sales", "townhouses")).toEqual(expect.arrayContaining(["keep", "salesTiming"]));
    expect(parseEdit("sales", { inputs: { scenario: "Sell all but N, keep N", keep: 2, salesTiming: "staged" } }, "townhouses")).toEqual({
      ok: true,
      value: { inputs: { scenario: "Sell all but N, keep N", keep: 2, salesTiming: "staged" } },
    });
    expect(errorsOf(parseEdit("sales", { inputs: { salesTiming: "staged" } }))).toEqual(['This tab can\'t change "Sales timing"']);
    expect(errorsOf(parseEdit("sales", { inputs: { scenario: "Sell both" } }, "townhouses"))).toEqual([
      "Exit strategy: must be one of Sell all, Sell all but N, keep N",
    ]);
    expect(errorsOf(parseEdit("sales", { inputs: { salesTiming: "monthly", keep: 0.5 } }, "townhouses"))).toEqual([
      "Sales timing: must be one of end, staged",
      "Dwellings kept: must be 1 or more",
    ]);
  });

  it("accepts site area per dwelling as a townhouse control only", () => {
    const controls = { sitePerDwelling: { value: 250, source: "Kiama LEP cl 4.1E", accepted: false } };
    expect(parseEdit("site", { controls }, "townhouses").ok).toBe(true);
    expect(errorsOf(parseEdit("site", { controls }))).toEqual(['Unknown development standard "sitePerDwelling"']);
  });

  it("checks the townhouse product", () => {
    const product = { dwellings: "6", layout: "Rear lane or battle-axe", title: "Torrens", quality: "Standard", beds: "3", baths: "2", cars: "1" };
    expect(parseEdit("product", { product }, "townhouses")).toEqual({ ok: true, value: { product } });
    expect(errorsOf(parseEdit("product", { product: { ...product, dwellings: "13" } }, "townhouses"))).toEqual(["Product: dwellings: must be a whole number from 3 to 12"]);
    expect(errorsOf(parseEdit("product", { product }, "duplex")).length).toBeGreaterThan(0);
  });

  it("applies the townhouse product lines when the product changes", () => {
    const b = townhouseBundle();
    const product = { ...(b.scenario!.product as Record<string, string>), dwellings: "5" };
    const a = applyEdit(b, { product });
    expect(a.scenarioPatch!.inputs).toMatchObject({ dwellings: 5, gfaEach: 120, external: 85000, contrib: 80000, architect: 90000, services: 58000, subdiv: 27500 });
    // and the preview runs the townhouse engine on it
    expect(evaluateSite(a.bundle, NOW).analysis!.dwellings).toBe(5);
  });

  it("refuses a product edit that doesn't change anything to touch the lines", () => {
    const b = townhouseBundle({ inputs: { architect: 1 } });
    const a = applyEdit(b, { product: b.scenario!.product as Record<string, string> });
    expect((a.scenarioPatch!.inputs as Record<string, unknown>).architect).toBe(1);
  });
});

describe("parseNewSite", () => {
  it("takes the development type, and dwellings for townhouses", () => {
    const r = parseNewSite({ name: "A", devType: "townhouses", dwellings: 6 });
    expect(r).toMatchObject({ ok: true, value: { devType: "townhouses", dwellings: 6 } });
    expect(parseNewSite({ name: "A" })).toMatchObject({ ok: true, value: { devType: "duplex", dwellings: null } });
  });

  it("refuses an unknown type, a missing or out-of-range dwelling count, and dwellings for a duplex", () => {
    const errs = (raw: unknown) => {
      const r = parseNewSite(raw);
      return r.ok ? [] : r.errors;
    };
    expect(errs({ name: "A", devType: "apartments" })).toEqual(["Development type: choose Duplex or Townhouses"]);
    expect(errs({ name: "A", devType: "townhouses" })).toEqual(["Dwellings: enter 3 to 12"]);
    expect(errs({ name: "A", devType: "townhouses", dwellings: 2 })).toEqual(["Dwellings: must be 3 or more"]);
    expect(errs({ name: "A", devType: "townhouses", dwellings: 13 })).toEqual(["Dwellings: must be 12 or less"]);
    expect(errs({ name: "A", devType: "duplex", dwellings: 4 })).toEqual(["Dwellings: only for townhouses"]);
  });
});
