import { PACKS } from "../rules/packs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { replayFetch, type FixtureName, FIXTURES } from "../planning/test-fetch";
import { ruleOf } from "../rules/packs";
import { valueOf } from "../rules/value";
import { applyEdit } from "./edit";
import { readControls, unconfirmedKeys } from "./engine-request";
import { formOf, jurisdictionOf, packForResearch, packValues } from "./pack-proposals";
import { duplexBeds, fsrOptions, fsrText, readPlanningRun, type SiteArea } from "./planning-view";
import { acceptPatch, planFill, planningProposals } from "./proposals";
import { researchProposals } from "./research-proposals";
import { sectionSummaries } from "./overview";
import { evaluateSite } from "./results";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import type { PlanningRunRow, SiteBundle } from "./types";

const AT = "2026-12-14T02:00:00.000Z";
const TODAY = "2026-12-14";

async function lookup(name: FixtureName, override = {}) {
  const l = await lookUpPlanning(replayFetch([name], override), FIXTURES[name].address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  return { l, found: interpret(l.layers, TODAY, l.lmr?.screen ?? null) };
}
const FSR_DOWN = { "EPI_Primary_Planning_Layers/MapServer/1/": () => ({ status: 502, body: "x" }) };

const blank = (product: Record<string, string> = {}): SiteBundle => {
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, site_area_accepted: false, zone: null, council: null, controls: {} };
  b.scenario = { ...b.scenario!, product: { ...(b.scenario!.product as object), ...product } };
  return b;
};
const brief = (vs: ReturnType<typeof packValues>) => Object.fromEntries(vs.map((v) => [v.control, [v.value, v.confirmed]]));

afterEach(() => vi.useRealTimers());

describe("packValues on the recorded sites", () => {
  it.each(["earlwood", "minnamorra", "bayview"] as const)("%s: Area 2, all four controls, confirmed", async (name) => {
    const { found } = await lookup(name);
    expect(brief(packValues(found, blank(), 624, TODAY))).toEqual({ minLot: [600, true], minSub: [300, true], maxFSR: [0.5, true], minFront: [15, true] });
  });

  it.each(["marrickville", "neville"] as const)("%s: FSR Map Area 8, which says nothing about a dual occupancy", async (name) => {
    const { found } = await lookup(name);
    expect(jurisdictionOf(found, null, PACKS)).toMatchObject({ pack: { id: "IW" }, fromMap: true, fsrAreas: ["Area 8"], lotSizeAreas: [] });
    expect(packValues(found, blank(), 646, TODAY)).toEqual([]);
  });

  it("gerringong: no pack", async () => {
    const { found } = await lookup("gerringong");
    expect(jurisdictionOf(found, null, PACKS)).toMatchObject({ pack: null });
    expect(packValues(found, blank(), 1014, TODAY)).toEqual([]);
  });

  it("59 Neville St semi-detached (acceptance test 4): each lot 0.8:1, about 441 m² in all", async () => {
    const { found } = await lookup("neville");
    const j = jurisdictionOf(found, null, PACKS);
    expect(j).toMatchObject({ fromMap: true, fsrAreas: ["Area 8"] });
    const rule = ruleOf("IW", "fsr_dwelling_area8");
    const lot = 551.3 / 2;
    expect(rule.status).toBe("Confirmed");
    expect(valueOf(rule, { lotArea: lot })).toBe(0.8);
    expect(Math.round(2 * lot * 0.8)).toBe(441);
    // Not on the Lot Size Map: no LEP minimum, so the street's lot pattern is the test.
    expect(found.minSub).toBeUndefined();
  });
});

describe("packForResearch (5c-2.8)", () => {
  it("Earlwood: the pack's LEP and DCP rules, and what it doesn't cover", async () => {
    const { found } = await lookup("earlwood");
    const r = packForResearch(found, blank(), 624, TODAY)!;
    expect(r.brief.id).toBe("CB-Area2");
    const by = Object.fromEntries(r.brief.rules.map((x) => [x.label, x.value]));
    expect(by).toMatchObject({ "Min frontage": "15 m", "Front setback": "6 m", "Max building depth": "25 m" });
    expect(r.brief.rules.some((x) => x.clause.includes("LEP 2023 cl 4.1A"))).toBe(true);
    expect(by).toMatchObject({ "Car spaces, dual occupancy or semi, each dwelling": "Up to 2 bedrooms: 1 space; 3 or more bedrooms: 2 spaces", "Canopy trees": expect.stringContaining("12 m") });
    expect(r.brief.notCovered).toEqual([]);
    expect(r.brief.covered).toEqual([expect.stringContaining("Ch 5.2"), expect.stringContaining("Ch 3.2"), expect.stringContaining("Ch 3.7")]);
    expect(r.brief.contributions.length).toBeGreaterThan(0);
    expect(r.gaps).toEqual([expect.stringMatching(/^Max driveway width: unconfirmed in the rule pack/)]);
  });

  it("no pack for townhouses, other zones, other councils or a lookup that failed: the LEP is researched", async () => {
    const { found } = await lookup("earlwood");
    expect(packForResearch(found, townhouseBundle(), 624, TODAY)).toBeNull();
    expect(packForResearch({ ...found, zone: { ...found.zone!, value: "R4 High Density Residential" } }, blank(), 624, TODAY)).toBeNull();
    expect(packForResearch((await lookup("gerringong")).found, blank(), 1014, TODAY)).toBeNull();
    expect(packForResearch(null, blank(), 624, TODAY)).toBeNull();
  });

  it("Inner West: lot size and frontage are listed to confirm; no subdivision gap where the pack says the map decides", async () => {
    const { found } = await lookup("marrickville");
    const gaps = packForResearch(found, blank(), 646, TODAY)!.gaps;
    expect(gaps).toContainEqual(expect.stringMatching(/^Minimum lot size: isn't in the rule pack \(IW\)/));
    expect(gaps).toContainEqual(expect.stringMatching(/^Minimum frontage: isn't in the rule pack \(IW\)/));
    expect(gaps.some((g) => g.startsWith("Minimum subdivision lot size"))).toBe(false);
  });

  it("Area 1: only the rules for the product's form; front and back leaves them to confirm", async () => {
    const { found } = await lookup("earlwood");
    const area1 = { ...found, localProvisions: { ...found.localProvisions!, value: "Area 1" } };
    const ids = (type: string) => packForResearch(area1, blank({ type }), 624, TODAY)!;
    expect(ids("Attached side-by-side").brief.rules.some((r) => /detached/i.test(r.label) && !/attached/i.test(r.label.replace(/detached/gi, "")))).toBe(false);
    expect(ids("Front & back").gaps).toContainEqual(expect.stringMatching(/^Minimum lot size:/));
  });
});

describe("what arrives confirmed", () => {
  it("strata leaves the subdivision minimum to the map; townhouses and other zones get nothing", async () => {
    const { found } = await lookup("earlwood");
    expect(packValues(found, blank({ title: "Strata" }), 624, TODAY).map((v) => v.control)).not.toContain("minSub");
    expect(packValues(found, townhouseBundle(), 624, TODAY)).toEqual([]);
    expect(packValues({ ...found, zone: { ...found.zone!, value: "R4 High Density Residential" } }, blank(), 624, TODAY)).toEqual([]);
  });

  it("Area 1: by form, and nothing for front and back", async () => {
    const { found } = await lookup("earlwood");
    const area1 = { ...found, localProvisions: { ...found.localProvisions!, value: "Area 1" } };
    const of = (type: string) => brief(packValues(area1, blank({ type }), 624, TODAY));
    expect(of("Attached side-by-side")).toEqual({ minLot: [500, true], minFront: [15, true], minSub: [250, true] });
    expect(of("Detached side-by-side")).toEqual({ minLot: [700, true], minFront: [20, true], minSub: [350, true] });
    expect(of("Front & back")).toEqual({});
    expect(formOf("Front & back")).toBeNull();
  });

  it("Inner West cl 4.4(2B): the FSR is by site area, so it's confirmed only once the area is", async () => {
    const { found } = await lookup("marrickville");
    const area2 = { ...found, areas: { ...found.areas, fsr: [{ label: "Area 2", clause: "Clause 4.4 2B (a)" }] } };
    expect(brief(packValues(area2, blank(), 440, TODAY))).toEqual({ maxFSR: [0.7, false] });
    const b = blank();
    b.site = { ...b.site, site_area_m2: 460, site_area_accepted: true };
    expect(brief(packValues(area2, b, 440, TODAY))).toEqual({ maxFSR: [0.6, true] });
    const suggested = { ...found, areas: { fsr: null, lotSize: [] } };
    expect(packValues(suggested, b, 440, TODAY).every((v) => !v.confirmed)).toBe(true);
  });
});

describe("into the site", () => {
  it("a blank site is filled, ticked and labelled; the Lot Size Map stays a fact", async () => {
    const { l, found } = await lookup("earlwood");
    const b = blank();
    const ps = planningProposals(l, found, b);
    expect(new Set(ps.map((p) => p.field)).size).toBe(ps.length); // one proposal per field
    const { patch } = planFill(b.site, ps, "run", AT, PACKS);
    const c = patch!.controls as Record<string, { value: number; source: string; accepted: boolean }>;
    expect(c.minSub).toEqual({ value: 300, source: "From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.1A(5), checked 12 Dec 2026", accepted: true });
    expect(c.maxHt.accepted).toBe(true); // the Planning Portal is the authority for its own maps (D1)
    expect((patch!.facts as Record<string, { value: unknown; accepted: boolean }>).lotSizeMap).toMatchObject({ value: 460, accepted: true });
    // Permitted by the LEP, from the pack (D3).
    expect(ps.find((p) => p.field === "permissibility")).toMatchObject({ value: "Permitted", confirmed: true, output: true });
    expect(ps.find((p) => p.field === "minSub")!.note).toMatch(/Lot Size Map shows 460 m²/);
  });

  /** 43 Prince Edward Ave as staging holds it (min lot 650 confirmed, min subdivision 460 unconfirmed). */
  function princeEdward(areaConfirmed: boolean): SiteBundle {
    const b = sized(benchmarkBundle(0));
    b.site = {
      ...b.site,
      site_area_m2: 624,
      site_area_accepted: areaConfirmed,
      frontage_m: 14.02,
      zone: "R2 Low Density Residential",
      controls: {
        minLot: { value: 650, source: "imported", accepted: true },
        minFront: { value: 15, source: "imported", accepted: true },
        maxFSR: { value: 0.5, source: "imported", accepted: true },
        maxHt: { value: 8.5, source: "imported", accepted: true },
        minSub: { value: 460, source: "NSW Planning Portal, Minimum Lot Size", accepted: false },
      },
      variations: { frontage: { clause: "cl 4.6", note: "n", setBy: null, setAt: null } },
    };
    return b;
  }

  it("43 Prince Edward Ave: nothing changes until Accept; then 600 and 300, and no false No-go", async () => {
    const { l, found } = await lookup("earlwood");
    for (const areaConfirmed of [false, true]) {
      const b = princeEdward(areaConfirmed);
      const before = evaluateSite(b, new Date(AT));
      const { patch, proposals } = planFill(b.site, planningProposals(l, found, b), "run", AT, PACKS);
      expect(patch).not.toHaveProperty("controls");
      const pending = proposals.filter((p) => p.outcome === "pending" && p.pack);
      expect(pending.map((p) => [p.field, p.current, p.display])).toEqual([
        ["minLot", "650", "600 m²"],
        ["minSub", "460", "300 m²"],
      ]);
      for (const p of pending) b.site = { ...b.site, ...acceptPatch(b.site, p, "run", AT) } as SiteBundle["site"];
      const after = evaluateSite(b, new Date(AT));
      expect(unconfirmedKeys(b)).toEqual(areaConfirmed ? [] : ["siteArea"]);
      expect([before.full!.verdict, after.full!.verdict]).toEqual([areaConfirmed ? "no-go" : "marginal", "marginal"]);
      expect(after.summary!.profit).toBe(before.summary!.profit);
    }
  });

  it("research never competes with the pack: agreeing or repeating the map proposes nothing, differing is held", async () => {
    const { found } = await lookup("earlwood");
    const b = blank();
    const packs = packValues(found, b, 624, TODAY);
    const v = (value: number) => ({ value, clause: "cl 4.1A", sourceUrl: "https://legislation.nsw.gov.au/x" });
    const out = (minSub: number, minLot: number) => ({ controls: { minSub: v(minSub), minLot: v(minLot) }, constraints: [], listing: null }) as never;
    expect(researchProposals(out(460, 600), found, b, AT, packs)).toEqual([]);
    expect(researchProposals(out(300, 600), found, b, AT, packs)).toEqual([]);
    expect(researchProposals(out(300, 650), found, b, AT, packs)).toMatchObject([{ field: "minLot", hold: true, note: expect.stringMatching(/rule pack \(600 m², Canterbury-Bankstown LEP 2023 cl 4\.1A\)/) }]);
  });
});

describe("after it's on the site", () => {
  const SOURCE = "From rule pack STATE-LMR: Housing SEPP s 168, checked 12 Dec 2026";
  const withLot = (source: string) => {
    const b = sized(benchmarkBundle(0));
    b.site = { ...b.site, controls: { ...(b.site.controls as object), minLot: { value: 450, source, accepted: true } } };
    return b;
  };

  it("reads as Unconfirmed from the recheck-by day; ticking it again records the check", () => {
    vi.useFakeTimers({ now: new Date("2027-07-01T02:00:00Z") });
    const b = withLot(SOURCE);
    expect(unconfirmedKeys(b)).toEqual([]);
    vi.setSystemTime(new Date("2027-07-02T02:00:00Z"));
    expect(readControls(b.site.controls, PACKS).minLot.accepted).toBe(false);
    expect(unconfirmedKeys(b)).toEqual(["minLot"]);
    const ticked = applyEdit(b, { controls: { minLot: { value: 450, source: SOURCE, accepted: true } } }, { userId: null, at: "2027-07-03T02:00:00Z" });
    expect(readControls(ticked.bundle.site.controls, PACKS).minLot).toEqual({ value: 450, source: `${SOURCE}, rechecked 3 Jul 2027`, accepted: true });
  });

  it("can be unticked, and changing the value by hand drops the pack's label", () => {
    const b = withLot(SOURCE);
    const un = applyEdit(b, { controls: { minLot: { value: 450, source: SOURCE, accepted: false } } });
    expect(readControls(un.bundle.site.controls, PACKS).minLot).toEqual({ value: 450, source: SOURCE, accepted: false });
    const typed = applyEdit(b, { controls: { minLot: { value: 500, source: SOURCE, accepted: false } } });
    expect(readControls(typed.bundle.site.controls, PACKS).minLot).toMatchObject({ value: 500, source: "Entered by hand" });
    const own = applyEdit(b, { controls: { minLot: { value: 500, source: "s10.7 certificate", accepted: true } } });
    expect(readControls(own.bundle.site.controls, PACKS).minLot).toEqual({ value: 500, source: "s10.7 certificate", accepted: true });
  });
});

describe("the Research page", () => {
  async function view(name: FixtureName, today = TODAY, override = {}, area?: SiteArea) {
    const { l, found } = await lookup(name, override);
    const row = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l, found })), proposals: JSON.parse(JSON.stringify(planFill(blank().site, planningProposals(l, found, blank()), "r", AT, PACKS).proposals)) } as PlanningRunRow;
    return Object.assign(readPlanningRun(row, PACKS, today, area)!, { row });
  }
  const rule = (v: Awaited<ReturnType<typeof view>>, id: string) => (v.pack!.name === null ? undefined : v.pack!.groups.flatMap((g) => g.rows).find((r) => r.id === id));

  it("shows the site's rules with clause and date, VERIFY ones as unconfirmed", async () => {
    const v = await view("neville");
    expect(v.pack).toMatchObject({ id: "IW", areas: "FSR Map Area 8" });
    expect(rule(v, "IW:fsr_dwelling_area8")).toMatchObject({ confirmed: true, clause: "Inner West LEP 2022 cl 4.4(2C)", checked: "14 Dec 2026" });
    expect(rule(v, "IW:fsr_dual_occ_2_6")).toBeUndefined(); // another FSR Map area
    expect(rule(v, "IW:pos_min")!.confirmed).toBe(false);
    expect(rule(v, "IW:hpc")!.confirmed).toBe(false);
    expect(v.findings.find((f) => f.field === "fsrArea")!.value).toBe("cl 4.4 2D, cl 4.4 2C");
  });

  it("parking and landscaping: one open list, with the spaces for the product's bedrooms (information only)", async () => {
    const v = await view("earlwood");
    const at = (beds: number | null) => {
      const p = readPlanningRun(v.row, PACKS, TODAY, undefined, beds)!.pack!;
      if (p.name === null) throw new Error("no pack");
      return p.groups;
    };
    const groups = at(duplexBeds(blank()));
    expect(groups.filter((g) => g.open).map((g) => g.title)).toEqual(["Parking and landscaping (DCP, information only)"]);
    const here = (gs: typeof groups) => gs[0].rows.filter((r) => r.here).map((r) => [r.id, r.here]);
    expect(here(groups)).toEqual([["CB-Area2:parking_spaces", "This product, 4 bedrooms each: 2 spaces per dwelling"]]);
    expect(here(at(2))[0][1]).toBe("This product, 2 bedrooms each: 1 space per dwelling");
    // Listed once, never repeated under a pathway.
    expect(groups.slice(1).flatMap((g) => g.rows).some((r) => /^CB-Area2:(parking_|driveway_|canopy_|deep_soil)/.test(r.id))).toBe(false);
    // Townhouses have another rate, which the packs don't hold.
    expect(duplexBeds(townhouseBundle())).toBeNull();
    expect(here(at(null))).toEqual([]);
    const iw = (await view("neville")).pack!;
    expect(iw.name !== null && iw.groups.some((g) => g.open)).toBe(false);
  });

  it("59 Neville St: semi-detached FSR is worked out per lot, dual occupancy on the whole site", async () => {
    const dp: SiteArea = { m2: 551.3, confirmed: true };
    const v = await view("neville", TODAY, {}, dp);
    const p = v.pack!;
    if (p.name === null) throw new Error("no pack");
    const group = (t: string) => p.groups.find((g) => g.title.startsWith(t))!.rows;
    const semi = group("Semi-detached");
    // Per lot: 275.65 m² is >250 ≤300 → 0.8. On the whole site (2C) would give 0.6, the same as the map, which would hide the mistake.
    expect(semi.filter((r) => r.here).map((r) => [r.id, r.here])).toEqual([["IW:fsr_dwelling_area8", "This site, per lot (2 equal lots of 275.65 m²): 0.8:1, about 441 m² in total"]]);
    expect(semi.some((r) => r.id === "IW:fsr_map")).toBe(false); // (2C) displaces the mapped FSR
    const dual = group("Dual occupancy + Torrens: development");
    expect(dual.filter((r) => r.here).map((r) => [r.id, r.here])).toEqual([["IW:fsr_map", "This site, whole site (551.3 m²): 0.6:1, about 331 m² in total"]]);
    expect(dual.some((r) => r.id === "IW:fsr_dwelling_area8")).toBe(false);

    const b = sized(blank());
    b.site = { ...b.site, site_area_m2: 551.3, site_area_accepted: true };
    b.planning = v.row;
    b.site.zone = "R2 Low Density Residential";
    b.site.controls = { maxFSR: { value: 0.6, source: "x", accepted: false } };
    const lines = () => fsrOptions(b, TODAY).map((o) => `${o.label}: ${fsrText(o)} — ${o.clause}`);
    expect(lines()).toEqual([
      "Dual occupancy (whole site): 0.6:1 · ~331 m² — cl 4.4(2)",
      "Semi-detached (Torrens, per lot 2 × 275.65 m²): 0.8:1 · ~441 m² — cl 4.4(2C)",
    ]);
    const overview = () => sectionSummaries(b, {}, { canReadResearch: true })[0].line;
    expect(overview()).toContain("dual occupancy (whole site) FSR 0.6:1, ~331 m² (unconfirmed) · semi-detached (per lot) FSR 0.8:1, ~441 m² · Recommended: Dual occupancy + Torrens (CDC), Marginal. ");
    expect(overview()).not.toContain("higher yield");
    // Information only: the control and the feasibility keep the dual occupancy's FSR.
    expect(readControls(b.site.controls, PACKS).maxFSR.value).toBe(0.6);
    b.site = { ...b.site, site_area_accepted: false };
    expect(fsrOptions(b, TODAY).every((o) => fsrText(o).endsWith("(unconfirmed)"))).toBe(true);
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    expect(fsrOptions(b, TODAY)).toEqual([]); // the pack covers R2 only
    b.site = { ...b.site, zone: "R2 Low Density Residential" };
    b.planning = null;
    expect(fsrOptions(b, TODAY)).toEqual([]);
    expect(overview()).not.toContain("semi-detached");
    expect(fsrOptions(townhouseBundle(), TODAY)).toEqual([]);
  });

  it("without a site area the cadastre's is used, and says it isn't confirmed", async () => {
    const v = await view("neville");
    expect(rule(v, "IW:fsr_dwelling_area8")!.here).toMatch(/per lot .*0\.8:1, about 432 m² in total\. Site area not confirmed$/);
  });

  it("state rules turn unconfirmed on their recheck day; council rules don't", async () => {
    for (const [today, confirmed] of [["2027-07-01", true], ["2027-07-02", false]] as const) {
      const v = await view("earlwood", today);
      expect(rule(v, "STATE-LRHDC:width_min")!.confirmed).toBe(confirmed);
      expect(rule(v, "STATE-LMR:fsr_max")!.confirmed).toBe(confirmed);
      expect(rule(v, "CB-Area2:parent_lot_min")!.confirmed).toBe(true);
    }
  });

  it("a control set by the pack doesn't claim to match the map", async () => {
    const v = await view("earlwood");
    expect(v.findings.find((f) => f.field === "minSub")).toMatchObject({ value: "460 m²", onSite: "pack" });
    expect(v.findings.find((f) => f.field === "maxFSR")).toMatchObject({ state: "unmapped", onSite: "pack" });
  });

  it("a suburb suggestion says so, and confirms no council rule", async () => {
    const v = await view("neville", TODAY, FSR_DOWN);
    expect(v.pack).toMatchObject({ areas: "FSR Map Area 8", note: expect.stringMatching(/unconfirmed/) });
    expect(rule(v, "IW:fsr_dwelling_area8")!.confirmed).toBe(false);
    expect(rule(v, "STATE-LMR:fsr_max")!.confirmed).toBe(true);
  });

  it("a council without a pack says so", async () => {
    expect((await view("gerringong")).pack).toMatchObject({ name: null, reason: expect.stringMatching(/No rule pack for Kiama/) });
  });
});
