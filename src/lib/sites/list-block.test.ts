import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { siteGates } from "./gates";
import { LIST_VERSION, listBasis, listBlockCurrent, readListBlock, resultsToStore, sinceArchived } from "./list-block";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite, isCurrent } from "./results";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-20T02:00:00.000Z";
const TODAY = "2026-12-20";
const NOW = new Date(AT);

async function earlwood(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: NOW, backoffMs: 0, attempts: 1 });
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}
const store = (b: SiteBundle, opts: { archive?: boolean } = {}): SiteBundle => ({
  ...b,
  scenario: { ...b.scenario!, results: JSON.parse(JSON.stringify(resultsToStore(b, NOW, opts))) as Json },
});
const blockOf = (b: SiteBundle) => readListBlock((b.scenario!.results as Record<string, unknown>).list);

describe("the list block", () => {
  it("has the site pages' own count, first open step, recommendation and rule pack", async () => {
    const b = await earlwood();
    const r = resultsToStore(b, NOW);
    const stage = siteGates(b, evaluateSite(b, NOW), TODAY);
    expect(r.list).toMatchObject({
      version: LIST_VERSION,
      toResolve: stage.resolve.count,
      step: "site",
      pathway: { key: "dual_occ_torrens:DA", label: "Dual occupancy + Torrens (DA)" },
      packId: "CB-Area2",
    });
    expect(r.list!.toResolve).toBeGreaterThan(0);
    expect(isCurrent(r, b)).toBe(true);
  });

  it("adds nothing else to the results", async () => {
    const b = await earlwood();
    const { list, ...rest } = resultsToStore(b, NOW);
    expect(list).toBeDefined();
    expect(rest).toEqual(evaluateSite(b, NOW));
  });

  it("never holds a sale, a price or an RLV (Viewers can read it)", async () => {
    const b = await earlwood();
    const s = JSON.stringify(resultsToStore(b, NOW).list);
    for (const sale of b.sales) expect(s).not.toContain(sale.address);
    expect(s).not.toMatch(/\$|RLV/);
  });

  it("no pack or recommendation without a lookup, or for townhouses", () => {
    for (const b of [benchmarkBundle(0), townhouseBundle()]) expect(resultsToStore(b, NOW).list).toMatchObject({ pathway: null, packId: null, pack: null });
  });

  it("another version's block is ignored", () => {
    const list = resultsToStore(benchmarkBundle(0), NOW).list!;
    expect(readListBlock(list)).toEqual(list);
    expect(readListBlock({ ...list, version: 0 })).toBeNull();
    expect(readListBlock(undefined)).toBeNull();
  });
});

describe("listBlockCurrent", () => {
  it("stays current through a stage move, a waiver, a rename or sharing", async () => {
    const b = store(await earlwood());
    const moved = {
      ...b,
      site: { ...b.site, status: "prior_to_offer", gate_waivers: { "full.sales": { reason: "x" } }, name: "New", visibility: "private", updated_at: "2027-01-01T00:00:00Z" },
    };
    expect(listBlockCurrent(blockOf(b), moved, TODAY)).toBe(true);
  });

  it("goes old when anything the count reads changes", async () => {
    const b = store(await earlwood());
    const block = blockOf(b);
    const changed: [string, SiteBundle][] = [
      ["a checklist item", { ...b, site: { ...b.site, checks: { Flood: { s: "Issue" } } } }],
      ["an input", { ...b, scenario: { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), purchase: 1 } } }],
      ["a sale", { ...b, sales: [{ ...b.sales[0], updated_at: "2026-12-21T00:00:00Z" }, ...b.sales.slice(1)] }],
      ["a new lookup", { ...b, planning: { ...b.planning!, id: "r2" } }],
      ["a decided difference", { ...b, planning: { ...b.planning!, updated_at: "2026-12-21T00:00:00Z" } }],
      ["a research run", { ...b, researchRun: { id: "c", updated_at: AT } as never }],
    ];
    for (const [what, x] of changed) expect(listBlockCurrent(block, x, TODAY), what).toBe(false);
  });

  it("goes old when a rule pack reaches its recheck date", async () => {
    const b = store(await earlwood());
    expect(listBlockCurrent(blockOf(b), b, "2027-07-02")).toBe(false);
  });

  it("depends on the site's own council pack, or on all of them while none covers it", async () => {
    const b = await earlwood();
    expect(listBasis(b, "CB-Area2", TODAY)).not.toBe(listBasis(b, "CB-Area1", TODAY));
    expect(listBasis(b, null, TODAY)).not.toBe(listBasis(b, "CB-Area2", TODAY));
  });
});

describe("what came up while archived", () => {
  const archived = async () => {
    const b = await earlwood();
    return store({ ...b, site: { ...b.site, status: "not_proceeding" } }, { archive: true });
  };
  const since = (b: SiteBundle) => {
    const r = evaluateSite(b, NOW);
    return sinceArchived(b, r, siteGates(b, r, TODAY));
  };

  it("nothing straight away, and nothing without a snapshot", async () => {
    expect(since(await archived())).toBeNull();
    expect(since(store(await earlwood()))).toBeNull();
  });

  it("new To resolve items, and the figures that moved", async () => {
    const b = await archived();
    const r = since({
      ...b,
      site: { ...b.site, checks: { ...(b.site.checks as object), "Flood planning area": { s: "Issue", n: "" } } },
      scenario: { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), purchase: 2900000 } },
    })!;
    expect(r.items.map((i) => i.id)).toContain("flags:check:Flood planning area");
    expect(r.changes.some((c) => c.startsWith("Margin on cost: was "))).toBe(true);
  });

  it("a changed recommendation (a rule pack change) is named", async () => {
    const b = await archived();
    const r = evaluateSite(b, NOW);
    const stage = siteGates(b, r, TODAY);
    if (stage.evaluation?.state !== "evaluated") throw new Error("not evaluated");
    const ev = stage.evaluation;
    const other = ev.options.find((o) => o.key !== ev.ranking[0])!;
    expect(sinceArchived(b, r, { ...stage, evaluation: { ...ev, ranking: [other.key], recommended: other.key } })!.changes).toEqual([
      `Recommended pathway: was Dual occupancy + Torrens (DA), now ${other.label}`,
    ]);
  });

  it("the snapshot survives a save while archived, and goes once restored", async () => {
    const b = await archived();
    const again = store(b);
    expect(blockOf(again)!.archived).toEqual(blockOf(b)!.archived);
    expect(blockOf(store({ ...again, site: { ...again.site, status: "full" } }))!.archived).toBeUndefined();
  });
});
