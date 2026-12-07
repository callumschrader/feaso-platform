import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { replayFetch } from "../planning/test-fetch";
import { readFieldMeta } from "./field-meta";
import { acceptPatch, planFill, planningProposals, readProposals, type Proposal } from "./proposals";
import { benchmarkBundle } from "./test-bundle";
import type { SiteRow } from "./types";

const AT = "2026-12-07T10:00:00.000Z";

async function earlwoodProposals(bundle = benchmarkBundle(0)) {
  const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
  return planningProposals(lookup, interpret(lookup.layers, "2026-12-07"), bundle);
}

/** A site as New site leaves it: nothing known but the name and address. */
function blankSite(): SiteRow {
  return {
    ...benchmarkBundle(0).site,
    site_area_m2: null,
    frontage_m: null,
    site_area_accepted: false,
    frontage_accepted: false,
    zone: null,
    council: null,
    lot_dp: null,
    permissibility: "Check",
    controls: Object.fromEntries(["minLot", "minFront", "maxFSR", "maxHt", "minSub"].map((k) => [k, { value: null, source: "Not yet entered", accepted: false }])),
    checks: {},
  };
}

describe("planningProposals", () => {
  it("proposes location, lot/DP, site area, LEP, zone, the mapped controls and the checklist", async () => {
    const p = await earlwoodProposals();
    const byField = Object.fromEntries(p.map((x) => [x.field, x]));
    expect(Object.keys(byField)).toEqual(expect.arrayContaining(["location", "lotDp", "siteArea", "council", "zone", "maxHt", "minSub", "check:Acid sulfate soils", "check:Flood planning area"]));
    expect(byField.maxFSR).toBeUndefined(); // not mapped at Earlwood: a gap, never a guess
    expect(byField.minLot).toBeUndefined(); // a clause, not a map layer (Claude research, 5c)
    expect(byField.maxHt).toMatchObject({ value: 8.5, display: "8.5 m", source: expect.stringMatching(/^NSW Planning Portal, Height of Building \(Canterbury-Bankstown LEP 2023, Clause 4\.3\), 7 Dec 2026$/) });
    expect(byField.siteArea.source).toMatch(/not a survey/);
    expect(p.every((x) => x.outcome === "pending" && x.sourceUrl?.startsWith("https://"))).toBe(true);
  });
});

describe("planFill", () => {
  it("fills every empty field, unconfirmed, with its source", async () => {
    const site = blankSite();
    const { patch, proposals } = planFill(site, await earlwoodProposals(), "run-1", AT);
    expect(proposals.every((x) => x.outcome === "filled")).toBe(true);
    expect(patch).toMatchObject({ zone: "R2 Low Density Residential", council: "Canterbury-Bankstown LEP 2023", lot_dp: "Lot 15 DP 13843", site_area_accepted: false });
    expect(patch!.site_area_m2).toBeGreaterThan(600);
    expect((patch!.controls as Record<string, { value: number; accepted: boolean }>).maxHt).toMatchObject({ value: 8.5, accepted: false });
    // Controls the lookup didn't propose are untouched.
    expect((patch!.controls as Record<string, unknown>).minLot).toEqual({ value: null, source: "Not yet entered", accepted: false });
    const meta = readFieldMeta(patch!.field_meta as never);
    expect(meta.fields.zone).toMatchObject({ accepted: false, runId: "run-1", at: AT });
    expect(meta.fields.location?.accepted).toBe(false);
    expect(meta.checks["Acid sulfate soils"].accepted).toBe(false);
    expect((patch!.checks as Record<string, { s: string }>)["Acid sulfate soils"].s).toBe("Needs review");
  });

  it("never overwrites a value already there, confirmed or not: it waits as a difference", async () => {
    const site: SiteRow = {
      ...blankSite(),
      site_area_m2: 619,
      site_area_accepted: false, // typed on New site, unconfirmed: still not overwritten (owner's answer 4)
      zone: "R2 Low Density Residential",
      controls: { maxHt: { value: 9, source: "Survey of LEP", accepted: true } },
      checks: { "Flood planning area": { s: "Clear / complies", n: "s10.7 says no" } },
    };
    const { patch, proposals } = planFill(site, await earlwoodProposals(), "run-1", AT);
    const by = Object.fromEntries(proposals.map((x) => [x.field, x]));
    expect(by.siteArea).toMatchObject({ outcome: "pending", current: "619 m²" });
    expect(by.zone.outcome).toBe("same");
    expect(by.maxHt).toMatchObject({ outcome: "pending", current: "9" });
    expect(by["check:Flood planning area"]).toMatchObject({ outcome: "pending", current: "Clear / complies: s10.7 says no" });
    expect(patch).not.toHaveProperty("site_area_m2");
    expect(patch).not.toHaveProperty("zone");
    expect((patch!.controls as Record<string, unknown>).maxHt).toEqual({ value: 9, source: "Survey of LEP", accepted: true });
    expect((patch!.checks as Record<string, unknown>)["Flood planning area"]).toEqual({ s: "Clear / complies", n: "s10.7 says no" });
  });

  it("writes nothing when every value is already there", async () => {
    const first = planFill(blankSite(), await earlwoodProposals(), "run-1", AT);
    const filled = { ...blankSite(), ...first.patch } as SiteRow;
    const again = planFill(filled, await earlwoodProposals(), "run-2", AT);
    expect(again.patch).toBeNull();
    expect(again.proposals.every((x) => x.outcome === "same")).toBe(true);
  });
});

describe("acceptPatch", () => {
  it("writes the researched value, still unconfirmed, and keeps other meta", async () => {
    const site: SiteRow = { ...blankSite(), site_area_m2: 619, site_area_accepted: true, field_meta: { zone: { source: "x", accepted: true } } };
    const p = (await earlwoodProposals()).find((x) => x.field === "siteArea")!;
    const patch = acceptPatch(site, p, "run-1", AT);
    expect(patch).toMatchObject({ site_area_m2: p.value, site_area_accepted: false, site_area_source: p.source });
    expect(readFieldMeta(patch.field_meta as never).fields.zone?.source).toBe("x");
  });
});

describe("readProposals", () => {
  it("keeps well-formed entries only", () => {
    const good: Proposal = { field: "zone", label: "Zoning", value: "R2", display: "R2", source: "s", sourceUrl: null, outcome: "pending" };
    expect(readProposals([good, { field: "x" }, "junk", { ...good, outcome: "maybe" }] as never)).toEqual([good]);
    expect(readProposals(null)).toEqual([]);
  });
});
