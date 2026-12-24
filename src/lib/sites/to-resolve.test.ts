import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { replayFetch } from "../planning/test-fetch";
import { evaluateSite } from "./results";
import { benchmarkBundle, CONTROLS, townhouseBundle } from "./test-bundle";
import { shortSource, toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, ResearchRunRow, SaleRow, SiteBundle } from "./types";

const AT = "2026-12-07T10:00:00.000Z";
const NOW = new Date("2026-12-12T00:00:00Z");
const ID = "00000000-0000-4000-8000-000000000001";

const pending = (field: string, label: string, display: string, current: string) => ({ field, label, value: display, display, source: "NSW Planning Portal", sourceUrl: null, current, outcome: "pending" });

function planningRow(over: Partial<PlanningRunRow> = {}): PlanningRunRow {
  return { id: "run-p", status: "ok", started_at: AT, finished_at: AT, step_planning: {}, proposals: [], updated_at: AT, ...over };
}
function researchRow(proposals: unknown[]): ResearchRunRow {
  return { id: "run-r", status: "ok", started_at: AT, finished_at: AT, error: null, steps: {}, step_claude: {}, step_sales: {}, proposals: proposals as never, updated_at: AT };
}
const sale = (id: string, over: Partial<SaleRow> = {}): SaleRow => ({
  id,
  address: `${id} Test St, Earlwood`,
  sold_date: "2026-06-01",
  price: 2_000_000,
  land_m2: null,
  gfa_m2: null,
  beds: null,
  baths: null,
  cars: null,
  adjustment_pct: 0,
  source: "manual",
  source_url: null,
  licensed: false,
  included: true,
  accepted: true,
  updated_at: AT,
  ...over,
});
const withResults = (b: SiteBundle) => ({ b, r: evaluateSite(b, NOW) });

describe("toResolve", () => {
  it("a fully confirmed, researched benchmark site has nothing to resolve", () => {
    const { b, r } = withResults(benchmarkBundle(1));
    const t = toResolve(b, r);
    expect(t.items.filter((i) => i.group !== "flags")).toEqual([]);
    expect(t.count).toBe(t.items.length);
  });

  it("lists unconfirmed site area, frontage and controls, with their source, linking to the field", () => {
    const b = benchmarkBundle(1, {
      site: {
        frontage_accepted: false,
        frontage_source: "Placeholder",
        controls: { ...CONTROLS, maxFSR: { value: 0.5, source: "Research", accepted: false } },
      },
    });
    const t = toResolve(b, evaluateSite(b, NOW));
    const unconfirmed = t.groups.find((g) => g.key === "unconfirmed")!.items;
    expect(unconfirmed.map((i) => i.text)).toEqual(["Frontage 15 m: Placeholder", "Max FSR (dual occupancy, whole site) 0.5:1: Research"]);
    expect(unconfirmed.map((i) => i.href)).toEqual([`/sites/${ID}/full/site#field-frontage`, `/sites/${ID}/full/site#field-maxFSR`]);
    expect(unconfirmed.every((i) => i.status === "Unconfirmed")).toBe(true);
  });

  it("every item has a one-line plain-words version for the step's To close out list", () => {
    const b = benchmarkBundle(1, {
      site: { frontage_accepted: false, frontage_source: "Placeholder", controls: { ...CONTROLS, maxFSR: { value: 0.5, source: "Research", accepted: false } } },
    });
    b.planning = planningRow({ proposals: [{ ...pending("maxHt", "Max height", "9 m", "8.5 m"), pack: "cb-lep-2023" }] as never });
    const t = toResolve(b, evaluateSite(b, NOW));
    expect(t.items.map((i) => i.short)).toEqual(
      expect.arrayContaining(["Frontage — unconfirmed", "Max FSR (dual occupancy, whole site) — unconfirmed", "Max height — differs from the rule pack"]),
    );
    for (const i of t.items) {
      expect(i.short.length).toBeGreaterThan(0);
      expect(i.short).not.toMatch(/https?:/);
    }
  });

  it("in quick mode, site area and frontage link to the quick screen; controls still to Site & planning", () => {
    const b = benchmarkBundle(1, { site: { site_area_accepted: false, controls: { ...CONTROLS, maxHt: { value: 9.5, source: null, accepted: false } } } });
    b.scenario!.mode = "quick";
    const hrefs = toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.group === "unconfirmed").map((i) => i.href);
    expect(hrefs).toEqual([`/sites/${ID}/quick#q-area`, `/sites/${ID}/full/site#field-maxHt`]);
  });

  it("an unconfirmed empty control is a gap; so is a blank marked confirmed; \"no minimum\" isn't", () => {
    const b = benchmarkBundle(1, {
      site: { controls: { ...CONTROLS, minSub: { value: null, source: null, accepted: true }, minLot: { value: null, source: "Not yet entered", accepted: false } } },
    });
    const t = toResolve(b, evaluateSite(b, NOW));
    const gaps = t.items.filter((i) => i.group === "gaps").map((i) => i.id);
    expect(gaps).toContain("gaps:minLot");
    expect(gaps).toContain("gaps:minSub");
    const none = benchmarkBundle(1, { site: { controls: { ...CONTROLS, minSub: { value: null, source: "CB LEP cl 4.1", accepted: true, none: true } } } });
    expect(toResolve(none, evaluateSite(none, NOW)).items.filter((i) => i.field === "minSub")).toEqual([]);
  });

  it("a new site: address, zone, permissibility, purchase price and empty controls are gaps", () => {
    const b = benchmarkBundle(1, {
      site: { address: null, zone: null, permissibility: "Check", controls: { maxFSR: { value: null, source: "Not yet entered", accepted: false } } },
      inputs: { purchase: 0 },
    });
    const ids = toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.group === "gaps").map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["gaps:address", "gaps:zone", "gaps:permissibility", "gaps:purchase", "gaps:maxFSR"]));
  });

  it("researched values without a column (field_meta) and checklist items show as unconfirmed", () => {
    const meta = { zone: { source: "NSW Planning Portal", accepted: false }, checks: { "Flood planning": { source: "NSW Planning Portal", accepted: false } } };
    const b = benchmarkBundle(1, { site: { field_meta: meta } });
    const items = toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.group === "unconfirmed");
    expect(items.map((i) => i.text)).toEqual(["Zone R2 Low Density: NSW Planning Portal", "Flood planning: NSW Planning Portal"]);
    expect(items[0].href).toBe(`/sites/${ID}/full/site#site-zone`);
    expect(items[1].href).toBe(`/sites/${ID}/full/site#field-check-flood-planning`);
  });

  it("lookup and research differences link to the Research page", () => {
    const b: SiteBundle = {
      ...benchmarkBundle(1),
      planning: planningRow({ proposals: [pending("maxHt", "Max height", "9.5 m", "8.5 m"), { ...pending("zone", "Zone", "R2", "R2"), outcome: "same" }] as never }),
      researchRun: researchRow([pending("frontage", "Frontage", "15.24 m", "15 m")]),
    };
    const diffs = toResolve(b, evaluateSite(b, NOW)).groups.find((g) => g.key === "differences")!.items;
    expect(diffs.map((i) => [i.text, i.href])).toEqual([
      ["Max height: the lookup found 9.5 m, the site has 8.5 m", `/sites/${ID}/research#planning-differences`],
      ["Frontage: research found 15.24 m, the site has 15 m", `/sites/${ID}/research#differences`],
    ]);
    expect(diffs.every((i) => i.status === "Differs")).toBe(true);
  });

  it("map layers that couldn't be read, and values not on the map, are listed (never as clear)", async () => {
    const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const layers = lookup.layers.map((l) => (l.key === "flood" ? { ...l, status: "failed" as const, features: [] } : l));
    const run = planningRow({ step_planning: JSON.parse(JSON.stringify({ lookup: { ...lookup, layers }, found: interpret(layers, "2026-12-07") })) });
    const b: SiteBundle = { ...benchmarkBundle(1), planning: run };
    const gaps = toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.group === "gaps");
    const flood = gaps.find((i) => i.status === "Couldn't check")!;
    expect(flood.text).toMatch(/couldn't check, the map didn't load/);
    expect(flood.href).toBe(`/sites/${ID}/research#planning-findings`);
  });

  it("flags: a failed standard, a variation sought, a checklist issue, purchase above the RLV, not researched", () => {
    const b = benchmarkBundle(1, {
      site: {
        frontage_m: 10,
        research_status: "none",
        checks: { "Flood planning": { s: "Issue", n: "Rear of lot in flood zone" } },
        variations: { siteArea: { clause: "cl 4.6", note: "n", setBy: null, setAt: null } },
        site_area_m2: 400,
      },
      inputs: { purchase: 9_000_000 },
    });
    const flags = toResolve(b, evaluateSite(b, NOW)).groups.find((g) => g.key === "flags")!.items.map((i) => i.text);
    expect(flags.some((f) => /variation sought \(cl 4\.6\)/.test(f))).toBe(true);
    expect(flags.some((f) => /fails/.test(f) && !/variation/.test(f))).toBe(true);
    expect(flags).toContain("Flood planning: deal-breaker: Rear of lot in flood zone");
    expect(flags.some((f) => f.startsWith("Purchase price is"))).toBe(true);
    expect(flags).toContain("Address not yet researched");
  });

  it("research sales not yet confirmed and possible duplicates link to Sales", () => {
    const sales = [sale("1"), sale("2", { accepted: false, included: false, source: "claude", licensed: true }), sale("3", { address: "1 Test St, Earlwood", sold_date: "2026-06-20", price: 2_400_000 })];
    const b = benchmarkBundle(1, { sales });
    const t = toResolve(b, evaluateSite(b, NOW));
    const unconfirmed = t.items.filter((i) => i.field === "sales" && i.group === "unconfirmed");
    expect(unconfirmed.map((i) => i.text)).toEqual(["Sale 2 Test St, Earlwood $2,000,000: from research, not yet confirmed"]);
    const dups = t.groups.find((g) => g.key === "duplicates")?.items ?? [];
    expect(dups.length).toBeGreaterThan(0);
    expect(dups.every((i) => i.href === `/sites/${ID}/full/sales#sales`)).toBe(true);
  });

  it("results that can't be calculated: the engine's reasons only when no gap already explains them", () => {
    const b = benchmarkBundle(1, { site: { site_area_m2: null } });
    const r = evaluateSite(b, NOW);
    expect(r.status).toBe("incomplete");
    const t = toResolve(b, r);
    expect(t.items.some((i) => i.id === "gaps:siteArea")).toBe(true);
    expect(t.items.filter((i) => i.id.startsWith("gaps:engine:"))).toEqual([]);
    const bare = toResolve(benchmarkBundle(1), { ...evaluateSite(benchmarkBundle(1), NOW), status: "incomplete", issues: ["Something odd"] });
    expect(bare.items.filter((i) => i.id.startsWith("gaps:engine:")).map((i) => i.text)).toEqual(["Can't calculate: Something odd"]);
  });

  it("sources show their name only; one item per field, and a blank the rule pack answers says so", async () => {
    expect(shortSource("NSW Planning Portal, Land Zoning (Canterbury-Bankstown LEP 2023), 12 Dec 2026")).toBe("NSW Planning Portal");
    expect(shortSource(null)).toBe("not yet checked");
    expect(shortSource("DCP")).toBe("DCP");
    const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const run = planningRow({ step_planning: JSON.parse(JSON.stringify({ lookup, found: interpret(lookup.layers, "2026-12-07") })) });
    const b: SiteBundle = { ...benchmarkBundle(1, { site: { controls: { ...CONTROLS, maxFSR: { value: null, source: "Not yet entered", accepted: false } } } }), planning: run };
    const fsr = toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.field === "maxFSR");
    expect(fsr.map((i) => i.id)).toEqual(["gaps:maxFSR"]);
    expect(fsr[0]).toMatchObject({ text: expect.stringMatching(/rule pack has 0\.5:1: look up planning again$/), href: `/sites/${b.site.id}/research#planning` });
  });

  it("a control with a confirmed value drops its 'not on the map' item; unconfirmed keeps it, and a blank says what the rule pack has", async () => {
    const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const found = interpret(lookup.layers, "2026-12-07");
    const run = planningRow({ step_planning: JSON.parse(JSON.stringify({ lookup, found })) });
    const fsrItems = (maxFSR: { value: number | null; source: string; accepted: boolean }) => {
      const b: SiteBundle = { ...benchmarkBundle(1, { site: { controls: { ...CONTROLS, maxFSR } } }), planning: run };
      return toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.field === "maxFSR").map((i) => i.id);
    };
    // The Earlwood map has no FSR value.
    expect(fsrItems({ value: null, source: "Not yet entered", accepted: false })).toEqual(["gaps:maxFSR"]);
    expect(fsrItems({ value: 0.5, source: "Entered by hand", accepted: false })).toEqual(["unconfirmed:maxFSR", "gaps:map:maxFSR"]);
    expect(fsrItems({ value: 0.5, source: "Entered by hand", accepted: true })).toEqual([]);
    // A blank marked confirmed is still a blank.
    expect(fsrItems({ value: null, source: "Entered by hand", accepted: true })).toEqual(["gaps:maxFSR"]);
  });

  it("a control with a confirmed value drops its 'couldn't check' item too; hazards that couldn't be read stay", async () => {
    const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const layers = lookup.layers.map((l) => (l.key === "height" || l.key === "flood" ? { ...l, status: "failed" as const, features: [] } : l));
    const run = planningRow({ step_planning: JSON.parse(JSON.stringify({ lookup: { ...lookup, layers }, found: interpret(layers, "2026-12-07") })) });
    const mapItems = (maxHt: { value: number | null; source: string; accepted: boolean }) => {
      const b: SiteBundle = { ...benchmarkBundle(1, { site: { controls: { ...CONTROLS, maxHt } } }), planning: run };
      return toResolve(b, evaluateSite(b, NOW)).items.filter((i) => i.status === "Couldn't check").map((i) => i.field);
    };
    expect(mapItems({ value: 8.5, source: "Entered by hand", accepted: false })).toContain("maxHt");
    const confirmed = mapItems({ value: 8.5, source: "Entered by hand", accepted: true });
    expect(confirmed).not.toContain("maxHt");
    expect(confirmed.some((f) => f.startsWith("check:"))).toBe(true);
  });

  it("site facts (P1): unconfirmed facts listed; LMR 'walking distance needed' until the viewer's answer is recorded", async () => {
    const lookup = await lookUpPlanning(replayFetch(["neville"]), "59 Neville St, Marrickville", { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const step = JSON.parse(JSON.stringify({ lookup, found: interpret(lookup.layers, "2026-12-07", lookup.lmr?.screen ?? null) }));
    const e = (value: Json, accepted = false, authority = "cadastre") => ({ value, source: "NSW cadastre", sourceUrl: null, authority, accepted, runId: "run-p", at: AT, by: null });
    const facts = { siteType: e("rear_road"), frontages: e([]), widthAtBuildingLine: e([]), lotSizeMap: e(460, false, "map"), lmr: e("check", false, "map") };
    const b: SiteBundle = { ...benchmarkBundle(1, { site: { facts } }), planning: planningRow({ step_planning: step }) };
    const items = toResolve(b, evaluateSite(b, NOW)).items;
    expect(items.filter((i) => i.id.startsWith("unconfirmed:fact:")).map((i) => [i.text, i.href])).toEqual([
      ["Lot Size Map 460 m²: NSW cadastre", `/sites/${ID}/full/site#field-lotSizeMap`],
      ["Site type (which side is the street): NSW cadastre", `/sites/${ID}/full/site#field-siteType`],
    ]);
    const lmr = items.find((i) => i.field === "lmr")!;
    expect([lmr.status, lmr.href]).toEqual(["Couldn't check", `/sites/${ID}/full/site#field-lmr`]);
    // No Clause Application map in this LEP: not an item.
    expect(items.some((i) => i.field === "localProvisions")).toBe(false);

    const answered = { ...facts, lmr: e("outside", true, "user"), siteType: e("rear_road", true) };
    const b2: SiteBundle = { ...b, site: { ...b.site, facts: answered } };
    const items2 = toResolve(b2, evaluateSite(b2, NOW)).items;
    expect(items2.some((i) => i.field === "lmr" || i.field === "siteType")).toBe(false);
  });

  it("groups come in order and the count is the number of items", () => {
    const b: SiteBundle = {
      ...benchmarkBundle(1, { site: { frontage_accepted: false, zone: null } }),
      planning: planningRow({ proposals: [pending("maxHt", "Max height", "9.5 m", "8.5 m")] as never }),
    };
    const t = toResolve(b, evaluateSite(b, NOW));
    expect(t.groups.map((g) => g.key)).toEqual(["differences", "unconfirmed", "gaps"]);
    expect(t.count).toBe(t.groups.reduce((n, g) => n + g.items.length, 0));
  });

  it("townhouses: site area per dwelling is included, labelled for the type", () => {
    const b = townhouseBundle({ site: { controls: { sitePerDwelling: { value: 200, source: "DCP", accepted: false } } } });
    const t = toResolve(b, evaluateSite(b, NOW));
    expect(t.items.some((i) => i.id === "unconfirmed:sitePerDwelling")).toBe(true);
  });

  it("a Viewer's bundle (no runs, no licensed sales) gives only what they can see", () => {
    const b: SiteBundle = { ...benchmarkBundle(1), planning: null, researchRun: null };
    expect(toResolve(b, evaluateSite(b, NOW)).groups.find((g) => g.key === "differences")).toBeUndefined();
  });
});
