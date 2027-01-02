import { PACKS } from "../rules/packs";
import { priceArea } from "./sale-price";
import { describe, expect, it } from "vitest";
import type { PathwayEvaluation } from "../pathways/types";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { adoptionView, adoptPreviews, planAdopt, planUndo } from "./adopt";
import { adoptedOf, assumedGfa, configForSite, priceNeedsEvidence, readDecision } from "./adopted";
import { applyEdit, parseEdit } from "./edit";
import { buildEngineRequest, controlKeysFor, readControls, unconfirmedKeys } from "./engine-request";
import { siteGates } from "./gates";
import { pathwayAssessment, pathwayDrift, pathwayEvaluation, pathwayLines } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite, requestHash } from "./results";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import { readSalePrice } from "./sale-price";
import { toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, SaleRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-19T02:00:00.000Z";
const TODAY = "2026-12-19";
const CTX = { userId: "u1", at: AT };

async function looked(name: "earlwood" | "neville", inputs: Record<string, unknown> = {}): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch([name]), FIXTURES[name].address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0, { inputs });
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {}, gate_waivers: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}
const earlwood = async () => sized(await looked("earlwood"));
const typed = (b: SiteBundle, price: number, gfa: number | null): SiteBundle => ({ ...b, scenario: { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: price } as Json, sale_price: { choice: "typed", price, gfa, reason: "Agent", by: "u0", at: "2026-12-18T00:00:00.000Z", history: [] } } });
/** Sales of about the product's size, so a price with no floor area of its own can still be ranked. */
const similar = (b: SiteBundle): SiteBundle => ({ ...b, sales: b.sales.map((s) => ({ ...s, gfa_m2: 180 })) });
const neville = async () => typed(await looked("neville", { gfaEach: 156, buildRate: 4200 }), 2_900_000, 156);

type Evaluated = Extract<PathwayEvaluation, { state: "evaluated" }>;
const evalOf = (b: SiteBundle) => pathwayEvaluation(b, TODAY) as Evaluated;
const adopt = (b: SiteBundle, key = evalOf(b).ranking[0]!, reason: string | null = null) => planAdopt(b, evalOf(b), key, reason, CTX)!;
const inputs = (b: SiteBundle) => b.scenario!.inputs as Record<string, number>;
const waiver = { reason: "Agent's appraisal", by: "u", at: AT };

describe("nothing changes until a pathway is adopted", () => {
  it("no new keys in the engine request, and the same hash whatever else is on the rows", async () => {
    for (const b of [benchmarkBundle(0), benchmarkBundle(1), townhouseBundle(), await earlwood()]) {
      const blank = { ...b, site: { ...b.site, pathway_decision: null }, scenario: { ...b.scenario!, dev_pathway: null } };
      expect(requestHash(buildEngineRequest(blank))).toBe(requestHash(buildEngineRequest(b)));
      for (const k of ["pathway", "omit", "frontageBasis", "maxGfa", "assumed"]) expect(buildEngineRequest(b).site).not.toHaveProperty(k);
      expect(adoptedOf(b)).toBeNull();
      expect(priceNeedsEvidence(b)).toBeNull();
    }
  });

  it("a decision that's malformed, or that the scenario doesn't match, isn't an adoption", async () => {
    const b = adopt(await earlwood()).bundle;
    expect(adoptedOf(b)?.key).toBe("dual_occ_torrens:DA");
    expect(adoptedOf({ ...b, scenario: { ...b.scenario!, dev_pathway: null } })).toBeNull();
    expect(adoptedOf({ ...b, scenario: { ...b.scenario!, dev_pathway: "semi_torrens" } })).toBeNull();
    expect(readDecision({ pathway: "kdr", route: "DA", before: {}, wrote: {} })).toBeNull();
    expect(readDecision(null)).toBeNull();
  });
});

describe("adopting the recommended option: Earlwood, dual occupancy by DA", () => {
  it("writes the largest floor area, the months and the contributions", async () => {
    const b = await earlwood();
    const o = evalOf(b).options.find((x) => x.key === "dual_occ_torrens:DA")!;
    const p = adopt(b);
    expect(inputs(p.bundle)).toMatchObject({ gfaEach: 156, mApprove: 7, contrib: o.contributions });
    // Never the price (D2).
    expect(inputs(p.bundle).priceOverride).toBe(inputs(b).priceOverride);
    expect(readDecision(p.sitePatch.pathway_decision as Json)!.wrote.inputs).not.toHaveProperty("priceOverride");
    expect(p.bundle.scenario!.sale_price).toBe(b.scenario!.sale_price);
    expect(p.scenarioPatch).toMatchObject({ dev_pathway: "dual_occ_torrens" });
    expect(p.sitePatch).toMatchObject({ pathway: "Development application (DA)" });
    expect(readDecision(p.sitePatch.pathway_decision as Json)).toMatchObject({ pathway: "dual_occ_torrens", route: "DA", recommended: "dual_occ_torrens:DA", reason: null, lots: [312, 312], by: "u1", at: AT });
  });

  it("pre-fills a variation note for the frontage, on merit because it's a DCP control", async () => {
    const v = (adopt(await earlwood()).sitePatch.variations as Record<string, { clause: string; note: string; setBy: string }>).frontage;
    expect(v.note).toContain("14.02 / 15 m");
    expect(v.note).toContain("argued on merit");
    expect(v.clause).not.toContain("4.6");
    expect(v.setBy).toBe("u1");
  });

  it("a note already written is kept", async () => {
    const b = await earlwood();
    const mine = { clause: "Ch 5.2", note: "Agreed at the pre-DA meeting", setBy: "x", setAt: AT };
    b.site = { ...b.site, variations: { frontage: mine } };
    const p = adopt(b);
    expect(p.sitePatch.variations).toEqual({ frontage: mine });
    expect(planUndo(p.bundle)!.sitePatch.variations).toEqual({ frontage: mine });
  });

  it("the old price override reason is withdrawn, and Undo brings it back", async () => {
    const b = await earlwood();
    b.site = { ...b.site, gate_waivers: { "full.sales": waiver, "full.research": waiver } };
    const p = adopt(b);
    expect(p.sitePatch.gate_waivers).toEqual({ "full.research": waiver });
    expect(planUndo(p.bundle)!.sitePatch.gate_waivers).toEqual({ "full.sales": waiver, "full.research": waiver });
  });

  it("an option that doesn't pass, or isn't known, can't be adopted", async () => {
    const b = await earlwood();
    const ev = evalOf(b);
    for (const key of ["dual_occ_torrens:CDC", "dual_occ_torrens:LMR", "kdr:DA", "nonsense"]) expect(planAdopt(b, ev, key, "why not", CTX), key).toBeNull();
    expect(planAdopt(b, { state: "no-pack", reason: "x" } as PathwayEvaluation, "dual_occ_torrens:DA", null, CTX)).toBeNull();
  });

  it("the record of the evaluation never holds a sale", async () => {
    const b = await earlwood();
    const text = JSON.stringify(adopt(b).scenarioPatch.pathway_eval);
    expect(text).toContain("dual_occ_torrens:DA");
    for (const s of b.sales) expect(text).not.toContain(s.address);
  });
});

describe("adopting semi-detached: 59 Neville St", () => {
  it("swaps the dual occupancy's lot and frontage tests for the semi-detached ones", async () => {
    const b = await neville();
    expect(evalOf(b).ranking[0]).toBe("semi_torrens:DA");
    const p = adopt(b);
    const site = buildEngineRequest(p.bundle).site;
    expect(site).toMatchObject({ pathway: "semi_torrens", maxFSR: 0.8 });
    const tests = evaluateSite(p.bundle).standards!;
    expect(tests.some((t) => t.id === "siteArea")).toBe(false);
    expect(tests.find((t) => t.id === "permissibility")!.label).toBe("Semi-detached permitted in zone");
    expect(tests.find((t) => t.id === "fsr")!.label).toBe("GFA within FSR (per lot)");
    expect(controlKeysFor(p.bundle)).not.toContain("minLot");
    expect(configForSite(p.bundle).controlLabels.maxFSR).toBe("Max FSR (semi-detached, per lot)");
    expect(configForSite(b).controlLabels.maxFSR).toBe("Max FSR (dual occupancy, whole site)");
  });

  const permitMeta = (b: SiteBundle) => (b.site.field_meta as Record<string, Record<string, unknown>>).permissibility;

  it("permissibility comes from the pack, confirmed and with its clause; Undo restores the dual occupancy's answer", async () => {
    for (const was of ["Permitted", "Prohibited", "Check"] as const) {
      const b = await neville();
      b.site = { ...b.site, permissibility: was };
      const p = adopt(b);
      expect(p.sitePatch.permissibility).toBe("Permitted");
      expect(permitMeta(p.bundle)).toMatchObject({ source: expect.stringMatching(/^From rule pack IW: .*Land Use Table, Zone R2, checked 14 Dec 2026$/), accepted: true });
      expect(evaluateSite(p.bundle).standards!.find((t) => t.id === "permissibility")!.status).toBe("pass");
      const u = planUndo(p.bundle)!;
      expect(u.sitePatch.permissibility).toBe(was);
      expect(permitMeta(u.bundle)).toEqual(permitMeta(b));
    }
  });

  it("where the pack is silent, it's asked again, and Undo restores it", async () => {
    const b = await neville();
    b.site = { ...b.site, permissibility: "Permitted" };
    const ev = evalOf(b);
    const silent = { ...ev, options: ev.options.map((o) => ({ ...o, rules: { ...o.rules, permission: null } })) };
    const p = planAdopt(b, silent, "semi_torrens:DA", null, CTX)!;
    expect(p.sitePatch.permissibility).toBe("Check");
    expect(planUndo(p.bundle)!.sitePatch.permissibility).toBe("Permitted");
  });

  it("dual occupancy: filled when unanswered, a person's own answer stands, and Undo keeps one entered since", async () => {
    const b = await earlwood();
    b.site = { ...b.site, permissibility: "Check" };
    const p = adopt(b).bundle;
    expect(p.site.permissibility).toBe("Permitted");
    expect(permitMeta(p).source).toMatch(/^From rule pack CB-Area2: .*Land Use Table, Zone R2/);
    expect(planUndo(p)!.sitePatch.permissibility).toBe("Check");
    const edited = applyEdit(p, { permission: { choice: "override", value: "Prohibited", reason: "Council said so" } }, CTX).bundle;
    expect(planUndo(edited)!.sitePatch.permissibility).toBe("Prohibited");
    expect(adopt({ ...b, site: { ...b.site, permissibility: "Prohibited" } }).bundle.site.permissibility).toBe("Prohibited");
  });

  it("an Inner West dual occupancy relies on Housing SEPP s 166: written with that source, unconfirmed (D3)", async () => {
    const b = await neville();
    b.site = { ...b.site, permissibility: "Check" };
    const p = adopt(b, "dual_occ_torrens:DA", "Simpler");
    expect(evalOf(b).options.find((o) => o.key === "dual_occ_torrens:DA")!.rules.permission).toMatchObject({ value: "Permitted", confirmed: false, source: expect.stringContaining("Permitted via Housing SEPP s 166") });
    expect(p.sitePatch.permissibility).toBe("Permitted");
    expect(permitMeta(p.bundle).accepted).toBe(false);
  });

  it("a later lookup doesn't offer the dual occupancy's controls back", async () => {
    const b = await neville();
    const l = (b.planning!.step_planning as unknown as { lookup: Parameters<typeof planningProposals>[0] }).lookup;
    const fields = (x: SiteBundle) => planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), x).map((p) => p.field);
    expect(fields(b)).toContain("maxHt");
    const after = fields(adopt(b).bundle);
    for (const k of ["maxFSR", "minLot", "minFront", "maxHt", "minSub"]) expect(after).not.toContain(k);
    expect(after).toContain("siteArea");
  });
});

describe("the figures beside Adopt", () => {
  it("now, with the price kept and at the assumed one; the same as what adopting gives", async () => {
    const b = await neville();
    const [top] = adoptPreviews(b, evalOf(b));
    expect(top).toMatchObject({ key: "semi_torrens:DA", recommended: true, now: { gfa: 156, price: 2_900_000 }, keep: { price: 2_900_000 } });
    expect(top.assumed!.gfa).toBe(top.keep.gfa);
    expect(top.keep.gfa!).toBeGreaterThan(156);
    expect(top.assumed!.price).toBe(top.suggestion!.price);
    expect(top.suggestion!.text).toBe("Assumed, from $2,900,000 at 156 m²");
    expect(top.assumed!.price!).toBeGreaterThan(2_900_000);
    expect(top.keep.margin!).toBeLessThan(top.assumed!.margin!);
    const after = evaluateSite(adopt(b).bundle);
    expect(after.summary!.marginOnCost).toBeCloseTo(top.keep.margin!, 10);
    expect(after.summary!.profit).toBeCloseTo(top.keep.profit!, 4);
    const used = evaluateSite(planAdopt(b, evalOf(b), top.key, null, CTX, true)!.bundle);
    expect(used.summary!.profit).toBeCloseTo(top.assumed!.profit!, 4);
  });

  it("without a purchase price, the kept price still shows, never the assumed one", async () => {
    const strip = (b: SiteBundle): SiteBundle => {
      const { purchase: _p, ...rest } = inputs(b);
      void _p;
      return { ...b, scenario: { ...b.scenario!, inputs: rest as Json } };
    };
    const set = strip(await neville());
    expect(adoptPreviews(set, evalOf(set))[0]).toMatchObject({ now: { price: 2_900_000, profit: null }, keep: { price: 2_900_000, profit: null } });
    // The same when the price comes from the sales.
    const n = await neville();
    const sales = strip({ ...similar(n), scenario: { ...n.scenario!, inputs: { ...inputs(n), priceOverride: 0 } as Json } });
    const [top] = adoptPreviews(sales, evalOf(sales));
    expect(top.now.price).toBeGreaterThan(0);
    expect(top.keep.price).toBe(top.now.price);
    expect(top.assumed!.price).not.toBe(top.now.price);
  });

  it("only editors get them; everyone else sees the line alone", async () => {
    const b = await earlwood();
    const ev = evalOf(b);
    expect(adoptionView(b, ev, { editable: true })!.previews).toHaveLength(1);
    expect(adoptionView(b, ev, { editable: false })).toMatchObject({ previews: [], recommended: "dual_occ_torrens:DA", adopted: null });
    expect(adoptionView(b, null, { editable: true })).toBeNull();
    // No rule pack: research needed, nothing to adopt.
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    expect(adoptionView(b, pathwayEvaluation(b, TODAY), { editable: true })).toMatchObject({ recommended: null, previews: [], best: expect.stringMatching(/research needed/) });
  });
});

describe("unconfirmed until checked", () => {
  it("the floor area and the price hold the verdict at Marginal, and are listed in To resolve", async () => {
    const b = adopt(await earlwood()).bundle;
    expect(assumedGfa(b)).toBe(156);
    expect(priceNeedsEvidence(b)).toBe(156);
    const r = evaluateSite(b);
    expect(r.full!.verdict).not.toBe("Go");
    expect(r.standards!.find((t) => t.id === "priceEvidence")).toMatchObject({ status: "unresolved" });
    const items = toResolve(b, r, { today: TODAY }).items;
    expect(items.find((i) => i.id === "unconfirmed:gfaEach")).toMatchObject({ group: "unconfirmed", href: `/sites/${b.site.id}/full/site#field-gfaEach` });
    expect(items.find((i) => i.id === "unconfirmed:adoptedPrice")!.text).toBe("Price for the adopted product (≈156 m²) needs sales evidence");
  });

  it("3 confirmed sales in the price within 25% of the floor area settle it; fewer, unconfirmed or too different don't", async () => {
    const b = adopt(await earlwood()).bundle;
    const sale = (i: number, x: Partial<SaleRow> = {}): SaleRow => ({ ...b.sales[0]!, id: `s${i}`, price: 2_000_000, gfa_m2: 150, included: true, accepted: true, ...x });
    const needs = (sales: SaleRow[]) => priceNeedsEvidence({ ...b, sales });
    expect(needs([sale(1), sale(2), sale(3)])).toBeNull();
    expect(needs([sale(1), sale(2)])).toBe(156);
    expect(needs([sale(1), sale(2), sale(3, { accepted: false })])).toBe(156);
    expect(needs([sale(1), sale(2), sale(3, { included: false })])).toBe(156);
    expect(needs([sale(1), sale(2), sale(3, { gfa_m2: null })])).toBe(156);
    expect(needs([sale(1), sale(2), sale(3, { gfa_m2: 195 })])).toBeNull();
    expect(needs([sale(1), sale(2), sale(3, { gfa_m2: 196 })])).toBe(156);
  });

  it("ticking Confirmed on the floor area clears it; a different number is the person's own", async () => {
    const b = adopt(await earlwood()).bundle;
    const edit = (raw: unknown) => {
      const p = parseEdit("site", raw);
      if (!p.ok) throw new Error(p.errors.join());
      return applyEdit(b, p.value, CTX).bundle;
    };
    expect(assumedGfa(edit({ adoptedGfa: true }))).toBeNull();
    expect(assumedGfa(edit({ inputs: { gfaEach: 140 } }))).toBeNull();
    expect(parseEdit("costs", { adoptedGfa: true }).ok).toBe(false);
    expect(parseEdit("site", { adoptedGfa: "yes" }).ok).toBe(false);
    expect(applyEdit(benchmarkBundle(0), { adoptedGfa: true }).issues).toEqual(["No pathway is adopted on this site"]);
  });

  it("changing the product keeps the adopted floor area", async () => {
    const b = adopt(await earlwood()).bundle;
    const product = { ...(b.scenario!.product as Record<string, string>), beds: "5" };
    expect(inputs(applyEdit(b, { product }).bundle).gfaEach).toBe(156);
  });
});

describe("the gate into Prior to offer", () => {
  const item = (b: SiteBundle, id: string) => siteGates(b, evaluateSite(b), TODAY).gates.full.items.find((i) => i.id === id)!;

  it("needs a pathway adopted where a rule pack covers the site; waivable", async () => {
    const b = await earlwood();
    expect(item(b, "full.pathway")).toMatchObject({ state: "open", label: "Pathway adopted", waivable: true });
    expect(item({ ...b, site: { ...b.site, gate_waivers: { "full.pathway": waiver } } }, "full.pathway").state).toBe("waived");
    expect(item(adopt(b).bundle, "full.pathway")).toMatchObject({ state: "done", detail: "Adopted: Dual occupancy + Torrens (DA)" });
  });

  it("the adopted price blocks it until there are sales, or a reason", async () => {
    const b = adopt(await earlwood()).bundle;
    expect(item(b, "full.sales")).toMatchObject({ state: "open", waiveBlocked: null, detail: "Price for the adopted product (≈156 m²) needs sales evidence" });
    expect(item({ ...b, site: { ...b.site, gate_waivers: { "full.sales": waiver } } }, "full.sales").state).toBe("waived");
  });
});

/** As P4 left it: the adoption wrote a scaled price, with no record of it. */
describe("semi-detached with its lots not settled (Inner West, from 1 Jan 2027)", () => {
  const DAY = "2027-01-02";
  it("isn't ranked, can be adopted with a reason, and never gives better than Marginal", async () => {
    const b = await neville();
    const ev = pathwayEvaluation(b, DAY) as Evaluated;
    expect(ev.ranking).not.toContain("semi_torrens:DA");
    expect([ev.ranking.includes("dual_occ_torrens:DA"), ev.recommended]).toEqual([false, null]);
    expect(pathwayLines(ev)!.best).toMatch(/^No recommendation yet\. Semi-detached \(DA\) is worth the most, but its new lots aren't settled .+To resolve it: save a street lot survey.+or record evidence/);
    expect(adoptPreviews(b, ev).find((p) => p.key === "semi_torrens:DA")).toMatchObject({ recommended: false, held: expect.stringContaining("street lot pattern") });
    const a = planAdopt(b, ev, "semi_torrens:DA", "Suits the street", CTX)!.bundle;
    expect(buildEngineRequest(a).site).toMatchObject({ undetermined: ["subdivision"] });
    const r = evaluateSite(a);
    expect(r.standards!.find((t) => t.id === "subdivision")!.status).toBe("unresolved");
    // Adopted before it's settled, it stands: nothing says it no longer passes.
    const again = pathwayEvaluation(a, DAY) as Evaluated;
    expect(pathwayDrift(a, again)).toBeNull();
    expect(pathwayAssessment(a, again).state).toBe("done");
  });
});

function legacy(b: SiteBundle, price: number, before: number | null): SiteBundle {
  const d = adoptedOf(b)!.decision;
  return {
    ...b,
    site: { ...b.site, pathway_decision: { ...d, wrote: { ...d.wrote, inputs: { ...d.wrote.inputs, priceOverride: price } }, before: { ...d.before, inputs: { ...d.before.inputs, priceOverride: before } } } as unknown as Json },
    scenario: { ...b.scenario!, inputs: { ...inputs(b), priceOverride: price } as Json },
  };
}

describe("Undo", () => {
  it.each([["earlwood", earlwood], ["neville", neville]] as const)("%s: puts every value back, and the same result", async (_n, load) => {
    const b = await load();
    const u = planUndo(adopt(b).bundle)!;
    expect(u.bundle.scenario).toEqual({ ...b.scenario, dev_pathway: null });
    for (const k of ["controls", "variations", "pathway", "permissibility", "field_meta", "gate_waivers"] as const) expect(u.bundle.site[k] ?? {}, k).toEqual(b.site[k] ?? {});
    expect(u.sitePatch.pathway_decision).toBeNull();
    expect(requestHash(buildEngineRequest(u.bundle))).toBe(requestHash(buildEngineRequest(b)));
  });

  it("keeps values edited since; an adoption from before D2 takes its floor area and price back together or not at all", async () => {
    const b = await earlwood();
    const a = legacy(adopt(b).bundle, 2_700_000, inputs(b).priceOverride ?? null);
    expect(inputs(planUndo(a)!.bundle).priceOverride).toBe(inputs(b).priceOverride);
    const edited = { ...a, scenario: { ...a.scenario!, inputs: { ...inputs(a), mApprove: 9, priceOverride: 2_500_000 } as Json } };
    const u = inputs(planUndo(edited)!.bundle);
    expect(u).toMatchObject({ mApprove: 9, priceOverride: 2_500_000, gfaEach: 156 });
    expect(u.contrib).toBe(inputs(b).contrib);
  });

  it("the price: a typed one stays; an assumed one goes back to the latest price before it", async () => {
    const b = await neville();
    const key = evalOf(b).ranking[0];
    const used = planAdopt(b, evalOf(b), key, null, CTX, true)!.bundle;
    expect(readSalePrice(used.scenario)).toMatchObject({ choice: "typed", price: inputs(used).priceOverride, gfa: inputs(used).gfaEach, reason: "Assumed, from $2,900,000 at 156 m²", by: "u1", history: [{ price: 2_900_000, reason: "Agent", by: "u0" }] });
    const back = planUndo(used)!.bundle;
    expect(back.scenario).toEqual({ ...b.scenario, dev_pathway: null });
    // Typed since adopting: it stays, and the floor area still goes back.
    const mine = applyEdit(used, { price: { choice: "typed", price: 3_100_000, gfa: 200, reason: "New appraisal" } }, CTX).bundle;
    const u = planUndo(mine)!.bundle;
    expect(inputs(u)).toMatchObject({ priceOverride: 3_100_000, gfaEach: 156 });
    expect(readSalePrice(u.scenario)).toMatchObject({ price: 3_100_000, reason: "New appraisal" });
  });

  it("adopting over an adoption from before D2 keeps the price, and Undo still finds the one it replaced", async () => {
    const b = applyEdit(await earlwood(), { facts: { lmr: { value: "inside", checkedOn: "2026-12-18" } } }, CTX).bundle;
    const old = legacy(similar(adopt(b, "dual_occ_torrens:DA", "Simpler").bundle), 2_700_000, inputs(b).priceOverride ?? null);
    const next = adopt(old, "dual_occ_torrens:LMR").bundle;
    expect(inputs(next).priceOverride).toBe(2_700_000);
    expect(inputs(planUndo(next)!.bundle).priceOverride).toBe(inputs(b).priceOverride);
  });

  it("nothing to undo when nothing is adopted", async () => {
    expect(planUndo(await earlwood())).toBeNull();
  });
});

describe("after adopting", () => {
  it("the evaluation doesn't move, so the recommendation and the other options stay as they were", async () => {
    for (const load of [earlwood, neville]) {
      const b = await load();
      const before = evalOf(b);
      const a = adopt(b).bundle;
      const after = evalOf(a);
      expect(after.ranking).toEqual(before.ranking);
      for (const o of before.options) {
        const n = after.options.find((x) => x.key === o.key)!;
        expect([n.key, n.state, n.gfa]).toEqual([o.key, o.state, o.gfa]);
        if (o.money) expect(Math.abs(n.money!.rlv - o.money.rlv)).toBeLessThan(5);
      }
      expect(pathwayDrift(a, after)).toBeNull();
    }
  });

  it("a changed recommendation is flagged, and nothing switches by itself", async () => {
    const a = adopt(await earlwood()).bundle;
    const inside = applyEdit(a, { facts: { lmr: { value: "inside", checkedOn: "2026-12-18" } } }, CTX).bundle;
    expect(evalOf(inside).ranking).toEqual(["dual_occ_torrens:LMR", "dual_occ_torrens:DA"]);
    const i = toResolve(inside, evaluateSite(inside), { today: TODAY }).items.find((x) => x.id === "pathway:assessment")!;
    expect(i).toMatchObject({ group: "flags" });
    expect(i.text).toMatch(/^The recommendation has changed since Dual occupancy \+ Torrens \(DA\) was adopted/);
    expect(adoptedOf(inside)!.key).toBe("dual_occ_torrens:DA");

    // Keeping it, with a reason, records the choice and leaves later edits alone.
    const mine = typed(inside, 2_400_000, 154);
    const kept = adopt(mine, "dual_occ_torrens:DA", "Council prefers it").bundle;
    expect(inputs(kept).priceOverride).toBe(2_400_000);
    expect(adoptedOf(kept)!.decision).toMatchObject({ reason: "Council prefers it", recommended: "dual_occ_torrens:LMR" });
    expect(pathwayDrift(kept, evalOf(kept))).toBeNull();
  });

  it("options within 2% are too close to call: no reason needed, and no change flagged (D2)", async () => {
    const a = adopt(await earlwood()).bundle;
    const ev = evalOf(applyEdit(a, { facts: { lmr: { value: "inside", checkedOn: "2026-12-18" } } }, CTX).bundle);
    expect(ev.ranking).toEqual(["dual_occ_torrens:LMR", "dual_occ_torrens:DA"]);
    expect(pathwayDrift(a, ev)).toMatch(/^The recommendation has changed/);
    const close = { ...ev, close: [...ev.ranking] };
    expect(pathwayDrift(a, close)).toBeNull();
    expect(pathwayLines(close)!.best).toMatch(/^Too close to call: Dual occupancy \+ Torrens \(.+\) ~\$.+ and Dual occupancy \+ Torrens \(DA\) ~\$.+, within 2%/);
    expect(adoptionView(a, close, { editable: true })!.close).toEqual(close.ranking);
  });

  it("an adopted option that still passes stays adopted when nothing can be ranked", async () => {
    const a = adopt(await earlwood()).bundle;
    const none = typed(a, 2_650_000, null);
    const bare = { ...none, sales: [], scenario: { ...none.scenario!, sale_price: null, inputs: { ...(none.scenario!.inputs as object), priceOverride: 0 } as never } };
    expect(evalOf(bare).ranking).toEqual([]);
    expect(pathwayAssessment(bare, evalOf(bare))).toMatchObject({ state: "done" });
    expect(pathwayAssessment({ ...bare, site: { ...bare.site, pathway_decision: null } }, evalOf(bare))).toMatchObject({ state: "gap", text: expect.stringContaining("Pathway not ranked – add a sale price") });
  });

  it("a price with no floor area is for the product when it was set: before the adoption, or since", async () => {
    const e = await earlwood();
    const a = adopt({ ...e, scenario: { ...e.scenario!, sale_price: null } }).bundle;
    const now = (a.scenario!.inputs as Record<string, number>).gfaEach;
    expect(now).not.toBe(154);
    expect(priceArea(a)).toEqual({ gfa: 154, confirmed: false });
    // Adopting before D2 wrote a price at the adopted size, so one typed over it is for that size too.
    const d = a.site.pathway_decision as Record<string, Record<string, object>>;
    const old = { ...a, site: { ...a.site, pathway_decision: { ...d, wrote: { ...d.wrote, inputs: { ...d.wrote.inputs, priceOverride: 3_354_849 } } } as never } };
    expect(priceArea(old)).toEqual({ gfa: now, confirmed: false });
    const at = (iso: string) => priceArea({ ...a, scenario: { ...a.scenario!, sale_price: { choice: "typed", price: (a.scenario!.inputs as Record<string, number>).priceOverride, gfa: null, reason: null, by: null, at: iso } } });
    expect([at("2020-01-01T00:00:00.000Z")?.gfa, at("2099-01-01T00:00:00.000Z")?.gfa]).toEqual([154, now]);
  });

  it("adopting another option starts from the site's own values, so Undo goes all the way back", async () => {
    const b = applyEdit(await earlwood(), { facts: { lmr: { value: "inside", checkedOn: "2026-12-18" } } }, CTX).bundle;
    const first = adopt(b, "dual_occ_torrens:DA", "Simpler").bundle;
    const second = adopt(first, "dual_occ_torrens:LMR").bundle;
    expect(adoptedOf(second)!.route).toBe("LMR");
    expect(inputs(second).mSell).toBe(inputs(adopt(b, "dual_occ_torrens:LMR").bundle).mSell);
    expect(buildEngineRequest(second).site.frontageBasis).toBe("width");
    const u = planUndo(second)!.bundle;
    expect(u.scenario).toEqual({ ...b.scenario, dev_pathway: null });
    expect(readControls(u.site.controls, PACKS)).toEqual(readControls(b.site.controls, PACKS));
  });

  it("complying development: no variations, the floor area formula, and 3 months more to sell", async () => {
    // Earlwood with a survey showing 15.2 m at the building line.
    const b = await earlwood();
    const facts = { ...(b.site.facts as Record<string, Record<string, unknown>>) };
    facts.widthAtBuildingLine = { ...facts.widthAtBuildingLine, value: [{ setbackM: 4.5, widthM: 15.2 }, { setbackM: 6, widthM: 15.2 }], authority: "plan", accepted: true };
    b.site = { ...b.site, facts: facts as Json, variations: { frontage: { clause: "c", note: "n", setBy: "u", setAt: AT } } };
    const ev = evalOf(b);
    expect(ev.ranking).toContain("dual_occ_torrens:CDC");
    const a = adopt(b, "dual_occ_torrens:CDC", ev.ranking[0] === "dual_occ_torrens:CDC" ? null : "Faster").bundle;
    expect(a.site.variations).toEqual({});
    expect(planUndo(a)!.sitePatch.variations).toEqual(b.site.variations);
    const req = buildEngineRequest(a);
    // 25% of 624 m² plus 300 m².
    expect(req.site).toMatchObject({ frontage: 15.2, frontageBasis: "width", maxGfa: 456 });
    expect(controlKeysFor(a)).not.toContain("maxFSR");
    expect(unconfirmedKeys(a)).not.toContain("frontage");
    expect(inputs(a)).toMatchObject({ gfaEach: 228, mApprove: 2, mSell: (buildEngineRequest(b).inputs.mSell as number) + 3 });
    expect(pathwayDrift(a, evalOf(a))).toBeNull();
  });
});
