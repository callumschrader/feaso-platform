import { describe, expect, it } from "vitest";
import {
  applyTownhouseProduct,
  CHECKLIST_ITEMS,
  duplexSiteWithDefaults,
  duplexWithDefaults,
  EngineInputError,
  getModule,
  MODULES,
  runFeasibility,
  townhouseSiteWithDefaults,
  townhouseWithDefaults,
} from ".";
import benchmarks from "../../../docs/benchmarks.json";

const site = duplexSiteWithDefaults({
  siteArea: 600,
  frontage: 15,
  minLot: 450,
  minFront: 12,
  maxFSR: 0.6,
  maxHt: 9.5,
  minSub: 250,
  permit: "Permitted",
  zone: "R2 Low Density",
});
const allClear = Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i, { s: "Clear / complies" }]));
const marrickville = duplexWithDefaults(benchmarks.sites[1].inputs); // 26.4% margin
const earlwood = duplexWithDefaults(benchmarks.sites[0].inputs); // 19.9% margin

describe("module registry", () => {
  it("has duplex and townhouses", () => {
    expect(Object.keys(MODULES)).toEqual(["duplex", "townhouses"]);
    expect(getModule("duplex").devType).toBe("duplex");
    expect(getModule("townhouses").devType).toBe("townhouses");
  });

  it("refuses an unknown development type", () => {
    expect(() => getModule("apartments" as never)).toThrow(/isn't available yet/);
  });
});

describe("runFeasibility (duplex)", () => {
  it("returns Go when everything passes and the margin beats target", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site, checks: allClear });
    expect(r.full.verdict).toBe("go");
    expect(r.quick.verdict).toBe("go");
    expect(r.standards).toHaveLength(6);
    expect(r.quickChecks.map((t) => t.id)).toEqual(["permissibility", "siteArea", "frontage", "saleEvidence"]);
    expect(Math.abs(r.analysis.profit - 1151913)).toBeLessThan(1);
  });

  it("is Marginal just under target", () => {
    const r = runFeasibility("duplex", { inputs: earlwood, site, checks: allClear });
    expect(r.full).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Margin on cost below the 20% target"] });
    expect(r.quick.verdict).toBe("marginal");
  });

  it("is Marginal in the full view while the checklist is incomplete", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site });
    expect(r.full.verdict).toBe("marginal");
    expect(r.full.reasons).toEqual(["25 of 25 checklist items not yet reviewed"]);
    expect(r.quick.verdict).toBe("go");
  });

  it("is No-go when the proposed height exceeds the limit (full view only)", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site: { ...site, proposedHeight: 10 }, checks: allClear });
    expect(r.full.verdict).toBe("no-go");
    expect(r.full.reasons).toEqual(["Fails: Height within limit"]);
    expect(r.quick.verdict).toBe("go");
  });

  it("is No-go in both views when frontage fails", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site: { ...site, frontage: 10 }, checks: allClear });
    expect(r.full.verdict).toBe("no-go");
    expect(r.quick.verdict).toBe("no-go");
  });

  it("passes the draw method option through", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site }, { drawMethod: "sCurve" });
    expect(r.analysis.drawMethod).toBe("sCurve");
  });

  it("refuses bad inputs or a bad site", () => {
    expect(() => runFeasibility("duplex", { inputs: { ...marrickville, purchase: "2m" }, site })).toThrow(EngineInputError);
    expect(() => runFeasibility("duplex", { inputs: marrickville, site: { ...site, permit: "Yes" } })).toThrow(EngineInputError);
  });
});

describe("runFeasibility with unconfirmed site values", () => {
  it("caps a Go at Marginal and says why", () => {
    const r = runFeasibility("duplex", { inputs: marrickville, site: { ...site, unconfirmed: ["maxHt"] }, checks: allClear });
    expect(r.full).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Unconfirmed: Height within limit"] });
    expect(r.quick.verdict).toBe("go"); // height isn't a quick-screen check
    const q = runFeasibility("duplex", { inputs: marrickville, site: { ...site, unconfirmed: ["frontage"] }, checks: allClear });
    expect(q.quick.verdict).toBe("marginal");
  });
});

describe("variation sought through runFeasibility", () => {
  it("lifts a frontage fail from No-go to Marginal, figures unchanged", () => {
    const base = { ...site, frontage: 10 };
    const without = runFeasibility("duplex", { inputs: marrickville, site: base, checks: allClear });
    expect(without.full.verdict).toBe("no-go");
    expect(without.quick.verdict).toBe("no-go");
    const withVar = runFeasibility("duplex", { inputs: marrickville, site: { ...base, variations: ["frontage"] }, checks: allClear });
    expect(withVar.full.verdict).toBe("marginal");
    expect(withVar.quick.verdict).toBe("marginal");
    expect(withVar.full.reasons).toContain("Fails: Frontage ≥ min (variation sought)");
    expect(withVar.analysis).toEqual(without.analysis);
  });
});

describe("runFeasibility (townhouses)", () => {
  const lines = applyTownhouseProduct(
    { dwellings: 4, layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: 4, baths: 3, cars: 2 },
    { siteArea: 1000, maxFSR: 0.6 },
  );
  const inputs = townhouseWithDefaults({ ...lines, purchase: 1500000, priceOverride: 1750000 });
  const thSite = townhouseSiteWithDefaults({ siteArea: 1000, frontage: 20, minLot: 700, minFront: 15, sitePerDwelling: 200, maxFSR: 0.6, maxHt: 9.5, title: "Strata", permit: "Permitted" });

  it("is Go on the quick screen and Marginal in full while the checklist is empty", () => {
    const r = runFeasibility("townhouses", { inputs, site: thSite });
    expect(r.devType).toBe("townhouses");
    expect(r.quick.verdict).toBe("go");
    expect(r.full.verdict).toBe("marginal");
    expect(r.quickChecks.map((t) => t.id)).toEqual(["permissibility", "siteArea", "sitePerDwelling", "frontage", "saleEvidence"]);
    expect(r.analysis.dwellings).toBe(4);
  });

  it("is No-go on the quick screen when site area per dwelling fails, and Marginal with a variation sought", () => {
    const tight = { ...thSite, sitePerDwelling: 300 };
    expect(runFeasibility("townhouses", { inputs, site: tight }).quick.verdict).toBe("no-go");
    const varied = runFeasibility("townhouses", { inputs, site: { ...tight, variations: ["sitePerDwelling"] }, checks: allClear });
    expect(varied.full.verdict).toBe("marginal");
    expect(varied.quick.verdict).toBe("marginal");
  });

  it("is unresolved when site area per dwelling is unconfirmed", () => {
    const r = runFeasibility("townhouses", { inputs, site: { ...thSite, unconfirmed: ["sitePerDwelling"] }, checks: allClear });
    expect(r.standards.find((t) => t.id === "sitePerDwelling")!.status).toBe("unresolved");
    expect(r.full.verdict).toBe("marginal");
  });

  it("raises profit with staged sales", () => {
    const end = runFeasibility("townhouses", { inputs, site: thSite }).analysis;
    const staged = runFeasibility("townhouses", { inputs: { ...inputs, salesTiming: "staged" }, site: thSite }).analysis;
    expect(staged.profit).toBeGreaterThan(end.profit);
    expect(staged.residualLandValueAtTarget).toBeGreaterThan(end.residualLandValueAtTarget);
  });

  it("refuses a duplex site or duplex inputs", () => {
    expect(() => runFeasibility("townhouses", { inputs, site })).toThrow(EngineInputError);
    expect(() => runFeasibility("townhouses", { inputs: marrickville, site: thSite })).toThrow(EngineInputError);
  });
});
