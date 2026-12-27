import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { readFacts } from "./facts";
import { readFieldMeta } from "./field-meta";
import { acceptPatch, planFill, planningProposals, readProposals, type Proposal } from "./proposals";
import { benchmarkBundle } from "./test-bundle";
import type { SiteRow } from "./types";

const AT = "2026-12-07T10:00:00.000Z";

async function earlwoodProposals(bundle = benchmarkBundle(0)) {
  const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
  return planningProposals(lookup, interpret(lookup.layers, "2026-12-07", lookup.lmr?.screen ?? null), bundle);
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
    // Not mapped at Earlwood: set by clause, from the rule pack (P2).
    expect(byField.maxFSR).toMatchObject({ value: 0.5, pack: "CB-Area2", confirmed: true, source: expect.stringMatching(/^From rule pack CB-Area2: .* cl 4\.4\(2B\)\(c\), checked/) });
    expect(byField.minLot).toMatchObject({ value: 600, pack: "CB-Area2" });
    expect(byField.maxHt).toMatchObject({ value: 8.5, display: "8.5 m", source: expect.stringMatching(/^NSW Planning Portal, Height of Building \(Canterbury-Bankstown LEP 2023, Clause 4\.3\), 7 Dec 2026$/) });
    expect(byField.siteArea.source).toMatch(/not a survey/);
    expect(p.every((x) => x.outcome === "pending" && (x.pack || x.output || x.sourceUrl?.startsWith("https://")))).toBe(true);
  });
});

describe("planFill", () => {
  it("fills every empty field with its source: the Portal's and cadastre's own values confirmed, the rest not (D1)", async () => {
    const site = blankSite();
    const { patch, proposals } = planFill(site, await earlwoodProposals(), "run-1", AT, PACKS);
    expect(proposals.every((x) => x.outcome === "filled")).toBe(true);
    expect(patch).toMatchObject({ zone: "R2 Low Density Residential", council: "Canterbury-Bankstown LEP 2023", lot_dp: "Lot 15 DP 13843", site_area_accepted: false });
    expect(patch!.site_area_m2).toBeGreaterThan(600);
    expect((patch!.controls as Record<string, { value: number; accepted: boolean }>).maxHt).toMatchObject({ value: 8.5, accepted: true });
    expect((patch!.controls as Record<string, unknown>).minLot).toMatchObject({ value: 600, accepted: true, source: expect.stringContaining("rule pack CB-Area2") });
    const meta = readFieldMeta(patch!.field_meta as never);
    expect(meta.fields.zone).toMatchObject({ accepted: true, runId: "run-1", at: AT });
    expect([meta.fields.council?.accepted, meta.fields.lotDp?.accepted]).toEqual([true, true]);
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
    const { patch, proposals } = planFill(site, await earlwoodProposals(), "run-1", AT, PACKS);
    const by = Object.fromEntries(proposals.map((x) => [x.field, x]));
    expect(by.siteArea).toMatchObject({ outcome: "pending", current: "619 m² (Entered by hand)" });
    expect(by.zone.outcome).toBe("same");
    expect(by.maxHt).toMatchObject({ outcome: "pending", current: "9" });
    expect(by["check:Flood planning area"]).toMatchObject({ outcome: "pending", current: "Clear / complies: s10.7 says no" });
    expect(patch).not.toHaveProperty("site_area_m2");
    expect(patch).not.toHaveProperty("zone");
    expect((patch!.controls as Record<string, unknown>).maxHt).toEqual({ value: 9, source: "Survey of LEP", accepted: true });
    expect((patch!.checks as Record<string, unknown>)["Flood planning area"]).toEqual({ s: "Clear / complies", n: "s10.7 says no" });
  });

  it("stays unconfirmed where the map flags another clause that may change the number (owner, 27 Dec 2026)", async () => {
    const l = await lookUpPlanning(replayFetch(["marrickville"]), FIXTURES.marrickville.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const p = planningProposals(l, interpret(l.layers, "2026-12-07"), benchmarkBundle(0));
    for (const x of p.filter((q) => ["maxFSR", "maxHt", "minSub", "fact:lotSizeMap"].includes(q.field) && !q.pack)) expect([x.field, x.confirmed === true]).toEqual([x.field, !x.note]);
    const found = interpret(l.layers, "2026-12-07");
    const flagged = planningProposals(l, { ...found, maxHt: { ...found.maxHt!, note: "Also mapped here: Clause 6.1. A clause may change the value: check it." } }, benchmarkBundle(0)).find((x) => x.field === "maxHt")!;
    expect(flagged.confirmed).toBeUndefined();
  });

  it("confirms a value nobody had ticked when the Portal agrees, and never touches research that's on hold", async () => {
    const zone = { source: "Agent", sourceUrl: null, accepted: false, runId: null, at: null };
    const site = { ...blankSite(), zone: "R2 Low Density Residential", field_meta: { zone }, controls: { maxHt: { value: 8.5, source: "Agent", accepted: false } } } as unknown as SiteRow;
    const ps = await earlwoodProposals();
    const { patch, proposals } = planFill(site, ps, "run-1", AT, PACKS);
    expect(proposals.find((x) => x.field === "zone")!.outcome).toBe("same");
    expect(readFieldMeta(patch!.field_meta as never).fields.zone).toMatchObject({ accepted: true, source: expect.stringContaining("NSW Planning Portal") });
    expect((patch!.controls as Record<string, unknown>).maxHt).toMatchObject({ value: 8.5, accepted: true, source: expect.stringContaining("NSW Planning Portal") });
    const held = planFill(site, ps.filter((x) => x.field === "zone").map((x) => ({ ...x, hold: true })), "run-1", AT, PACKS);
    expect([held.patch, held.proposals[0].outcome]).toEqual([null, "pending"]);
  });

  it("writes nothing when every value is already there", async () => {
    const first = planFill(blankSite(), await earlwoodProposals(), "run-1", AT, PACKS);
    const filled = { ...blankSite(), ...first.patch } as SiteRow;
    const again = planFill(filled, await earlwoodProposals(), "run-2", AT, PACKS);
    expect(again.patch).toBeNull();
    expect(again.proposals.every((x) => x.outcome === "same")).toBe(true);
  });
});

describe("pathway engine P1: frontage, facts and authority", () => {
  it("proposes the frontage, road frontages, site type, width, Clause Application area, Lot Size Map and LMR", async () => {
    const by = Object.fromEntries((await earlwoodProposals()).map((x) => [x.field, x]));
    expect(by.frontage).toMatchObject({ value: 14.02, authority: "cadastre", note: "To Prince Edward Ave.", source: expect.stringMatching(/cadastre boundary \(not a survey\)/) });
    expect(by.siteArea).toMatchObject({ value: 624, authority: "cadastre" });
    expect(by["fact:localProvisions"]).toMatchObject({ value: "Area 2", authority: "map" });
    expect(by["fact:lotSizeMap"]).toMatchObject({ value: 460, display: "460 m²" });
    expect(by["fact:siteType"]).toMatchObject({ value: "mid_block", display: "Mid-block (one street frontage)" });
    expect(by["fact:frontages"].value).toEqual([{ road: "PRINCE EDWARD AVE", lengthM: 14.02, role: "primary", lane: false, majorRoad: false }]);
    expect(by["fact:widthAtBuildingLine"].display).toBe("14.45 m at 4.5 m, 14.6 m at 6 m");
    expect(by["fact:lmr"]).toMatchObject({ value: "outside", display: "Outside", confirmed: true });
  });

  it("fills the facts unconfirmed, with source and authority", async () => {
    const { patch } = planFill(blankSite(), await earlwoodProposals(), "run-1", AT, PACKS);
    const facts = readFacts(patch!.facts as never);
    expect(facts.localProvisions).toMatchObject({ value: "Area 2", authority: "map", accepted: false, runId: "run-1", at: AT });
    expect(facts.siteArea).toMatchObject({ value: 624, authority: "cadastre" });
    expect(facts.frontage).toMatchObject({ value: 14.02, authority: "cadastre" });
    expect(patch).toMatchObject({ frontage_m: 14.02, frontage_accepted: false });
  });

  it("the LMR screen's Outside arrives confirmed (it can be relied on); Couldn't check doesn't", async () => {
    const { patch } = planFill(blankSite(), await earlwoodProposals(), "run-1", AT, PACKS);
    expect(readFacts(patch!.facts as never).lmr).toMatchObject({ value: "outside", accepted: true });
    const p = (await earlwoodProposals()).map((x) => (x.field === "fact:lmr" ? { ...x, value: "check", confirmed: undefined } : x));
    expect(readFacts(planFill(blankSite(), p, "run-1", AT, PACKS).patch!.facts as never).lmr).toMatchObject({ value: "check", accepted: false });
  });

  it("a deposited plan settles a cadastre difference (outranked); a hand entry still waits as a difference", async () => {
    const plan: SiteRow = { ...blankSite(), site_area_m2: 619, site_area_source: "Deposited plan", facts: { siteArea: { value: 619, authority: "plan", accepted: true } } };
    const byPlan = Object.fromEntries(planFill(plan, await earlwoodProposals(), "run-1", AT, PACKS).proposals.map((x) => [x.field, x]));
    expect(byPlan.siteArea).toMatchObject({ outcome: "outranked", current: "619 m² (Deposited plan or survey)" });
    const hand: SiteRow = { ...blankSite(), site_area_m2: 619, site_area_source: "Entered by hand" };
    const byHand = Object.fromEntries(planFill(hand, await earlwoodProposals(), "run-1", AT, PACKS).proposals.map((x) => [x.field, x]));
    expect(byHand.siteArea.outcome).toBe("pending");
  });

  it("59 Neville: the deposited plan's 551.3 m² outranks the cadastre's 540 m² and stays on the site", async () => {
    const lookup = await lookUpPlanning(replayFetch(["neville"]), "59 Neville St, Marrickville", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const props = planningProposals(lookup, interpret(lookup.layers, "2026-12-07", lookup.lmr?.screen ?? null), benchmarkBundle(0));
    expect(props.find((x) => x.field === "siteArea")).toMatchObject({ value: 540, authority: "cadastre" });
    const site: SiteRow = { ...blankSite(), site_area_m2: 551.3, site_area_source: "DP plan", facts: { siteArea: { value: 551.3, authority: "plan", accepted: true } } };
    const { patch, proposals } = planFill(site, props, "run-1", AT, PACKS);
    expect(proposals.find((x) => x.field === "siteArea")).toMatchObject({ outcome: "outranked", current: "551.3 m² (Deposited plan or survey)" });
    expect(patch?.site_area_m2).toBeUndefined();
  });

  it("the user's confirmed LMR viewer answer outranks the screen", async () => {
    const site: SiteRow = { ...blankSite(), facts: { lmr: { value: "inside", authority: "user", accepted: true, at: "2026-12-12", by: "u" } } };
    const p = (await earlwoodProposals()).map((x) => (x.field === "fact:lmr" ? { ...x, value: "check", confirmed: undefined } : x));
    const by = Object.fromEntries(planFill(site, p, "run-1", AT, PACKS).proposals.map((x) => [x.field, x]));
    expect(by["fact:lmr"].outcome).toBe("outranked");
  });

  it("reads the outranked outcome back", () => {
    const p: Proposal = { field: "siteArea", label: "Site area", value: 1, display: "1", source: "s", sourceUrl: null, outcome: "outranked" };
    expect(readProposals([p] as never)).toEqual([p]);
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

describe("false differences (24 Dec 2026)", () => {
  /** The site after a lookup, as the database returns it: jsonb keys in another order. */
  const reorder = (v: unknown): unknown => (Array.isArray(v) ? v.map(reorder) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reorder(x)])) : v);

  it("looking up again on another day, with nothing changed, offers no differences", async () => {
    const site = blankSite();
    const filled = { ...site, ...planFill(site, await earlwoodProposals(), "run-1", AT, PACKS).patch } as SiteRow;
    const stored = { ...filled, facts: reorder(filled.facts), checks: reorder(filled.checks), field_meta: reorder(filled.field_meta) } as SiteRow;
    const later = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date("2026-12-22T10:00:00.000Z"), backoffMs: 0, attempts: 1 });
    const again = planFill(stored, planningProposals(later, interpret(later.layers, "2026-12-22", later.lmr?.screen ?? null), { ...benchmarkBundle(0), site: stored }), "run-2", "2026-12-22T10:00:00.000Z", PACKS);
    expect(again.proposals.filter((p) => p.outcome === "pending").map((p) => p.field)).toEqual([]);
  });

  it("a hazard finding that says something else is still a difference", async () => {
    const site = blankSite();
    const filled = { ...site, ...planFill(site, await earlwoodProposals(), "run-1", AT, PACKS).patch } as SiteRow;
    const checks = filled.checks as Record<string, { s: string; n: string }>;
    const other = { ...filled, checks: { ...checks, "Acid sulfate soils": { s: "Needs review", n: "Class 2 (checked 2026-12-07)" } } } as SiteRow;
    const p = planFill(other, await earlwoodProposals(), "run-2", AT, PACKS).proposals.find((x) => x.field === "check:Acid sulfate soils");
    expect(p?.outcome).toBe("pending");
  });

  it("no minimum is an answer: a value found later waits as a difference", async () => {
    const site = { ...blankSite(), controls: { minLot: { value: null, source: "Council, 1 Dec 2026", accepted: true, none: true } } } as SiteRow;
    const { patch, proposals } = planFill(site, await earlwoodProposals(), "run-1", AT, PACKS);
    expect(proposals.find((p) => p.field === "minLot")).toMatchObject({ outcome: "pending", current: "No minimum" });
    expect((patch!.controls as Record<string, unknown>).minLot).toMatchObject({ none: true, value: null });
  });
});
