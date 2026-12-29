import { beforeAll, describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { packById, PACKS } from "../rules/packs";
import type { Contribution, RulePack } from "../rules/types";
import { packIssues } from "../rules/validate";
import { contributionFlags, suggestedItems } from "./contributions";
import { missingPlansHere, planAnswer, siteSuburb, suburbOfAddress } from "./contributions-plan";
import { MISSING_PLAN_ITEM, withCheckLater } from "./check-later";
import { siteGates } from "./gates";
import { offerConditions } from "./offer-conditions";
import { siteImpact, sortImpacts, withPacks } from "./pack-impact";
import { contributionsPlanOf, levyDrift, pathwayEvaluation } from "./pathways";
import { packChanges, planFill, planningProposals } from "./proposals";
import { evaluateSite, requestHash } from "./results";
import { buildEngineRequest } from "./engine-request";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import { CONTRIBUTIONS_PLAN_ITEM } from "./to-resolve";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-29T02:00:00.000Z";
const NOW = new Date(AT);
const TODAY = "2026-12-29";
const ID = "CB-Area2";
const PLAN = "gaps:contributions:plan";
let site: SiteBundle;

beforeAll(async () => {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: NOW, backoffMs: 0, attempts: 1 });
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, zone: null, council: null, controls: {} };
  const found = interpret(l.layers, TODAY, l.lmr?.screen ?? null);
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, found, b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l, found })), proposals: [] } as PlanningRunRow;
  site = b;
});

const next = (change: (p: RulePack) => void): RulePack => {
  const p = structuredClone(packById(ID)!);
  p.version += 1;
  change(p);
  expect(packIssues(p, PACKS.map((x) => x.id))).toEqual([]);
  return p;
};
const levy = (id: string, name: string, amount: number, suburbs: string[], part?: true): Contribution => ({ id, label: `Contribution, ${name}`, area: { name, suburbs, ...(part ? { part } : {}) }, perAdditionalDwelling: amount, status: "Confirmed", checked: TODAY, note: "Plan 2026 cl 1" });
const HPC = () => packById(ID)!.contributions.filter((c) => c.id === "hpc");
const TWO = () => next((p) => (p.contributions = [levy("levy", "Old Area", 21_000, ["Earlwood"]), levy("levy_2", "Town Centre", 34_000, ["Earlwood"], true), ...HPC()]));
const on = (p: RulePack) => withPacks(site, [p]);
const items = (b: SiteBundle) => siteGates(b, evaluateSite(b, NOW), TODAY).resolve.items.map((i) => i.id);
const council = (b: SiteBundle) => suggestedItems(b, TODAY).filter((i) => i.id !== "hpc");
const answer = (b: SiteBundle, plan: string) => {
  const r = planAnswer(b, contributionsPlanOf(b), { plan, date: TODAY }, { userId: "u1", at: AT, today: TODAY });
  if (!r.ok) throw new Error(r.errors.join());
  return r.bundle;
};

describe("the site's suburb", () => {
  it("is what follows the street type in the official address, word by word", () => {
    expect(["43 PRINCE EDWARD AVENUE EARLWOOD", "1 BONDI ROAD NORTH BONDI", "6 AVENUE ROAD MOSMAN", "12A THE GRANGE KINGSFORD", null].map((a) => suburbOfAddress(a))).toEqual(["Earlwood", "North Bondi", "Mosman", null, null]);
  });
  it("a suburb read from the boundaries wins; the typed address is never used", () => {
    expect(siteSuburb(site)).toBe("Earlwood");
    const step = site.planning!.step_planning as { lookup: object };
    expect(siteSuburb({ planning: { ...site.planning!, step_planning: { lookup: { ...step.lookup, suburb: "Clemton Park" } } as Json } })).toBe("Clemton Park");
    expect(siteSuburb({ planning: null })).toBeNull();
  });
});

describe("two contributions plans may apply", () => {
  it("the dearer one is used and said to be, and only the Offer made gate waits for it", () => {
    const b = on(TWO());
    expect(council(b)).toMatchObject([{ amount: 34_000, status: "VERIFY", note: expect.stringMatching(/^The dearer of Old Area and Town Centre/) }]);
    const ev = pathwayEvaluation(b, TODAY);
    if (ev?.state !== "evaluated") throw new Error("not evaluated");
    expect(ev.options.find((o) => o.pathway === "dual_occ")!.contributions).toBe(34_000 + 13_000);
    expect(ev.assumptions.join(" ")).toMatch(/the dearer of Old Area and Town Centre/);
    expect(items(b)).toContain(PLAN);
    expect(PLAN).toBe(CONTRIBUTIONS_PLAN_ITEM);
    const { gates } = siteGates(b, evaluateSite(b, NOW), TODAY);
    const holds = (k: "quick" | "full" | "offer") => gates[k].items.filter((i) => i.items.some((x) => x.id === PLAN)).map((i) => i.id);
    expect([holds("quick"), holds("full"), holds("offer")]).toEqual([[], [], ["offer.contributions"]]);
  });
  it("a person's answer settles it, and a list saved from the other plan is flagged", () => {
    const b = on(TWO());
    const dearer = council(b);
    const done = answer(b, "area:Old Area");
    expect(items(done)).not.toContain(PLAN);
    expect(council(done)).toMatchObject([{ amount: 21_000, status: "Confirmed" }]);
    const listed: SiteBundle = { ...done, scenario: { ...done.scenario!, inputs: { ...(done.scenario!.inputs as object), contrib: 34_000 } as Json, contributions: { items: dearer.map(({ id, label, amount, basis, source, sourceUrl, checked }) => ({ id, label, amount, basis, source, sourceUrl, checked })), by: null, at: null } as Json } };
    expect(contributionFlags(listed).map((f) => f.kind)).toContain("plan");
    expect(contributionFlags({ ...listed, site: b.site }).map((f) => f.kind)).not.toContain("plan");
    // The engine request never reads the answer.
    expect(requestHash(buildEngineRequest(done))).toBe(requestHash(buildEngineRequest(site)));
  });
  it("needs a plan from the list and a day that isn't in the future", () => {
    const b = on(TWO());
    for (const raw of [{ plan: "area:Nowhere", date: TODAY }, { plan: "area:Old Area", date: "2027-01-01" }, {}]) expect(planAnswer(b, contributionsPlanOf(b), raw, { userId: "u1", at: AT, today: TODAY }).ok).toBe(false);
  });
});

it("on land under a plan the pack doesn't hold, the council's amount is left out and the State's stays", () => {
  const b = on(next((p) => (p.otherPlans = [{ title: "Harbour Plan 2020", land: null, suburbs: ["Earlwood"], url: null }])));
  expect(items(b)).toContain(PLAN);
  const done = answer(b, "other:Harbour Plan 2020");
  expect(council(done)).toEqual([]);
  expect(suggestedItems(done, TODAY).map((i) => i.id)).toEqual(["hpc"]);
  expect(levyDrift(done)).toBeNull();
  expect(items(done)).not.toContain(PLAN);
});

describe("a plan the council's rules expected but don't hold", () => {
  const missing = (over: object = {}) => on(next((p) => (p.otherPlans = [{ title: "Harbour Plan 2020", land: null, suburbs: ["Earlwood"], part: true, url: null, missing: true, ...over }])));
  const verdict = (b: SiteBundle) => evaluateSite(b, NOW).standards?.find((t) => t.id === "contributionsPlan")?.status;
  const later = (b: SiteBundle): SiteBundle => {
    const { resolve } = siteGates(b, evaluateSite(b, NOW), TODAY);
    const item = resolve.items.find((i) => i.id === MISSING_PLAN_ITEM)!;
    return { ...b, site: { ...b.site, check_later: withCheckLater(b, resolve.checkLater, item, { by: "u1", at: AT }) as unknown as Json } };
  };
  it("leaves its contributions unconfirmed, and only the Offer made gate waits", () => {
    const b = missing();
    expect(items(b)).toContain(MISSING_PLAN_ITEM);
    expect(items(b)).not.toContain(PLAN);
    expect(buildEngineRequest(b).site.assumed).toEqual(["contributions"]);
    const { gates } = siteGates(b, evaluateSite(b, NOW), TODAY);
    const holds = (k: "quick" | "full" | "offer") => gates[k].items.filter((i) => i.items.some((x) => x.id === MISSING_PLAN_ITEM)).map((i) => i.id);
    expect([holds("quick"), holds("full"), holds("offer")]).toEqual([[], [], ["offer.contributions"]]);
  });
  it("the request is the same without the lookup, as the Sites list builds it", () => {
    const b = missing();
    expect(requestHash(buildEngineRequest({ ...b, planning: null }))).toBe(requestHash(buildEngineRequest(b)));
  });
  it("can be put on the Check later list, where it stays unconfirmed and is a condition of the offer", () => {
    const b = missing();
    const kept = later(b);
    const { resolve, evaluation, gates } = siteGates(kept, evaluateSite(kept, NOW), TODAY);
    expect(resolve.items.map((i) => i.id)).not.toContain(MISSING_PLAN_ITEM);
    expect(resolve.checkLater.map((i) => i.id)).toContain(MISSING_PLAN_ITEM);
    expect(requestHash(buildEngineRequest(kept))).toBe(requestHash(buildEngineRequest(b)));
    expect(offerConditions(kept, resolve, evaluation, TODAY).find((c) => c.covers.includes(MISSING_PLAN_ITEM))).toMatchObject({ include: true, text: expect.stringMatching(/^Subject to confirming: contributions/) });
    expect(gates.offer.items.find((i) => i.id === "offer.contributions")).toMatchObject({ state: "open" });
  });
  it("a person's answer settles it, even where the boundaries and the address name different suburbs", () => {
    const b = missing();
    const done = answer(b, "pack");
    expect(items(done)).not.toContain(MISSING_PLAN_ITEM);
    expect(requestHash(buildEngineRequest(done))).toBe(requestHash(buildEngineRequest(site)));
    const facts = done.site.facts as { contributionsArea: { value: object } };
    const beside = { ...done, site: { ...done.site, facts: { ...facts, contributionsArea: { ...facts.contributionsArea, value: { plan: "pack", suburb: "Clemton Park" } } } as unknown as Json } };
    expect(missingPlansHere(beside)).toEqual([]);
    // Matched to another place since: the answer was for the old one.
    const meta = beside.site.field_meta as { location: object };
    const moved = { ...beside, site: { ...beside.site, field_meta: { ...meta, location: { ...meta.location, at: "2026-12-30T00:00:00.000Z" } } as unknown as Json } };
    expect(missingPlansHere(moved)).toEqual(["Harbour Plan 2020"]);
  });
  it("means nothing elsewhere: another suburb, another zone, or a plan a person has placed", () => {
    for (const over of [{ suburbs: ["Kiama"] }, { zones: ["E2"] }, { missing: undefined }]) {
      const b = missing(over);
      expect(items(b)).not.toContain(MISSING_PLAN_ITEM);
      expect(requestHash(buildEngineRequest(b)), JSON.stringify(over)).toBe(requestHash(buildEngineRequest(site)));
    }
    expect(verdict(site)).toBeUndefined();
  });
});

it("today's packs: no plan to choose, and nothing new to resolve", () => {
  expect(contributionsPlanOf(site)).toBeNull();
  expect(packChanges(site, TODAY)).toEqual([]);
  expect(items(site).filter((i) => i === PLAN || i.startsWith("differences:pack"))).toEqual([]);
});

const impact = (b: SiteBundle, before: RulePack[], after: RulePack[], packId = ID) => siteImpact(b, { before, after, packId }, NOW);
const line = (l: { what: string; was: string; now: string }[], what: string) => l.find((x) => x.what === what);

describe("before and after on a site", () => {
  it("the same rules under a new number change nothing", () => {
    expect(impact(site, [], [next(() => {})])).toMatchObject({ kind: "same", now: [], acted: [] });
  });
  it("a changed control: the tests move now, the site's value only if someone looks up again", () => {
    const pack = next((p) => {
      const r = p.rules.find((x) => x.control === "minLot" && x.value.type === "number")!;
      r.value = { type: "number", value: 700 };
    });
    const r = impact(site, [], [pack])!;
    expect(r.kind).toBe("changed");
    expect(r.now.length).toBeGreaterThan(0);
    expect(r.acted.some((l) => /700/.test(l.now))).toBe(true);
    for (const what of ["Margin on cost", "Max offer"]) expect(line(r.now, what), what).toBeUndefined();
    const changed = withPacks(site, [pack]);
    expect(packChanges(changed, TODAY)).toMatchObject([{ control: "minLot", value: 700 }]);
    expect(items(changed)).toContain("differences:pack:minLot");
    // Rejected once, it isn't raised again.
    const seen = { ...changed, planning: { ...changed.planning!, proposals: [{ field: "minLot", label: "Min lot", value: 700, display: "700", source: "x", sourceUrl: null, outcome: "rejected" }] as unknown as Json } };
    expect(items(seen)).not.toContain("differences:pack:minLot");
  });
  it("dearer contributions: charged now, in the margin only once saved", () => {
    const r = impact(site, [], [TWO()])!;
    expect(line(r.now, "Contributions the plan charges")).toMatchObject({ now: expect.stringMatching(/\$34,000 \(check which plan applies\)/) });
    expect(line(r.now, "To resolve")).toBeDefined();
    expect(line(r.now, "Max offer")).toBeUndefined();
    expect(line(r.acted, "Max offer")).toBeDefined();
  });
  it("a first pack, and one withdrawn, are each other's opposite", () => {
    const only = { ...next(() => {}), id: "MADEUP", version: 1 };
    const elsewhere = [{ ...packById(ID)!, applies: { ...packById(ID)!.applies!, localProvisions: "Nowhere" } }];
    expect(impact(site, elsewhere, [...elsewhere, only], "MADEUP")).toMatchObject({ kind: "first", why: expect.stringMatching(/first time/) });
    expect(impact(site, [...elsewhere, only], elsewhere, "MADEUP")).toMatchObject({ kind: "loses" });
  });
  it("says why a site isn't affected, and leaves other councils out", () => {
    const pack = next(() => {});
    expect(impact({ ...townhouseBundle(), planning: site.planning }, [], [pack])).toMatchObject({ kind: "not_affected", why: expect.stringMatching(/Townhouses/) });
    expect(impact({ ...site, planning: null }, [], [pack])).toMatchObject({ kind: "cant_tell", why: expect.stringMatching(/look up planning first/) });
    expect(impact(site, [], [], "RANDWICK")).toBeNull();
  });
  it("writes nothing to the site it reads", () => {
    const was = JSON.stringify(site);
    impact(site, [], [TWO()]);
    expect(JSON.stringify(site)).toBe(was);
  });
  it("first-time sites come first, Not proceeding last", () => {
    const s = (name: string, kind: "first" | "same" | "changed", archived = false) => ({ siteId: name, name, archived, kind, why: null, now: [], acted: [], sameTests: 0 });
    expect(sortImpacts([s("a", "same"), s("b", "first", true), s("c", "changed"), s("d", "first")]).map((x) => x.name)).toEqual(["d", "c", "a", "b"]);
  });
});
