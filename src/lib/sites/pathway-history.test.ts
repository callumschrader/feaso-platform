import { PACKS } from "../rules/packs";
import { beforeAll, describe, expect, it } from "vitest";
import type { PathwayEvaluation } from "../pathways/types";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { adoptionView, planAdopt } from "./adopt";
import { basisOf, causesOf, changedBecause, historyLines, planHistory, RULES_CAUSE, type HistoryPlan } from "./pathway-history";
import { pathwayDrift, pathwayEvaluation, pathwayInputs } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle } from "./test-bundle";
import type { Json, PathwayHistoryRow, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-27T02:00:00.000Z";
const TODAY = "2026-12-27";
type Done = Extract<PathwayEvaluation, { state: "evaluated" }>;
const evalOf = (b: SiteBundle) => pathwayEvaluation(b, TODAY) as Done;
/** As the database gives it back: plain JSON. */
const row = (p: HistoryPlan, id = `h${p.seq}`): PathwayHistoryRow => JSON.parse(JSON.stringify({ id, created_at: AT, ...p }));
const record = (b: SiteBundle): SiteBundle => {
  const p = planHistory(b, evalOf(b), TODAY);
  return p ? { ...b, pathwayHistory: [row(p), ...b.pathwayHistory!] } : b;
};
const withInputs = (b: SiteBundle, inputs: object, site: Partial<SiteRow> = {}): SiteBundle => ({ ...b, site: { ...b.site, ...site }, scenario: { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), ...inputs } as Json } });

let start: SiteBundle;
beforeAll(async () => {
  const l = await lookUpPlanning(replayFetch(["neville"]), FIXTURES.neville.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0, { inputs: { gfaEach: 156, buildRate: 4200, priceOverride: 2_900_000 } });
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  b.scenario = { ...b.scenario!, sale_price: { choice: "typed", price: 2_900_000, gfa: 156, reason: "Agent", by: "u0", at: AT, history: [] } };
  start = { ...b, pathwayHistory: [] };
});

/** A site area that takes the recorded recommendation out of first place. */
function smaller(b: SiteBundle): SiteBundle {
  const was = evalOf(b).ranking[0];
  for (let a = Number(b.site.site_area_m2); a > 150; a -= 10) {
    const x = { ...b, site: { ...b.site, site_area_m2: a } };
    const ev = evalOf(x);
    if (ev.ranking.length && ev.ranking[0] !== was && !ev.close.includes(was)) return x;
  }
  throw new Error("no area changes the recommendation");
}

describe("recording", () => {
  it("the first time is the starting point, with nothing to explain, and then nothing until it changes", () => {
    const b = record(start);
    expect(b.pathwayHistory).toHaveLength(1);
    expect(b.pathwayHistory![0]).toMatchObject({ seq: 1, previous: null, recommended: evalOf(start).ranking[0] });
    expect(historyLines(b)[0]).toMatchObject({ first: true, because: "" });
    expect(planHistory(b, evalOf(b), TODAY)).toBeNull();
    expect(changedBecause(b, evalOf(b).ranking[0])).toBeNull();
  });

  it("names the one input that moved it, before and after, with both options' RLVs", () => {
    const b = record(start);
    const area = Number(b.site.site_area_m2);
    // The marketing change is real, but isn't what moved it.
    const next = record(withInputs(smaller(b), { marketing: 26_000 }));
    expect(next.pathwayHistory).toHaveLength(2);
    const h = next.pathwayHistory![0];
    expect(h).toMatchObject({ seq: 2, previous: evalOf(start).ranking[0], recommended: evalOf(next).ranking[0] });
    const causes = (h.detail as unknown as HistoryPlan["detail"]).causes;
    expect(causes.map((c) => c.field)).toEqual(["area"]);
    expect(causes[0]).toMatchObject({ label: "Site area", alone: true, from: expect.stringContaining(`${area} m²`), to: expect.stringContaining(`${next.site.site_area_m2} m²`) });
    const line = changedBecause(next, h.recommended)!;
    expect(line.text).toMatch(/^Recommendation changed from .+ to .+ because site area .+ m² .*→ .+ m²/);
    expect(line.rlv).toMatch(/unconfirmed: .+→.+; .+→/);
  });

  it("within 2% isn't a change, and slow drift is measured from the last recorded recommendation", () => {
    const b = record(start);
    const ev = evalOf(b);
    const [first, second] = ev.ranking;
    const swapped: Done = { ...ev, ranking: [second, first, ...ev.ranking.slice(2)], close: [second, first] };
    expect(planHistory(b, swapped, TODAY)).toBeNull();
    // Step by step, with nothing recorded on the way: the row covers the whole move.
    const moved = smaller(b);
    const step = { ...b, site: { ...b.site, site_area_m2: Math.round((Number(b.site.site_area_m2) + Number(moved.site.site_area_m2)) / 2) } };
    expect(record(record(step)).pathwayHistory!.length).toBeLessThanOrEqual(2);
    const p = planHistory(moved, evalOf(moved), TODAY)!;
    expect(p.detail.causes[0].from).toContain(String(start.site.site_area_m2));
  });

  it("nothing is recorded when nothing ranks, or for a Viewer", () => {
    expect(planHistory(start, { ...evalOf(start), ranking: [], recommended: null }, TODAY)).toBeNull();
    expect(planHistory({ ...start, limited: true }, evalOf(start), TODAY)).toBeNull();
    expect(planHistory({ ...start, pathwayHistory: undefined }, evalOf(start), TODAY)).toBeNull();
  });
});

describe("causes", () => {
  it("when the recorded inputs no longer give the recorded answer, the rules moved it", () => {
    const x = pathwayInputs(start)!;
    const basis = basisOf(x, evalOf(start));
    expect(causesOf(basis, basis, "kdr:DA", PACKS, TODAY)).toEqual([RULES_CAUSE]);
  });

  it("inputs that only matter together are named together, without the ones that don't matter", () => {
    const before = basisOf(pathwayInputs(start)!, evalOf(start));
    const was = evalOf(start).ranking[0];
    // A dearer build and a lower price both close the gap; at these figures neither is enough by itself.
    const site = (rate: number, price: number): SiteBundle => {
      const b = withInputs(start, { buildRate: rate, priceOverride: price, marketing: 26_000 });
      return { ...b, scenario: { ...b.scenario!, sale_price: { choice: "typed", price, gfa: 156, reason: "Agent", by: "u0", at: AT, history: [] } } };
    };
    const both = site(5000, 1_700_000);
    const c = causesOf(before, basisOf(pathwayInputs(both)!, evalOf(both)), was, PACKS, TODAY);
    expect(c.map((x) => [x.label, x.alone]).sort()).toEqual([["Build rate", false], ["Sale price", false]]);
  });

  it("the stored inputs hold no sales and survive a trip through JSON", () => {
    const b = { ...start, scenario: { ...start.scenario!, inputs: { ...(start.scenario!.inputs as object), priceOverride: 0 } as Json, sale_price: null } };
    const text = JSON.stringify(basisOf(pathwayInputs(b)!, evalOf(b)));
    expect(JSON.parse(text).money.core.comps).toEqual([]);
    for (const s of b.sales) expect(text).not.toContain(s.address);
    const basis = JSON.parse(text);
    expect(causesOf(basis, basis, evalOf(b).ranking[0] ?? "none", PACKS, TODAY)).toEqual([RULES_CAUSE]); // nothing differs, so no input is ever blamed
  });
});

describe("an adopted pathway", () => {
  it("stays adopted, and the warning says why the recommendation changed", () => {
    const first = record(start);
    const ev = evalOf(first);
    const adopted = planAdopt(first, ev, ev.ranking[0], null, { userId: "u", at: AT })!.bundle;
    const now = record(smaller(adopted));
    const after = evalOf(now);
    expect(now.scenario!.dev_pathway).toBe(adopted.scenario!.dev_pathway);
    const drift = pathwayDrift(now, after)!;
    if (after.ranking.includes(ev.ranking[0])) expect(drift).toMatch(/^The recommendation has changed since .+: now .+\. Recommendation changed from .+ because /);
    else expect(drift).toMatch(/no longer passes/);
    expect(adoptionView(now, after, { editable: false })!.changed!.text).toMatch(/because /);
  });
});
