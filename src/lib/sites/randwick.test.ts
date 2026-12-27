/** The Randwick pack and the major road check through the app's own path: a recorded lookup into a site, then the evaluator, adoption and To resolve. */
import { PACKS } from "../rules/packs";
import { beforeAll, describe, expect, it } from "vitest";
import { levyCost } from "../pathways/evaluate";
import type { PathwayEvaluation } from "../pathways/types";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch, type FixtureName } from "../planning/test-fetch";
import { planAdopt, planUndo } from "./adopt";
import { packForResearch, packValues } from "./pack-proposals";
import { councilChecks, levyDrift, openMeasures, pathwayDrift, pathwayEvaluation, pathwayInputs } from "./pathways";
import { fsrOptions, readPlanningRun, ruleSiteOf, siteAreaOf } from "./planning-view";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle, sized } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-20T02:00:00.000Z";
const TODAY = "2026-12-20";
const looked: Partial<Record<FixtureName, Awaited<ReturnType<typeof lookUpPlanning>>>> = {};
beforeAll(async () => {
  for (const n of ["maroubra", "bayview"] as const) looked[n] = await lookUpPlanning(replayFetch([n]), FIXTURES[n].address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
});

/** The recorded lookup on a site of the given size (a person's own confirmed measurements). */
function site(area: number, frontage: number, opts: { type?: string; lookup?: FixtureName; inputs?: Record<string, unknown> } = {}): SiteBundle {
  const name = opts.lookup ?? "maroubra";
  const l = looked[name]!;
  const b = sized(benchmarkBundle(0, { inputs: { priceOverride: 3_000_000, gfaEach: 170, ...opts.inputs } }));
  b.site = { ...b.site, address: FIXTURES[name].address, site_area_m2: area, frontage_m: frontage, zone: null, council: null, controls: {} };
  if (opts.type) b.scenario = { ...b.scenario!, product: { ...(b.scenario!.product as object), type: opts.type } as Json };
  const { patch, proposals } = planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS);
  b.site = { ...b.site, ...patch, facts: {} } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: JSON.parse(JSON.stringify(proposals)) } as PlanningRunRow;
  return b;
}
type Done = Extract<PathwayEvaluation, { state: "evaluated" }>;
const ev = (b: SiteBundle) => {
  const e = pathwayEvaluation(b, TODAY)!;
  if (e.state !== "evaluated") throw new Error(e.reason);
  return e as Done;
};
const opt = (b: SiteBundle, key: string) => ev(b).options.find((o) => o.key === key)!;
const test = (b: SiteBundle, key: string, id: string) => opt(b, key).tests.find((t) => t.id === id);
const DUAL = "dual_occ_torrens:DA";
const SEMI = "semi_torrens:DA";

describe("Randwick, R2", () => {
  it("600 m²: semis get 195 m² each, an attached dual occupancy 180 (the extract's worked comparison)", () => {
    const b = site(600, 15.5);
    expect([opt(b, SEMI).gfa, opt(b, DUAL).gfa]).toEqual([[195, 195], [180, 180]]);
    expect(test(b, SEMI, "permission")!.result).toBe("pass");
    expect(test(b, DUAL, "permission")!.result).toBe("pass");
  });

  it("cl 4.1C's 550 m² is tested whatever FSR applies: cl 4.6 within 10%, No-go beyond", () => {
    expect(test(site(550, 15.5), DUAL, "parent_lot_min")!.result).toBe("pass");
    const near = site(520, 15.5);
    expect(test(near, DUAL, "parent_lot_min")).toMatchObject({ result: "variation", kind: "standard" });
    expect(opt(near, DUAL)).toMatchObject({ state: "marginal", variation: true });
    // Under 550 the mapped 0.5:1 stands in, never confirmed.
    expect(opt(near, DUAL).gfa).toEqual([130, 130]);
    expect(test(near, DUAL, "floor_area")).toMatchObject({ result: "unconfirmed", detail: expect.stringContaining("0.5:1") });
    expect(test(site(495, 15.5), DUAL, "parent_lot_min")!.result).toBe("variation");
    const small = site(494, 15.5);
    expect(opt(small, DUAL)).toMatchObject({ state: "no-go" });
    expect(opt(small, DUAL).binding.map((t) => t.id)).toEqual(["parent_lot_min", "lot_min"]); // each 247 m² lot misses 275 by more than 10% too
    expect(ev(small).ranking).not.toContain(DUAL);
  });

  it("a new semi lot under 275 m²: no FSR, and the Lot Size Map's minimum is missed", () => {
    const b = site(540, 15.5);
    expect(opt(b, SEMI).gfa).toEqual([]);
    expect(test(b, SEMI, "lot_min")!.result).toBe("variation");
    expect(test(b, SEMI, "floor_area")).toMatchObject({ result: "unconfirmed", detail: "Not known" });
  });

  it("detached: prohibited by the LEP, possible under s 166, never confirmed; semi unaffected", () => {
    const b = site(620, 18.5, { type: "Detached side-by-side" });
    expect(test(b, DUAL, "permission")).toMatchObject({ result: "unconfirmed", detail: expect.stringMatching(/^Prohibited by the LEP, possible under Housing SEPP s 166 – Unconfirmed \(exclusions not all checked: .*pipeline.*Schedule 12/) });
    expect([opt(b, DUAL).state, opt(b, DUAL).rules.permission]).toEqual(["marginal", expect.objectContaining({ confirmed: false })]);
    expect(test(b, SEMI, "permission")!.result).toBe("pass");
    const x = pathwayInputs(b)!;
    expect(x.site.form).toBe("detached");
    // Front and back could be either, so it isn't confirmed.
    expect(test(site(620, 18.5, { type: "Front & back" }), DUAL, "permission")!.result).toBe("unconfirmed");
  });

  it("the front setback's 6 m is unconfirmed and the CDC uses the council's 550 and 275 m² minimums", () => {
    const b = site(600, 15.5);
    expect(test(b, "dual_occ_torrens:CDC", "parent_lot_min")!.limit).toBe(550);
    expect(test(b, "dual_occ_torrens:CDC", "torrens_lot_min")!.limit).toBe(275);
  });

  it("setbacks that cap the floor area leave it unconfirmed", () => {
    const b = site(600, 30); // 20 m deep: 2 × (30 − 3.65) × (20 − 6 − 5)
    const t = test(b, DUAL, "floor_area")!;
    expect(t.note ?? "").not.toMatch(/Limited by setbacks/); // 474 m² is still over the 360 allowed
    const shallow = site(600, 40); // 15 m deep: 2 × 36.35 × 5.25 = 381, and 390 for semis
    expect(test(shallow, SEMI, "floor_area")).toMatchObject({ result: "unconfirmed", note: expect.stringMatching(/Limited by setbacks/) });
  });

  it("fills the pack's controls, and leaves the Lot Size Map's minimum to the map", () => {
    const l = looked.maroubra!;
    const found = interpret(l.layers, TODAY, null);
    const vals = (b: SiteBundle) => Object.fromEntries(packValues(found, b, null, TODAY).map((v) => [v.control, v.value]));
    expect(vals(site(570, 16))).toEqual({ minLot: 550, maxFSR: 0.65, minFront: 15 });
    expect(vals(site(520, 16))).toEqual({ minLot: 550, minFront: 15 });
    const brief = packForResearch(found, site(570, 16), null, TODAY)!.brief;
    expect(brief.covered).toHaveLength(4);
    expect(brief.contributions[0]).toMatchObject({ levy: expect.stringContaining("1%") });
  });

  it("the Research page: FSR by pathway, the worked-out setback, and both permissibility answers", () => {
    const b = site(600, 15.5);
    expect(fsrOptions(b, TODAY).map((o) => [o.pathway, o.fsr, o.gfa])).toEqual([["dual_occ_torrens", 0.6, 360], ["semi_torrens", 0.65, 390]]);
    expect(fsrOptions(site(620, 18.5, { type: "Detached side-by-side" }), TODAY)[0]).toMatchObject({ fsr: 0.5, confirmed: false });
    const p = readPlanningRun(b.planning, PACKS, TODAY, siteAreaOf(b.site), 4, ruleSiteOf(b))!.pack!;
    if (p.name === null) throw new Error(p.reason);
    const rows = p.groups.flatMap((g) => g.rows);
    const row = (id: string) => rows.find((r) => r.id === `RANDWICK:${id}`)!;
    expect(row("setback_side").here).toBe("This site: 1.83 m with a 7 m wall (15.5 m frontage)");
    expect(row("setback_front").confirmed).toBe(false);
    expect(row("permission:dual_occ_torrens")).toMatchObject({ text: "Permitted", confirmed: true });
    expect(row("permission:dual_occ_torrens:detached")).toMatchObject({ text: "Prohibited by the LEP, possible under Housing SEPP s 166", confirmed: false });
    expect(p.groups.filter((g) => /information only/.test(g.title))).toHaveLength(2);
  });
});

describe("contributions as a percentage of cost", () => {
  it("1% of each option's building cost with GST, plus $13,000; a house pays the levy only", () => {
    const b = site(600, 15.5);
    const core = pathwayInputs(b)!.money.core!;
    const o = opt(b, SEMI);
    // By hand: (390 m² × rate + external + extras), preliminaries, demolition, then GST.
    const build = ((390 * core.buildRate + core.external + core.extras) * (1 + core.prelims / 100) + core.demo) * 1.1;
    expect(o.levy!.cost).toBeCloseTo(build, 4);
    expect(o.contributions).toBe(13000 + Math.round(build / 100));
    const house = opt(b, "kdr:DA");
    expect(house.contributions).toBe(house.levy!.amount);
    expect(house.gfa).toEqual([390]); // the existing-lot table: the same floor area, so the same levy
    expect(house.levy!.amount).toBe(o.levy!.amount);
    expect(ev(b).assumptions.join(" ")).toMatch(/\$13,000 for the additional dwelling, plus a levy for every option/);
  });

  it("leaves contingency and consultants out of the cost", () => {
    const core = pathwayInputs(site(600, 15.5))!.money.core!;
    expect(levyCost({ ...core, cont: 20, architect: 999_999, engineers: 999_999 })).toBe(levyCost(core));
  });

  it("adopting saves the dollars; a later cost change is flagged until it's put right, and a person's own figure never is", () => {
    const b = site(600, 15.5);
    const adopted = planAdopt(b, ev(b), SEMI, null, { userId: null, at: AT })!.bundle;
    const inputs = adopted.scenario!.inputs as Record<string, number>;
    expect(inputs.contrib).toBe(opt(b, SEMI).contributions);
    expect([levyDrift(adopted), pathwayDrift(adopted, ev(adopted))]).toEqual([null, null]);
    const change = (v: Record<string, number>): SiteBundle => ({ ...adopted, scenario: { ...adopted.scenario!, inputs: { ...inputs, ...v } as Json } });
    const dearer = change({ buildRate: inputs.buildRate + 1000 });
    const d = levyDrift(dearer)!;
    expect(d.now).toBeGreaterThan(d.was);
    expect(toResolve(dearer, null).items.find((i) => i.id === "flags:contrib")).toMatchObject({ field: "contrib", status: "Flag", href: expect.stringContaining("/full/costs#cost-contrib") });
    expect(levyDrift(change({ buildRate: inputs.buildRate + 1000, contrib: d.now }))).toBeNull();
    expect((planUndo(adopted)!.bundle.scenario!.inputs as Record<string, unknown>).contrib).toEqual((b.scenario!.inputs as Record<string, unknown>).contrib);
  });
});

describe("before an offer", () => {
  it("asks for the neighbours' front setbacks until the checklist item is settled", () => {
    const b = site(600, 15.5);
    const item = () => toResolve(b, null).items.find((i) => i.id.startsWith("unconfirmed:measure:"));
    expect(item()).toMatchObject({ short: "Measure the neighbours' front setbacks (Randwick uses their average)", status: "Unconfirmed", href: expect.stringContaining("#field-check-front-side-and-rear-setbacks") });
    expect(councilChecks(b)!.checks).toHaveLength(6);
    const mark = (s: string) => (b.site = { ...b.site, checks: { "Front, side and rear setbacks": { s, n: "6.8 and 7.2 m" } } });
    mark("Needs review");
    expect(openMeasures(b)).toHaveLength(1);
    mark("Clear / complies");
    expect([openMeasures(b), item()]).toEqual([[], undefined]);
    expect(councilChecks(b)!.checks).toHaveLength(5);
  });

  it("nothing for other councils, or without a lookup", () => {
    const cb = site(848, 15.4, { lookup: "bayview" });
    expect([openMeasures(cb), councilChecks(cb)]).toEqual([[], null]);
    expect(councilChecks({ ...site(600, 15.5), planning: null })).toBeNull();
  });
});

describe("44 Bayview Ave: a major road", () => {
  it("shows 9 m and the section to confirm; the floor area is the FSR's, as before", () => {
    const b = site(848, 15.4, { lookup: "bayview" });
    expect([opt(b, DUAL).gfa, opt(b, DUAL).checks[0]]).toEqual([[212, 212], expect.stringMatching(/Bayview Ave is on the council's major road list: 9 m/)]);
    const p = readPlanningRun(b.planning, PACKS, TODAY, siteAreaOf(b.site), 4, ruleSiteOf(b))!.pack!;
    const row = p.name === null ? null : p.groups.flatMap((g) => g.rows).find((r) => r.id === "CB-Area2:setback_front");
    expect(row?.here).toMatch(/Confirm the street section/);
    // The state's code has its own setbacks.
    expect(opt(b, "dual_occ_torrens:CDC").checks.join(" ")).not.toMatch(/major road/);
  });

  it("on a shallow site the 9 m caps the floor area, unconfirmed", () => {
    const b = site(600, 40, { lookup: "bayview" }); // the recorded width is 7.71 m, so use the frontage
    const x = pathwayInputs(b)!;
    expect(x.site.roads?.primary).toEqual(["BAYVIEW AVE"]);
    b.site = { ...b.site, facts: {} };
    // 15 m deep less 9 and 6 m leaves nothing to build on.
    expect(opt(b, DUAL).gfa).toEqual([0, 0]);
    expect(test(b, DUAL, "floor_area")).toMatchObject({ result: "unconfirmed", note: expect.stringMatching(/Bayview Ave/) });
  });
});
