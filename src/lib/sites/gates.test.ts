import { PACKS } from "../rules/packs";
import { withCheckLater } from "./check-later";
import { buildEngineRequest } from "./engine-request";
import { requestHash } from "./results";
import { PRICE_EVIDENCE_ITEM, STALE_APPRAISAL_ITEM } from "./to-resolve";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import type { PathwayEvaluation, PathwayOption } from "../pathways/types";
import { applyEdit, parseEdit } from "./edit";
import { blockingItems, confirmedSalesInPrice, gateFor, isWaivable, parseWaiverReason, readWaivers, siteGates, WAIVABLE_ITEMS } from "./gates";
import { pathwayAssessment, pathwayEvaluation } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite } from "./results";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-14T02:00:00.000Z";
const TODAY = "2026-12-14";
const NOW = new Date(AT);

/** Earlwood after a planning lookup: values filled unconfirmed, the lookup stored. */
async function earlwood(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: NOW, backoffMs: 0, attempts: 1 });
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}

/** The benchmark site with everything done: confirmed, researched, 3+ sales, a lookup on file. */
function ready(): SiteBundle {
  const b = benchmarkBundle(0);
  b.site = { ...b.site, research_status: "done" };
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: {}, proposals: [] } as PlanningRunRow;
  return b;
}

const gatesOf = (b: SiteBundle) => siteGates(b, evaluateSite(b, NOW), TODAY);
const item = (g: ReturnType<typeof gatesOf>, key: "quick" | "full", id: string) => g.gates[key].items.find((i) => i.id === id)!;

const opt = (o: Partial<PathwayOption>): PathwayOption => ({ key: "k", label: "Option", state: "go", tests: [], binding: [], rankable: true, money: null, checks: [], ...o }) as PathwayOption;
const evaluated = (options: PathwayOption[], ranking: string[] = [], unranked: string | null = "no two-dwelling option passes the planning tests"): PathwayEvaluation => ({
  state: "evaluated",
  options,
  ranking,
  recommended: ranking[0] ?? null,
  close: [],
  unlocks: [],
  unranked,
  priceBasis: "",
  assumptions: [],
});

describe("pathwayAssessment", () => {
  it("townhouses: nothing to assess yet", () => {
    expect(pathwayAssessment(townhouseBundle(), null)).toEqual({ state: "done", text: "No pathway rules for townhouses yet" });
  });

  it("two dwellings: gap without a found site or a rule pack", () => {
    const b = benchmarkBundle(0);
    expect(pathwayAssessment(b, null).state).toBe("gap");
    expect(pathwayAssessment(b, { state: "no-pack", reason: "No rule pack for Waverley." })).toEqual({ state: "gap", text: "Pathway not assessed, research needed: No rule pack for Waverley." });
  });

  it("an option to adopt when one is ranked, with the recommendation (P4)", async () => {
    const b = await earlwood();
    const a = pathwayAssessment(b, pathwayEvaluation(b, TODAY));
    expect(a.state).toBe("adopt");
    expect(a.text).toMatch(/^No pathway adopted yet\. Recommended: Dual occupancy \+ Torrens \(DA\), Marginal\./);
  });

  it("gap when an option passes but can't be ranked (an input is missing)", () => {
    expect(pathwayAssessment(benchmarkBundle(0), evaluated([opt({ state: "marginal" })], [], "add a sale price"))).toEqual({ state: "gap", text: "Pathway not ranked – add a sale price" });
  });

  it("couldn't check when the only hope can't be checked; flag when everything fails", () => {
    const lmr = { id: "lmr", label: "LMR", measure: "lmr", kind: null, result: "unconfirmed", detail: "walking distance needed", margin: null, clause: "", note: null } as const;
    const b = benchmarkBundle(0);
    expect(pathwayAssessment(b, evaluated([opt({ state: "no-go" }), opt({ key: "l", state: "not-checked", binding: [lmr] })]))).toEqual({ state: "couldnt", text: "Pathway not ranked – walking distance needed" });
    expect(pathwayAssessment(b, evaluated([opt({ state: "no-go" }), opt({ state: "not-available", rankable: false })]))).toEqual({ state: "flag", text: "No two-dwelling option passes the planning tests" });
  });
});

describe("the LMR viewer's answer", () => {
  it("saving Inside lets the low and mid-rise option in, ranked first at Earlwood; Outside keeps it out", async () => {
    const b = await earlwood();
    const ranking = (x: SiteBundle) => {
      const ev = pathwayEvaluation(x, TODAY);
      return ev?.state === "evaluated" ? ev.ranking : null;
    };
    expect(ranking(b)).toEqual(["dual_occ_torrens:DA"]);
    const answer = (value: "inside" | "outside") => {
      const p = parseEdit("site", { facts: { lmr: { value, checkedOn: "2026-12-15" } } });
      const a = applyEdit(b, p.ok ? p.value : {}, { userId: "u", at: "2026-12-14T20:30:00.000Z" });
      expect(a.issues).toEqual([]);
      return a.bundle;
    };
    expect(ranking(answer("inside"))).toEqual(["dual_occ_torrens:LMR", "dual_occ_torrens:DA"]);
    expect(ranking(answer("outside"))).toEqual(["dual_occ_torrens:DA"]);
  });
});

describe("To resolve: the pathway item", () => {
  it("a gap until a ranked option is adopted (P4)", async () => {
    const b = await earlwood();
    const i = toResolve(b, evaluateSite(b, NOW), { today: TODAY }).items.find((x) => x.id === "pathway:assessment");
    expect(i).toMatchObject({ group: "gaps", short: "Pathway — none adopted yet", href: `/sites/${b.site.id}/full/pathway#pathway-assessment` });
  });

  it("a gap linking to the Pathway step when no rule pack applies", async () => {
    const b = await earlwood();
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    const i = toResolve(b, evaluateSite(b, NOW), { today: TODAY }).items.find((x) => x.id === "pathway:assessment")!;
    expect(i).toMatchObject({ group: "gaps", status: "Gap", field: "pathwayOptions", href: `/sites/${b.site.id}/full/pathway#pathway-assessment` });
    expect(i.text).toMatch(/^Pathway not assessed, research needed/);
  });

  it("a flag when nothing passes; couldn't check when the LMR answer is needed", () => {
    const b = ready();
    const flag = toResolve(b, null, { pathway: evaluated([opt({ state: "no-go" })]) }).items.find((x) => x.id === "pathway:assessment")!;
    expect([flag.group, flag.status]).toEqual(["flags", "Flag"]);
    const lmr = toResolve(b, null, { pathway: evaluated([opt({ state: "not-checked", binding: [] })]) }).items.find((x) => x.id === "pathway:assessment")!;
    expect([lmr.group, lmr.status]).toEqual(["gaps", "Couldn't check"]);
  });

  it("no item without a readable lookup (Viewers), or for townhouses", async () => {
    const b = await earlwood();
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    expect(toResolve({ ...b, planning: null }, null).items.some((i) => i.id === "pathway:assessment")).toBe(false);
    expect(toResolve({ ...townhouseBundle(), planning: b.planning }, null).items.some((i) => i.id === "pathway:assessment")).toBe(false);
  });
});

describe("waivers", () => {
  it("only waivable items, with a reason", () => {
    expect(WAIVABLE_ITEMS).toHaveLength(23);
    expect(isWaivable("full.sales")).toBe(true);
    expect(isWaivable("full.result")).toBe(false);
    expect(isWaivable("offer.result")).toBe(false);
    expect(isWaivable("quick.result")).toBe(false);
    expect(
      readWaivers({
        "full.sales": { reason: "Override from agent's appraisal", by: "u", at: AT },
        "full.result": { reason: "no", by: "u", at: AT },
        "quick.zone": { reason: "  " },
        nonsense: { reason: "x" },
      }),
    ).toEqual({ "full.sales": { reason: "Override from agent's appraisal", by: "u", at: AT } });
    expect(readWaivers(null as never)).toEqual({});
  });

  it("reason: 3 to 300 characters, spaces tidied", () => {
    expect(parseWaiverReason("  agent's   appraisal ")).toEqual({ ok: true, reason: "agent's appraisal" });
    expect(parseWaiverReason("ok").ok).toBe(false);
    expect(parseWaiverReason(42).ok).toBe(false);
    expect(parseWaiverReason("x".repeat(301)).ok).toBe(false);
    expect(parseWaiverReason("x".repeat(300)).ok).toBe(true);
  });
});

describe("the quick gate", () => {
  it("all done on a complete site", () => {
    const g = gatesOf(ready());
    expect(g.gates.quick.items.map((i) => [i.id, i.state])).toEqual([
      ["quick.lookup", "done"],
      ["quick.areaFrontage", "done"],
      ["quick.zone", "done"],
      ["quick.price", "done"],
      ["quick.result", "done"],
    ]);
    expect(g.gates.quick.open).toBe(0);
  });

  it("open items say what's left and link to it", async () => {
    const b = await earlwood();
    b.planning = null;
    b.site = { ...b.site, permissibility: "Check", field_meta: { ...(b.site.field_meta as object), zone: { source: "Agent", sourceUrl: null, accepted: false, runId: null, at: null } } };
    const g = gatesOf(b);
    expect(item(g, "quick", "quick.lookup")).toMatchObject({ state: "open", detail: "Planning lookup not run yet", href: `/sites/${b.site.id}/research#planning` });
    // The benchmark scenario is in full mode: fields link to Site and planning.
    expect(item(g, "quick", "quick.areaFrontage")).toMatchObject({ state: "open", href: `/sites/${b.site.id}/full/site#field-siteArea` });
    expect(item(g, "quick", "quick.areaFrontage").detail).toMatch(/^Site area 624 m²: .* \(and 1 more\)$/);
    // An unconfirmed zone is held by the next gate, so only permissibility is listed.
    expect(item(g, "quick", "quick.zone").items.map((i) => i.id)).toEqual(["gaps:permissibility"]);
    expect(item(g, "full", "full.unconfirmed").items.map((i) => i.id)).toContain("unconfirmed:zone");
    b.site = { ...b.site, field_meta: {} };
    b.scenario = { ...b.scenario!, mode: "quick" };
    expect(item(gatesOf(b), "quick", "quick.zone").href).toBe(`/sites/${b.site.id}/quick#q-permit`);
  });

  it("an open item carries the To resolve rows behind it (what the dialog lists); done and waived ones carry none", async () => {
    const b = await earlwood();
    const g = siteGates(b, evaluateSite(b, NOW), TODAY);
    const af = item(g, "quick", "quick.areaFrontage");
    expect(af.items.map((i) => i.short)).toEqual(["Site area — unconfirmed", "Frontage — unconfirmed"]);
    // The very same items as the overview's To resolve list.
    for (const i of af.items) expect(g.resolve.items).toContainEqual(i);
    for (const k of ["quick", "full"] as const) for (const i of g.gates[k].items) if (i.state !== "open") expect(i.items).toEqual([]);
  });

  it("a blank planning control never holds it (information only); the full gate does, and it can't be waived", () => {
    const b = ready();
    b.site = { ...b.site, controls: { ...(b.site.controls as object), minLot: { value: null, source: "Not yet entered", accepted: false } } };
    const g = gatesOf(b);
    expect(g.gates.quick.open).toBe(0);
    expect(item(g, "quick", "quick.result").detail).toMatch(/figures calculate\. No verdict/);
    expect(g.gates.quick.later.map((i) => i.short)).toEqual(["Min lot size for dual occupancy — not entered"]);
    const full = item(g, "full", "full.result");
    expect(full).toMatchObject({ state: "open", waivable: false });
    expect(full.items.map((i) => i.href)).toEqual([`/sites/${b.site.id}/full/site#field-minLot`]);
  });

  it("a site without a price still can't calculate, and says where", () => {
    const b = ready();
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), purchase: undefined } as never };
    expect(item(gatesOf(b), "quick", "quick.result")).toMatchObject({ state: "open", href: `/sites/${b.site.id}/quick#q-purchase` });
  });

  it("an address that's missing comes first", () => {
    const b = ready();
    b.site = { ...b.site, address: " " };
    expect(item(gatesOf(b), "quick", "quick.lookup")).toMatchObject({ state: "open", detail: "Address: not entered" });
  });

  it("prohibited is open; a waiver makes it waived", () => {
    const b = ready();
    b.site = { ...b.site, permissibility: "Prohibited", gate_waivers: { "quick.zone": { reason: "Rezoning under way", by: "u", at: AT } } };
    const z = item(gatesOf(b), "quick", "quick.zone");
    expect(z).toMatchObject({ state: "waived", waiver: { reason: "Rezoning under way" } });
  });

  it("no price: open, and the result can't be waived", () => {
    const b = ready();
    const { purchase: _p, ...rest } = b.scenario!.inputs as Record<string, unknown>;
    void _p;
    b.scenario = { ...b.scenario!, inputs: rest as never };
    b.site = { ...b.site, gate_waivers: { "quick.result": { reason: "Forged", by: "u", at: AT } } };
    const g = gatesOf(b);
    expect(item(g, "quick", "quick.price").state).toBe("open");
    const r = item(g, "quick", "quick.result");
    expect(r).toMatchObject({ waivable: false, waiver: null });
  });
});

describe("the full gate", () => {
  it("all done on a complete site with a pathway that needn't be assessed (no lookup found)", () => {
    const g = gatesOf(ready());
    expect(g.gates.full.items.map((i) => [i.id, i.state])).toEqual([
      ["full.differences", "done"],
      ["full.unconfirmed", "done"],
      ["full.research", "done"],
      ["full.sales", "done"],
      ["full.duplicates", "done"],
      ["full.couldntCheck", "done"],
      ["full.pathway", "open"],
      ["full.result", "done"],
    ]);
    // ready() has a lookup row without a found address, so the pathway is a gap.
    expect(item(g, "full", "full.pathway").detail).toMatch(/^Pathway not assessed/);
  });

  it("Earlwood after a lookup: unconfirmed values open, and the pathway until one is adopted", async () => {
    const b = await earlwood();
    b.site = { ...b.site, research_status: "done" };
    const g = gatesOf(b);
    expect(item(g, "full", "full.unconfirmed").state).toBe("open");
    expect(item(g, "full", "full.pathway")).toMatchObject({ state: "open", label: "Pathway adopted", waivable: true });
    expect(item(g, "full", "full.pathway").detail).toMatch(/^No pathway adopted yet/);
  });

  it("research not run: open, linking to Research", () => {
    const b = ready();
    b.site = { ...b.site, research_status: "none" };
    expect(item(gatesOf(b), "full", "full.research")).toMatchObject({ state: "open", href: `/sites/${b.site.id}/research#research` });
  });

  it("fewer than 3 confirmed sales: open; waivable only with a price override", () => {
    const b = ready();
    b.sales = b.sales.map((s, i) => ({ ...s, accepted: i < 2 }));
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 0 } as never };
    expect(confirmedSalesInPrice(b)).toBe(2);
    let s = item(gatesOf(b), "full", "full.sales");
    expect(s).toMatchObject({ state: "open", waiveBlocked: expect.stringMatching(/enter your own price/) });
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 1_900_000 } as never };
    s = item(gatesOf(b), "full", "full.sales");
    expect(s).toMatchObject({ state: "open", waiveBlocked: null });
    expect(s.detail).toMatch(/a price override is set/);
    b.site = { ...b.site, gate_waivers: { "full.sales": { reason: "Agent's appraisal", by: "u", at: AT } } };
    expect(item(gatesOf(b), "full", "full.sales").state).toBe("waived");
  });

  it("sales evidence closes three ways (D2): 3 confirmed sales, an appraisal, or check later", () => {
    const b = ready();
    expect(item(gatesOf(b), "full", "full.sales").state).toBe("done");
    b.sales = b.sales.slice(0, 1);
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 1_900_000 } as never };
    const open = gatesOf(b);
    expect(item(open, "full", "full.sales").state).toBe("open");
    const evidence = open.resolve.items.find((i) => i.id === PRICE_EVIDENCE_ITEM)!;
    expect(evidence.text).toBe("Sale price needs evidence: 1 of 3 confirmed sales, and no appraisal that supports it");

    const gfa = (b.scenario!.inputs as Record<string, number>).gfaEach;
    const appraised = { ...b, scenario: { ...b.scenario!, appraisal: { kind: "agent", value: 1_950_000, low: null, high: null, gfa, productGfa: gfa, issued: "2020-01-01", runId: null, by: "u", at: AT } } } as typeof b;
    const g = gatesOf(appraised);
    expect(item(g, "full", "full.sales")).toMatchObject({ state: "done", detail: "An appraisal supports the price" });
    // Old: flagged, holding nothing.
    expect(g.resolve.items.find((i) => i.id === STALE_APPRAISAL_ITEM)).toMatchObject({ group: "flags" });
    for (const k of ["quick", "full", "offer"] as const) expect(g.gates[k].items.flatMap((i) => i.items.map((x) => x.id))).not.toContain(STALE_APPRAISAL_ITEM);

    const parked = { ...b, site: { ...b.site, check_later: withCheckLater(b, [], evidence, { by: "u", at: AT }) as never } };
    expect(item(gatesOf(parked), "full", "full.sales")).toMatchObject({ state: "done", detail: "Accepted, to check later" });
    expect(requestHash(buildEngineRequest(parked))).toBe(requestHash(buildEngineRequest(b)));
    // Another price opens it again.
    const moved = { ...parked, scenario: { ...parked.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 2_000_000 } as never } };
    expect(item(gatesOf(moved), "full", "full.sales").state).toBe("open");
  });

  it("a possible duplicate among sales in the price is open", () => {
    const b = ready();
    b.sales = [...b.sales, { ...b.sales[0], id: "dup", included: true }];
    expect(item(gatesOf(b), "full", "full.duplicates")).toMatchObject({ state: "open", href: `/sites/${b.site.id}/full/sales#sales` });
  });

  it("a duplicate not used in the price doesn't hold the gate", () => {
    const b = ready();
    b.sales = [...b.sales, { ...b.sales[0], id: "dup", included: false }];
    b.sales[0] = { ...b.sales[0], included: false };
    expect(item(gatesOf(b), "full", "full.duplicates").state).toBe("done");
  });
});

describe("blockingItems", () => {
  it("the open items on every gate a move passes", async () => {
    const b = await earlwood();
    const { gates } = gatesOf(b);
    const quickOpen = gates.quick.items.filter((i) => i.state === "open").map((i) => i.id);
    expect(blockingItems(gates, "screening", "full").map((i) => i.id)).toEqual(quickOpen);
    expect(blockingItems(gates, "screening", "prior_to_offer").length).toBe(gates.quick.open + gates.full.open);
    expect(blockingItems(gates, "offer", "screening")).toEqual([]);
    expect(blockingItems(gates, "full", "not_proceeding")).toEqual([]);
  });

  it("gateFor gives the same as siteGates", async () => {
    const b = await earlwood();
    const results = evaluateSite(b, NOW);
    const g = siteGates(b, results, TODAY);
    expect(gateFor("full", b, results, g.resolve, g.pathway)).toEqual(g.gates.full);
  });
});
