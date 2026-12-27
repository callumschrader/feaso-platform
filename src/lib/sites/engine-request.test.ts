import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { blankControls, buildEngineRequest, orgSettingsFrom, readChecks, readControls, readVariations, targetMarginPct, unconfirmedKeys } from "./engine-request";
import { evaluateSite, isCurrent } from "./results";
import { benchmarkBundle, CONTROLS, ORG_DEFAULTS, townhouseBundle, TOWNHOUSE_CONTROLS } from "./test-bundle";

describe("orgSettingsFrom", () => {
  it("reads the seeded defaults", () => {
    expect(orgSettingsFrom(ORG_DEFAULTS)).toMatchObject({ targetMarginPct: 20, lvrPct: 70, dutyTable: "NSW-2026-27", programme: { approve: 3, build: 10, sell: 2 } });
  });

  it("ignores anything malformed", () => {
    expect(orgSettingsFrom(null)).toEqual({});
    expect(orgSettingsFrom([1, 2])).toEqual({});
    expect(orgSettingsFrom({ targetMarginPct: "20", lvrPct: null, programme: "15", dutyTable: 1 })).toEqual({});
  });

  it("gives the target margin, default 20%", () => {
    expect(targetMarginPct({ targetMarginPct: 18 })).toBe(18);
    expect(targetMarginPct({})).toBe(20);
  });
});

describe("readControls / readChecks", () => {
  it("reads values, sources and accepted flags", () => {
    expect(readControls({ maxHt: { value: 9, source: "LEP", accepted: false }, other: { value: 1 } }, PACKS)).toEqual({
      maxHt: { value: 9, source: "LEP", accepted: false },
    });
    expect(readControls({ minLot: { value: "450" } }, PACKS)).toEqual({ minLot: { value: null, source: null, accepted: null } });
    expect(readControls(null, PACKS)).toEqual({});
  });

  it("reads checklist entries", () => {
    expect(readChecks({ "Flood planning area": { s: "Issue", n: "1% AEP" }, bad: 3 })).toEqual({ "Flood planning area": { s: "Issue", n: "1% AEP" } });
  });
});

describe("buildEngineRequest", () => {
  it("maps rows to engine inputs, comps and site", () => {
    const r = buildEngineRequest(benchmarkBundle(1));
    expect(r.inputs).toMatchObject({ purchase: 2350000, scenario: "Sell both", target: 20, dutyTable: "NSW-2026-27" });
    expect(r.inputs.comps).toEqual([
      { p: 2752000, adj: 0, g: 0 },
      { p: 2460000, adj: 3, g: 0 },
      { p: 2400000, adj: 5, g: 0 },
    ]);
    expect(r.site).toEqual({ siteArea: 600, frontage: 15, permit: "Permitted", proposedHeight: 8.5, minLot: 450, minFront: 12, maxFSR: 0.6, maxHt: 9.5, minSub: 250, zone: "R2 Low Density" });
  });

  it("uses only included sales", () => {
    const b = benchmarkBundle(1);
    b.sales[0].included = false;
    expect((buildEngineRequest(b).inputs.comps as unknown[]).length).toBe(2);
  });

  it("always takes the target margin from the organisation (Q4)", () => {
    expect(buildEngineRequest(benchmarkBundle(1, { inputs: { target: 35 } })).inputs.target).toBe(20);
    expect(buildEngineRequest(benchmarkBundle(1, { orgDefaults: { ...ORG_DEFAULTS, targetMarginPct: 18 } })).inputs.target).toBe(18);
  });

  it("uses the stored proposed height and ignores the old tool's htProp", () => {
    expect(buildEngineRequest(benchmarkBundle(1, { inputs: { proposedHeight: 9.2, htProp: 7 } })).site.proposedHeight).toBe(9.2);
    const r = buildEngineRequest(benchmarkBundle(1, { inputs: { htProp: 7 } }));
    expect(r.site.proposedHeight).toBe(8.5);
    expect("htProp" in r.inputs).toBe(false);
    expect("proposedHeight" in r.inputs).toBe(false);
  });

  it("fills missing inputs from the org defaults", () => {
    const b = benchmarkBundle(1, { orgDefaults: { ...ORG_DEFAULTS, ratePct: 9 } });
    delete (b.scenario!.inputs as Record<string, unknown>).rate;
    expect(buildEngineRequest(b).inputs.rate).toBe(9);
  });

  it("passes unconfirmed controls (Q3)", () => {
    const b = benchmarkBundle(1, { site: { controls: { ...CONTROLS, maxHt: { value: 9.5, source: "imported", accepted: false } } } });
    expect(unconfirmedKeys(b)).toEqual(["maxHt"]);
    expect(buildEngineRequest(b).site.unconfirmed).toEqual(["maxHt"]);
  });

  it("leaves missing site values out, for the engine to report", () => {
    const r = buildEngineRequest(benchmarkBundle(1, { site: { site_area_m2: null, controls: {} } }));
    expect(r.site.siteArea).toBeUndefined();
    expect(r.site.maxHt).toBeUndefined();
  });

  it("copes with a site that has no scenario", () => {
    const b = benchmarkBundle(1);
    b.scenario = null;
    expect(buildEngineRequest(b).inputs).toMatchObject({ scenario: "Sell both", comps: expect.any(Array) });
  });
});

describe("variations (4b-2)", () => {
  it("passes recorded variations to the engine and ignores unknown keys", () => {
    const b = benchmarkBundle(1, {
      site: { variations: { frontage: { clause: "cl 4.6", note: "n", setBy: "u", setAt: "t" }, permissibility: { note: "x" }, junk: 1 } },
    });
    expect(buildEngineRequest(b).site.variations).toEqual(["frontage"]);
    expect(readVariations(b.site.variations)).toEqual({ frontage: { clause: "cl 4.6", note: "n", setBy: "u", setAt: "t" } });
  });

  it("adds nothing when there are none (request unchanged)", () => {
    expect("variations" in buildEngineRequest(benchmarkBundle(1)).site).toBe(false);
    expect(readVariations(null)).toEqual({});
  });
});

describe("site area and frontage flags (4b-3)", () => {
  it("passes unconfirmed site area and frontage to the engine, before the controls", () => {
    const b = benchmarkBundle(1, {
      site: { site_area_accepted: false, frontage_accepted: false, controls: { ...CONTROLS, maxHt: { value: 9.5, source: "LEP", accepted: false } } },
    });
    expect(unconfirmedKeys(b)).toEqual(["siteArea", "frontage", "maxHt"]);
    expect(buildEngineRequest(b).site.unconfirmed).toEqual(["siteArea", "frontage", "maxHt"]);
  });

  it("adds nothing when both are confirmed, so saved results stay current after the migration", () => {
    const b = benchmarkBundle(1);
    expect("unconfirmed" in buildEngineRequest(b).site).toBe(false);
    const before = evaluateSite(b);
    expect(isCurrent(before, benchmarkBundle(1, { site: { site_area_source: "Survey", frontage_source: "Survey" } }))).toBe(true);
  });

  it("an unconfirmed frontage makes the frontage test unresolved (Marginal at best)", () => {
    const r = evaluateSite(benchmarkBundle(1, { site: { frontage_accepted: false } }));
    expect(r.standards!.find((t) => t.id === "frontage")).toMatchObject({ status: "unresolved", unconfirmed: ["frontage"] });
    expect(r.summary!.verdictFull).not.toBe("go");
  });
});

describe("no minimum (council has none)", () => {
  const none = (source = "LEP cl 4.1A") => ({ value: null, source, accepted: true, none: true });

  it("is read only on the lot and frontage minimums, without a value", () => {
    expect(readControls({ minLot: none() }, PACKS).minLot).toEqual(none());
    expect(readControls({ minLot: { ...none(), value: 450 }, maxFSR: none() }, PACKS)).toEqual({ minLot: { value: 450, source: "LEP cl 4.1A", accepted: true }, maxFSR: { value: null, source: "LEP cl 4.1A", accepted: true } });
  });

  it("leaves the test out instead of testing against 0; the rest and the figures are the same", () => {
    const entered = benchmarkBundle(1);
    const b = benchmarkBundle(1, { site: { controls: { ...CONTROLS, minLot: none(), minFront: none(), minSub: none() } as never } });
    expect(blankControls(b)).toEqual([]);
    const r = buildEngineRequest(b);
    expect(r.site).toMatchObject({ omit: ["siteArea", "frontage", "subdivision"] });
    expect(r.site.minLot).toBeUndefined();
    expect(unconfirmedKeys(b)).toEqual([]);
    const [a, z] = [evaluateSite(b), evaluateSite(entered)];
    expect(a.status).toBe("ok");
    expect(a.standards!.map((t) => t.id)).toEqual(z.standards!.map((t) => t.id).filter((id) => !["siteArea", "frontage", "subdivision"].includes(id)));
    expect(a.analysis).toEqual(z.analysis);
    expect(buildEngineRequest(entered).site).not.toHaveProperty("omit");
  });

  it("a blank stays blank, even one marked confirmed: the figures calculate, the verdict doesn't", () => {
    const b = benchmarkBundle(1, { site: { controls: { ...CONTROLS, minLot: { value: null, source: "Not yet entered", accepted: true } } } });
    expect(blankControls(b)).toEqual(["minLot"]);
    const r = evaluateSite(b);
    expect(r.status).toBe("incomplete");
    expect(r.analysis).not.toBeNull();
  });

  it("townhouses: the same, and a site area per dwelling is never a gap", () => {
    const b = townhouseBundle({ site: { controls: { ...TOWNHOUSE_CONTROLS, minLot: none(), sitePerDwelling: none() } as never } });
    expect(blankControls(b)).toEqual([]);
    expect(evaluateSite(b).standards!.map((t) => t.id)).toEqual(["permissibility", "frontage", "fsr", "height"]);
    expect(blankControls(townhouseBundle({ product: { title: "Torrens" } }))).toEqual(["minSub"]);
  });
});
