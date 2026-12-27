/**
 * Test helper: the gates on every kind of site, at both stages (owner, 24 Dec
 * 2026). An item may only block a gate if it can be resolved at the gate's own
 * stage or an earlier one, and every "Go to it" lands. Recorded lookups, one
 * per rule pack; the test files split the cases so they run side by side.
 */
import { packsOf } from "@/lib/rules/versions";
import { describe, expect, it } from "vitest";
import { interpret } from "@/lib/planning/interpret";
import { lookUpPlanning } from "@/lib/planning/lookup";
import { FIXTURES, replayFetch, type FixtureName } from "@/lib/planning/test-fetch";
import { planAdopt } from "@/lib/sites/adopt";
import { blankControls, controlKeysFor } from "@/lib/sites/engine-request";
import { pathwayEvaluation } from "@/lib/sites/pathways";
import { readPlanningRun, ruleSiteOf, siteAreaOf } from "@/lib/sites/planning-view";
import { planFill, planningProposals } from "@/lib/sites/proposals";
import { benchmarkBundle, sized, townhouseBundle } from "@/lib/sites/test-bundle";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "@/lib/sites/types";
import { landing, resultsOf, split, stageOf, TODAY } from "./test-pages";

const AT = "2026-12-22T00:00:00.000Z";

export type Case = { name: string; pack: string | null; lookup: FixtureName; townhouses?: true; /** A made-up site: the recorded one, moved to CB Area 1. */ area1?: true };
export const CASES: Case[] = [
  { name: "Canterbury-Bankstown Area 1 (made up)", pack: "CB-Area1", lookup: "bayview", area1: true },
  { name: "Canterbury-Bankstown Area 2", pack: "CB-Area2", lookup: "earlwood" },
  { name: "Canterbury-Bankstown Area 2, a second site", pack: "CB-Area2", lookup: "minnamorra" },
  { name: "Inner West", pack: "IW", lookup: "marrickville" },
  { name: "Inner West, LMR", pack: "IW", lookup: "neville" },
  { name: "Randwick", pack: "RANDWICK", lookup: "maroubra" },
  { name: "no rule pack", pack: null, lookup: "gerringong" },
  { name: "townhouses", pack: null, lookup: "earlwood", townhouses: true },
];

const BLANK = { value: null, source: "Not yet entered", accepted: false };
type Values = "blank" | "accepted blank" | "looked up" | "filled";

const lookups = new Map<FixtureName, ReturnType<typeof lookUpPlanning>>();
/** The recorded lookup, read once per file. Never changed by a test: each site gets its own copy. */
function read(name: FixtureName) {
  if (!lookups.has(name)) lookups.set(name, lookUpPlanning(replayFetch([name]), FIXTURES[name].address, { now: new Date(AT), backoffMs: 0, attempts: 1 }));
  return lookups.get(name)!;
}

export async function siteFor(c: Case, mode: "quick" | "full", values: Values): Promise<SiteBundle> {
  const raw = await read(c.lookup);
  // Area 1's FSR comes from the map, which the borrowed site has none on: it takes another site's.
  const fsr = c.area1 ? (await read("marrickville")).layers.find((x) => x.key === "fsr")! : null;
  const l = fsr ? { ...raw, layers: (JSON.parse(JSON.stringify(raw.layers).replaceAll('"LAY_CLASS":"Area 2"', '"LAY_CLASS":"Area 1"')) as typeof raw.layers).map((x) => (x.key === "fsr" ? fsr : x)) } : raw;
  const b = c.townhouses ? townhouseBundle() : benchmarkBundle(0);
  const keys = controlKeysFor(b);
  b.scenario = { ...b.scenario!, mode };
  b.site = { ...b.site, status: mode === "quick" ? "screening" : "full", address: FIXTURES[c.lookup].address, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, council: null, permissibility: "Check", controls: Object.fromEntries(keys.map((k) => [k, BLANK])), field_meta: {}, facts: {} };
  const { patch } = planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, packsOf(b));
  b.site = { ...b.site, ...patch } as SiteRow;
  // "blank": the site was looked up before its pack was written, so nothing filled the controls.
  if (values === "blank") b.site.controls = Object.fromEntries(keys.map((k) => [k, BLANK]));
  if (values === "accepted blank") b.site.controls = Object.fromEntries(keys.map((k) => [k, { ...BLANK, accepted: true }]));
  if (values === "filled") b.site = { ...b.site, site_area_m2: b.site.site_area_m2 ?? 600, frontage_m: b.site.frontage_m ?? 15, controls: Object.fromEntries(keys.map((k) => [k, { value: { minLot: 500, minFront: 12, maxFSR: 0.5, maxHt: 8.5, minSub: 250, sitePerDwelling: 200 }[k], source: "LEP", accepted: true }])) };
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}

/** What the person can do on the quick screen: confirm the measurements and answer permissibility. */
export const quickDone = (b: SiteBundle): SiteBundle => ({ ...b, site: { ...b.site, site_area_m2: b.site.site_area_m2 ?? 600, frontage_m: b.site.frontage_m ?? 15, site_area_accepted: true, frontage_accepted: true, zone: b.site.zone ?? "R2", permissibility: "Permitted" } });

/** Every option of a pack, each with all its pages rendered: allow for a busy machine. */
const SLOW = 30_000;
const seen = new WeakMap<SiteBundle, ReturnType<typeof stageOf> & { lands: ReturnType<typeof landing> }>();

/** Problems with a site's links and gates; [] when all is well. */
function problems(b: SiteBundle, mode: "quick" | "full", key: "quick" | "full" | "offer" = mode): string[] {
  if (!seen.has(b)) seen.set(b, { ...stageOf(b), lands: landing(b) });
  const { resolve, gates, lands } = seen.get(b)!;
  const out: string[] = [];
  const check = (what: string, href: string | null) => {
    const why = href ? lands(href) : null;
    if (why) out.push(`${what}: ${why}`);
  };
  for (const i of resolve.items) check(i.id, i.href);
  for (const k of ["quick", "full", "offer"] as const) for (const i of gates[k].items) check(i.id, i.href);
  // The gate out of the stage the site is at: everything holding it opens at this stage or an earlier one.
  const id = b.site.id;
  const here = [`/sites/${id}/quick`, `/sites/${id}/research`, ...(mode === "full" ? [`/sites/${id}/full/`] : []), ...(key === "offer" ? [`/sites/${id}/prior`] : [])];
  for (const i of gates[key].items.filter((x) => x.state === "open")) {
    for (const href of [i.href, ...i.items.map((x) => x.href)]) if (!href || !here.some((p) => split(href).path.startsWith(p))) out.push(`${i.id} holds the ${key} gate but is fixed at ${href}`);
  }
  return out;
}

export function gateLinkSuite(cases: readonly Case[]) {
  for (const c of cases) {
    describe(c.name, () => {
      it.each([
        ["quick", "blank"], ["quick", "accepted blank"], ["quick", "looked up"], ["quick", "filled"],
        ["full", "blank"], ["full", "accepted blank"], ["full", "looked up"], ["full", "filled"],
      ] as const)("%s, controls %s: every link lands and nothing blocks what can't be fixed yet", async (mode, values) => {
        const b = await siteFor(c, mode, values);
        const ev = pathwayEvaluation(b, TODAY);
        if (!c.townhouses) {
          expect(ev?.state).toBe(c.pack ? "evaluated" : "no-pack");
          if (c.pack) expect(readPlanningRun(b.planning, packsOf(b), undefined, siteAreaOf(b.site), 4, ruleSiteOf(b))?.pack).toMatchObject({ id: c.pack });
        }
        expect(problems(b, mode)).toEqual([]);
        // At Prior to offer, everything holding Offer made is fixed there or earlier (C3).
        if (mode === "full") expect(problems(b, "full", "offer")).toEqual([]);
        // Everything the quick screen asks for is done: no planning control may hold it.
        const done = quickDone(b);
        if (mode === "quick") {
          const quick = stageOf(done).gates.quick;
          expect(quick.items.filter((i) => i.state === "open").map((i) => i.id)).toEqual([]);
          expect(quick.later.map((i) => i.field).sort()).toEqual([...blankControls(done)].sort());
        } else {
          const full = stageOf(done).gates.full.items;
          expect(full.find((i) => i.id === "full.result")!.state).toBe(blankControls(done).length || resultsOf(done).status !== "ok" ? "open" : "done");
          expect(full.find((i) => i.id === "full.result")!.items.map((i) => i.field).sort()).toEqual([...blankControls(done)].sort());
          if (!c.pack && !c.townhouses) expect(full.find((i) => i.id === "full.pathway")!.state).toBe("info");
        }
      });

      if (c.pack) {
        it("after adopting a pathway", async () => {
          const looked = quickDone(await siteFor(c, "full", "looked up"));
          // Big enough for every pack to give an option a floor area.
          const b: SiteBundle = { ...looked, site: { ...looked.site, site_area_m2: 700, frontage_m: 18 } };
          b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 2_900_000 } as Json };
          b.scenario = sized(b).scenario;
          const ev = pathwayEvaluation(b, TODAY);
          if (ev?.state !== "evaluated") throw new Error("not evaluated");
          const keys = ev.ranking.length ? ev.ranking : ev.options.map((o) => o.key);
          const plans = keys.map((k) => planAdopt(b, ev, k, "Test", { userId: "u1", at: AT })).filter((p) => p !== null);
          expect(plans.length).toBeGreaterThan(0);
          for (const p of plans) {
            expect(problems({ ...p.bundle, scenario: { ...p.bundle.scenario!, mode: "quick" } }, "quick")).toEqual([]);
            // One site, two gates: its pages are rendered once.
            const full: SiteBundle = { ...p.bundle, scenario: { ...p.bundle.scenario!, mode: "full" } };
            expect(problems(full, "full")).toEqual([]);
            expect(problems(full, "full", "offer")).toEqual([]);
          }
        }, SLOW);
      }
    });
  }
}
