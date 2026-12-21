/**
 * Package C2a: contributions, quotes and lender terms against the plan's
 * worked example (docs/plans/package-c2a-money.md §2): a duplex bought at
 * $1.65m, 2 × 180 m² at $3,400/m², selling at $2.4m each, spec defaults.
 */
import { describe, expect, it } from "vitest";
import { runFeasibility } from "../engine/index";
import { additionalDwellings, contributionFlags, contributionsJson, HISTORY_MAX, hpcBasis, planUndoContributions, parseItems, planContributions, readContributions, startingItems, suggestedItems, totalOf } from "./contributions";
import { buildEngineRequest } from "./engine-request";
import { appliedTerms, draftOf, termsChanges, feesDollars, noContacts, parseTerms, planTerms, planUndoTerms, solveTerms, termsColumns, termsFlags, type TermsDraft } from "./lender";
import { appliedText, buildBasis, buildLines, draftOfQuote, exGst, HAZMAT_ITEM, linkedAllowance, parseDraft, quoteSummary, planQuote, planUndoQuote, quoteChanges, quoteFlags, readApplied, versionsOf, type QuoteDraft } from "./quotes";
import { requestHash } from "./results";
import { benchmarkBundle } from "./test-bundle";
import type { Json, QuoteRow, SiteBundle, TermsRow } from "./types";

const ctx = { userId: "u1", at: "2026-12-21T00:00:00.000Z" };
const TODAY = "2026-12-21";
const BASE = { scenario: "Sell both", purchase: 1650000, buildRate: 3400, gfaEach: 180, contrib: 33000, external: 80000, extras: 0, priceOverride: 2400000 };

function example(inputs: Record<string, unknown> = {}, site: Partial<SiteBundle["site"]> = {}): SiteBundle {
  const b = benchmarkBundle(0, { site, orgDefaults: {} });
  return { ...b, scenario: { ...b.scenario!, inputs: { ...BASE, ...inputs } as Json } };
}
const withInputs = (b: SiteBundle, inputs: Record<string, unknown>, checks?: Record<string, unknown> | null): SiteBundle => ({
  ...b,
  scenario: { ...b.scenario!, inputs: inputs as Json },
  site: checks ? { ...b.site, checks: checks as Json } : b.site,
});
const figures = (b: SiteBundle) => {
  const a = runFeasibility("duplex", buildEngineRequest(b) as never).analysis;
  return { tdc: Math.round(a.totalDevelopmentCost), margin: Number((a.marginOnCost * 100).toFixed(2)), rlv: Math.round(a.residualLandValueAtTarget), equity: Math.round(a.equity) };
};
const draft = (d: Partial<QuoteDraft>): QuoteDraft => ({ scope: "build", amount: null, gst: null, floorArea: null, issued: null, expires: null, includes: [], hazmat: null, allowance: null, ...d });
const quoteRow = (over: Partial<QuoteRow>): QuoteRow => ({
  id: "q1", site_id: "s", document_id: null, run_id: null, scope: "build", amount_stated: null, gst_basis: null, amount_ex_gst: null, floor_area_m2: null, lines: [], inclusions: [], exclusions: [], issued_on: null, expires_on: null, allowance_item: null, status: "applied", applied: null, created_at: ctx.at, updated_at: ctx.at, ...over,
});
function applyQuote(b: SiteBundle, d: QuoteDraft, id = "q1"): { bundle: SiteBundle; row: QuoteRow } {
  const p = planQuote(b, d, ctx);
  if (!p.ok) throw new Error(p.error);
  const row = quoteRow({ id, scope: d.scope, amount_stated: d.amount, gst_basis: d.gst, amount_ex_gst: p.plan.amountExGst, floor_area_m2: d.floorArea, expires_on: d.expires, allowance_item: d.allowance?.item ?? null, applied: p.plan.record as unknown as Json });
  const quotes = (b.quotes ?? []).map((q) => (q.id === p.plan.supersedes?.id ? { ...q, status: "superseded" as const } : q));
  return { bundle: { ...withInputs(b, p.plan.inputs, p.plan.checks), quotes: [...quotes, row] }, row };
}

/** Undo as the app does it: the inputs and checklist, then the statuses. */
function undo(b: SiteBundle, row: QuoteRow): { bundle: SiteBundle } {
  const u = planUndoQuote(b, row)!;
  const quotes = b.quotes!.map((q) => (q.id === row.id ? { ...q, status: "withdrawn" as const } : q.id === u.restores?.id ? { ...q, status: "applied" as const } : q));
  const raw = b.scenario!.inputs as Record<string, unknown>;
  return { bundle: { ...withInputs(b, u.inputs ?? raw, u.checks), quotes } };
}

describe("the worked example", () => {
  it("starts where the plan does", () => {
    expect(figures(example())).toMatchObject({ tdc: 3735803, margin: 17.39, rlv: 1573851, equity: 1061592 });
  });
});

const ROUTE = "DA";
const snap = { inputs: {}, controls: {}, variations: {}, meta: {} };
const decision = (pathway: string) => ({ pathway, route: ROUTE, before: snap, wrote: { ...snap, rules: { values: {} } } }) as unknown as Json;

describe("contributions", () => {
  it("a duplex replaces one house: one additional dwelling", () => {
    expect(additionalDwellings(example())).toBe(1);
  });

  it("HPC follows the pathway: the lot rate for a Torrens subdivision, with the medium-density rate beside it", () => {
    const hpc = suggestedItems(example(), TODAY).find((s) => s.id === "hpc")!;
    expect((example().scenario!.product as { title: string }).title).toBe("Torrens");
    expect(hpcBasis(example())).toBe("lot");
    expect(hpc).toMatchObject({ amount: 13000, basis: "fixed", status: "VERIFY", rateLabel: "Lot rate", sourceUrl: expect.stringMatching(/^https:\/\/www\.planning\.nsw\.gov\.au/) });
    expect(hpc.alternative).toMatchObject({ label: "Medium-density rate", amount: 10833 });
  });

  it("HPC: strata takes the lot rate too; only a dual occupancy without subdivision starts at the medium-density rate", () => {
    const of = (product: Record<string, unknown>) => { const b = example(); return { ...b, scenario: { ...b.scenario!, product: product as Json } }; };
    expect(hpcBasis(of({ ...(example().scenario!.product as object), title: "Strata" }))).toBe("lot");
    const none = of({ ...(example().scenario!.product as object), title: undefined });
    expect(hpcBasis(none)).toBe("mediumDensity");
    expect(suggestedItems(none, TODAY).find((s) => s.id === "hpc")).toMatchObject({ amount: 10833, rateLabel: "Medium-density rate", alternative: { label: "Lot rate", amount: 13000 } });
  });

  it("HPC: an adopted pathway (dual occupancy or semi-detached, both Torrens) takes the lot rate", () => {
    const b = example();
    const adopted = { ...b, scenario: { ...b.scenario!, dev_pathway: "semi_torrens", product: {} as Json }, site: { ...b.site, pathway_decision: decision("semi_torrens") } };
    expect(hpcBasis(adopted as SiteBundle)).toBe("lot");
    const dual = { ...adopted, scenario: { ...adopted.scenario, dev_pathway: "dual_occ_torrens" }, site: { ...b.site, pathway_decision: decision("dual_occ_torrens") } };
    expect(hpcBasis(dual as SiteBundle)).toBe("lot");
  });

  it("amend and Undo: each save keeps the one before; Undo steps back one save, then to the single figure", () => {
    const b = example();
    const first = startingItems(b, TODAY);
    const one = planContributions(b, first, ctx);
    expect(one.contributions.history).toEqual([{ items: null, contrib: 33000, by: null, at: null, changes: [] }]);
    expect(one.contributions.changes).toEqual(["Itemised: $33,000 (was $33,000)"]);
    const b1 = withInputs({ ...b, scenario: { ...b.scenario!, contributions: contributionsJson(one.contributions) as Json } }, one.inputs);
    const edited = first.map((i) => (i.id === "council" ? { ...i, amount: 25000 } : i));
    const two = planContributions(b1, edited, ctx);
    expect(two.contributions.changes).toEqual(["Council contributions (s7.11 or s7.12) $20,000 → $25,000"]);
    expect(two.total).toBe(38000);
    const b2 = withInputs({ ...b1, scenario: { ...b1.scenario!, contributions: contributionsJson(two.contributions) as Json } }, two.inputs);
    const u = planUndoContributions(b2)!;
    expect(u.inputs.contrib).toBe(33000);
    expect(u.contributions!.items).toEqual(first);
    const b3 = withInputs({ ...b2, scenario: { ...b2.scenario!, contributions: contributionsJson(u.contributions!) as Json } }, u.inputs);
    const u2 = planUndoContributions(b3)!;
    expect(u2.contributions).toBeNull();
    expect(u2.inputs.contrib).toBe(33000);
    expect(planUndoContributions({ ...b3, scenario: { ...b3.scenario!, contributions: null } })).toBeNull();
    // A figure changed since the list was saved stays.
    expect(planUndoContributions(withInputs(b2, { ...two.inputs, contrib: 1 }))!.kept).toEqual(["contrib"]);
  });

  it("history is capped", () => {
    let b = example();
    for (let n = 0; n < HISTORY_MAX + 3; n++) {
      const p = planContributions(b, startingItems(b, TODAY).map((i) => ({ ...i, amount: i.amount + n })), ctx);
      b = withInputs({ ...b, scenario: { ...b.scenario!, contributions: contributionsJson(p.contributions) as Json } }, p.inputs);
    }
    expect(readContributions(b.scenario!.contributions)!.history).toHaveLength(HISTORY_MAX);
  });

  it("with no rule pack: today's figure, less the HPC, as the council's line", () => {
    const items = startingItems(example(), TODAY);
    expect(items.map((i) => [i.id, i.amount])).toEqual([
      ["council", 33000 - 13000],
      ["hpc", 13000],
    ]);
    expect(totalOf(items)).toBe(33000);
  });

  it("saving writes the total to the one figure the engine reads", () => {
    const parsed = parseItems([
      { id: "s711", label: "s7.11 contribution", amount: 20000, basis: "fixed", source: "Inner West plan", checked: "2026-12-20" },
      { id: "hpc", label: "HPC", amount: 10833, basis: "fixed", source: "HPC Order 2024", sourceUrl: "https://example.org/x", checked: TODAY },
      { id: "bond", label: "Tree bond", amount: 5000, basis: "bond", source: "Council fees", checked: TODAY },
    ], TODAY);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const p = planContributions(example(), parsed.value, ctx);
    expect(p.total).toBe(30833);
    const after = withInputs(example(), p.inputs);
    expect(figures(after)).toMatchObject({ tdc: 3733482, margin: 17.47, rlv: 1576030 });
    expect(contributionFlags({ ...after, scenario: { ...after.scenario!, contributions: p.contributions as unknown as Json } })).toEqual([]);
  });

  it("refuses an item without a source or date, and a future date", () => {
    const r = parseItems([{ label: "x", amount: -1, basis: "nope", source: "", checked: "2027-01-01" }], TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/name it.*amount.*kind.*where.*date/);
  });

  it("flags a figure that no longer matches the list", () => {
    const b = example({ contrib: 40000 });
    const saved = { items: [{ id: "a", label: "A", amount: 30833, basis: "fixed", source: "x", sourceUrl: null, checked: TODAY }], by: "u", at: ctx.at };
    const flags = contributionFlags({ ...b, scenario: { ...b.scenario!, contributions: saved as unknown as Json } });
    expect(flags.map((f) => f.kind)).toEqual(["mismatch"]);
  });

  it("an untouched site has no list and sends the same request", () => {
    expect(readContributions(example().scenario!.contributions)).toBeNull();
    expect(contributionFlags(example())).toEqual([]);
  });
});

describe("quotes", () => {
  it("demolition $38,500 with a $15,000 hazmat allowance (the asbestos item, construction, not firm)", () => {
    const parsed = parseDraft({ scope: "demolition", amount: 38500, gst: "ex", hazmat: { mode: "allowance", cost: 15000 } }, TODAY);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const { bundle } = applyQuote(example(), parsed.value);
    expect(buildEngineRequest(bundle).inputs.demo).toBe(38500);
    expect(buildEngineRequest(bundle).checks[HAZMAT_ITEM]).toMatchObject({ s: "Issue", sev: "allow", cost: 15000, months: 0, phase: "construction" });
    expect(buildEngineRequest(bundle).checks[HAZMAT_ITEM]?.firm).toBeUndefined();
    expect(figures(bundle)).toMatchObject({ tdc: 3743916, margin: 17.14, rlv: 1566233 });
  });

  it("a line of the quote firms the hazmat allowance, and isn't counted twice", () => {
    const { bundle } = applyQuote(example(), draft({ scope: "demolition", amount: 60500, gst: "ex", hazmat: { mode: "line", amount: 22000 } }));
    const req = buildEngineRequest(bundle);
    expect(req.inputs.demo).toBe(38500);
    expect(req.checks[HAZMAT_ITEM]).toMatchObject({ cost: 22000, firm: true });
    expect(figures(bundle).margin).toBe(16.92);
  });

  it("a build quote inc GST replaces the rate, with what it includes set to zero", () => {
    expect(exGst(1595000, "inc")).toBe(1450000);
    const { bundle } = applyQuote(example(), draft({ amount: 1595000, gst: "inc", includes: ["external", "prelims"], floorArea: 360 }));
    const b = buildBasis(bundle)!;
    expect(b).toMatchObject({ external: 0, prelims: 0 });
    expect(buildLines(b)).toBeCloseTo(1450000, 0);
    expect(figures(bundle)).toMatchObject({ tdc: 3811451, margin: 15.06, rlv: 1502826 });
    expect(quoteFlags(bundle, TODAY)).toEqual([]);
  });

  it("without the ticks, external works and preliminaries would be counted twice", () => {
    const { bundle } = applyQuote(example(), draft({ amount: 1450000, gst: "ex" }));
    expect(buildLines(buildBasis(bundle)!)).toBeCloseTo(1450000, 0);
    expect(buildEngineRequest(bundle).inputs.external).toBe(80000);
  });

  it("notes a quote for another floor area", () => {
    const p = planQuote(example(), draft({ amount: 1450000, gst: "ex", includes: ["external", "prelims"], floorArea: 380 }), ctx);
    expect(p.ok && p.plan.notes[0]).toMatch(/380 m².*360 m²/);
  });

  it("refuses a quote smaller than what's left in the model", () => {
    expect(planQuote(example(), draft({ amount: 50000, gst: "ex" }), ctx)).toMatchObject({ ok: false });
  });

  it("GST must be known, and hazmat must be answered", () => {
    const r = parseDraft({ scope: "demolition", amount: 40000 }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/GST.*Hazmat/);
  });

  it("Undo puts back exactly what was there: the same request hash", () => {
    const start = example();
    const { bundle, row } = applyQuote(start, draft({ amount: 1595000, gst: "inc", includes: ["external", "prelims"] }));
    const undo = planUndoQuote(bundle, row)!;
    expect(undo.kept).toEqual([]);
    expect(requestHash(buildEngineRequest(withInputs(bundle, undo.inputs!)))).toBe(requestHash(buildEngineRequest(start)));
  });

  it("Undo keeps a value changed since", () => {
    const { bundle, row } = applyQuote(example(), draft({ amount: 1450000, gst: "ex", includes: ["external"] }));
    const edited = withInputs(bundle, { ...(bundle.scenario!.inputs as Record<string, unknown>), external: 5000 });
    const undo = planUndoQuote(edited, row)!;
    expect(undo.kept).toEqual(["external"]);
    expect((undo.inputs as Record<string, unknown>).buildRate).toBe(3400);
  });

  it("a second build quote supersedes the first; Undo steps back one version at a time", () => {
    const start = example();
    const one = applyQuote(start, draft({ amount: 1450000, gst: "ex", includes: ["external", "prelims"] }), "q1");
    const two = applyQuote(one.bundle, draft({ amount: 1500000, gst: "ex", includes: ["prelims"] }), "q2");
    expect(two.bundle.quotes!.map((q) => q.status)).toEqual(["superseded", "applied"]);
    expect(readApplied(two.row.applied)!.previous).toBe("q1");
    expect(buildEngineRequest(two.bundle).inputs.external).toBe(80000); // the first quote's zero went back
    const back = undo(two.bundle, two.row);
    expect(back.bundle.quotes!.map((q) => q.status)).toEqual(["applied", "withdrawn"]);
    expect(requestHash(buildEngineRequest(back.bundle))).toBe(requestHash(buildEngineRequest(one.bundle)));
    const again = undo(back.bundle, back.bundle.quotes![0]);
    expect(requestHash(buildEngineRequest(again.bundle))).toBe(requestHash(buildEngineRequest(start)));
  });

  it("amend: a demolition quote with its own hazmat allowance can be amended, and Undo puts the first version back", () => {
    const start = example();
    const one = applyQuote(start, draft({ scope: "demolition", amount: 22000, gst: "ex", expires: "2027-03-01", hazmat: { mode: "allowance", cost: 8000 } }), "q1");
    const was = draftOfQuote(one.row);
    expect(was).toMatchObject({ scope: "demolition", amount: 22000, gst: "ex", expires: "2027-03-01", hazmat: { mode: "allowance", cost: 8000 } });
    const amended = { ...was, amount: 24200, gst: "inc" as const, hazmat: { mode: "allowance" as const, cost: 9000 } };
    const two = applyQuote(one.bundle, amended, "q2");
    expect(buildEngineRequest(two.bundle).inputs.demo).toBe(22000);
    expect(buildEngineRequest(two.bundle).checks[HAZMAT_ITEM]).toMatchObject({ cost: 9000 });
    expect(quoteChanges(one.row, { draft: amended, inclusions: [], exclusions: [], record: readApplied(two.row.applied)! })).toEqual(["Amount $22,000 ex GST → $24,200 inc GST", "Asbestos / hazmat: $8,000 allowance · Construction → $9,000 allowance · Construction"]);
    const back = undo(two.bundle, two.row);
    expect(buildEngineRequest(back.bundle).checks[HAZMAT_ITEM]).toMatchObject({ cost: 8000 });
    expect(requestHash(buildEngineRequest(back.bundle))).toBe(requestHash(buildEngineRequest(one.bundle)));
    expect(versionsOf(two.bundle.quotes!, two.row).map((v) => v.id)).toEqual(["q2", "q1"]);
  });

  it("amend: a build quote's includes come back in the form, and an amend that drops one puts its value back", () => {
    const start = example();
    const one = applyQuote(start, draft({ amount: 1450000, gst: "ex", includes: ["external", "prelims"] }), "q1");
    expect(draftOfQuote(one.row).includes.sort()).toEqual(["external", "prelims"]);
    const two = applyQuote(one.bundle, { ...draftOfQuote(one.row), includes: ["prelims"] }, "q2");
    expect(buildEngineRequest(two.bundle).inputs.external).toBe(80000);
    const back = undo(two.bundle, two.row);
    expect(buildEngineRequest(back.bundle).inputs.external).toBe(0);
    expect(requestHash(buildEngineRequest(back.bundle))).toBe(requestHash(buildEngineRequest(one.bundle)));
  });

  it("firm-up: a report's figure replaces the estimate and clears the To resolve item's cause", () => {
    const est = { [HAZMAT_ITEM]: { s: "Issue", sev: "allow", n: "Hazmat estimate", cost: 15000, months: 0, phase: "construction" } };
    const b = withInputs(example({ demo: 38500 }), { ...BASE, demo: 38500 }, est);
    const parsed = parseDraft({ scope: "allowance", amount: 22000, gst: "ex", allowance: { item: HAZMAT_ITEM, choice: "use", months: 0, phase: "construction", note: "Hazmat survey: removal quoted" } }, TODAY);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const { bundle } = applyQuote(b, parsed.value);
    expect(buildEngineRequest(bundle).checks[HAZMAT_ITEM]).toMatchObject({ cost: 22000, firm: true });
    expect(figures(bundle).margin).toBe(16.92);
  });

  it("firm-up: the estimate stands, or the item is cleared, or it's a deal-breaker", () => {
    const est = { [HAZMAT_ITEM]: { s: "Issue", sev: "allow", n: "Estimate", cost: 15000, months: 0, phase: "construction" } };
    const b = withInputs(example(), BASE, est);
    const a = (choice: string) => ({ scope: "allowance" as const, amount: null, gst: null, allowance: { item: HAZMAT_ITEM, choice: choice as never, months: 0, phase: "construction", note: "Report read" } });
    expect(buildEngineRequest(applyQuote(b, draft(a("stands"))).bundle).checks[HAZMAT_ITEM]).toMatchObject({ cost: 15000, firm: true });
    expect(buildEngineRequest(applyQuote(b, draft(a("clear"))).bundle).checks[HAZMAT_ITEM]).toEqual({ s: "Clear / complies", n: "Report read" });
    expect(buildEngineRequest(applyQuote(b, draft(a("stop"))).bundle).checks[HAZMAT_ITEM]).toMatchObject({ s: "Issue", sev: "stop" });
    expect(planQuote(example(), draft(a("stands")), ctx)).toMatchObject({ ok: false });
  });

  it("flags an expired quote (still used), and a model that moved", () => {
    const { bundle } = applyQuote(example(), draft({ amount: 1450000, gst: "ex", includes: ["external", "prelims"], expires: "2026-12-01" }));
    expect(quoteFlags(bundle, TODAY).map((f) => f.kind)).toEqual(["expired"]);
    const bigger = withInputs(bundle, { ...(bundle.scenario!.inputs as Record<string, unknown>), gfaEach: 200 });
    expect(quoteFlags(bigger, TODAY).map((f) => f.kind)).toEqual(["expired", "drift"]);
  });
});

describe("lender terms", () => {
  const TERMS: TermsDraft = { lender: "Example Bank", limit: 2500000, lcr: 75, lcrBasis: "incl_finance", lvr: 65, lvrBasis: "grv_inc_gst", rate: 9.25, estabPct: 1.5, linePct: 1, fees: [{ label: "Valuation and legal", amount: 8000, percent: null }], term: 15, presales: null, equity: null, conditions: [], issued: "2026-12-10", expires: "2027-01-31" };

  it("fees in dollars: 1.5% + 1% a year on the limit for 15 months, plus $8,000", () => {
    expect(feesDollars(TERMS, 0, 15)).toBeCloseTo(76750, 6);
  });

  it("the largest share that fits every limit: here the facility limit binds", () => {
    const r = solveTerms(example(), TERMS);
    if (!r.ok) throw new Error(r.error);
    expect(r.solved).toMatchObject({ share: 63.8, rate: 9.25, binding: "limit" });
    expect(r.solved.loan).toBeLessThanOrEqual(2500000);
    expect(r.solved.fees).toBeCloseTo(76750, 0);
    const { inputs } = planTerms(example(), r.solved, ctx);
    expect(figures(withInputs(example(), inputs))).toMatchObject({ tdc: 3777624, margin: 16.1, rlv: 1536173, equity: 1280988 });
  });

  it("each limit can bind", () => {
    const bind = (d: Partial<TermsDraft>) => {
      const r = solveTerms(example(), { ...TERMS, ...d });
      return r.ok ? r.solved.binding : r.error;
    };
    expect(bind({ limit: null, lvr: null, lcr: 60 })).toBe("lcr");
    expect(bind({ limit: null, lcr: null, lvr: 50 })).toBe("lvr");
    expect(bind({ limit: 2000000 })).toBe("limit");
  });

  it("Undo restores the inputs exactly", () => {
    const r = solveTerms(example(), TERMS);
    if (!r.ok) throw new Error(r.error);
    const p = planTerms(example(), r.solved, ctx);
    const row = { id: "t1", applied: p.record as unknown as Json, ...termsColumns(TERMS) } as unknown as TermsRow;
    const after: SiteBundle = { ...withInputs(example(), p.inputs), lenderTerms: [row] };
    after.scenario = { ...after.scenario!, lender_terms_id: "t1" };
    expect(appliedTerms(after)?.id).toBe("t1");
    const undo = planUndoTerms(after, row)!;
    expect(requestHash(buildEngineRequest(withInputs(after, undo.inputs)))).toBe(requestHash(buildEngineRequest(example())));
    expect(termsFlags(after, TODAY)).toEqual([]);
    expect(termsFlags(after, "2027-02-01").map((f) => f.kind)).toEqual(["expired"]);
    const longer = withInputs(after, { ...p.inputs, mBuild: 14 });
    expect(termsFlags(longer, TODAY).map((f) => f.kind)).toContain("term");
    expect(draftOf(row).lender).toBe("Example Bank");
  });

  it("amend: new terms link to the old; Undo steps back to the old terms, then to the defaults", () => {
    const apply = (b: SiteBundle, d: TermsDraft, id: string) => {
      const s = solveTerms(b, d);
      if (!s.ok) throw new Error(s.error);
      const p = planTerms(b, s.solved, ctx);
      const row = { id, applied: p.record as unknown as Json, ...termsColumns(d) } as unknown as TermsRow;
      const next: SiteBundle = { ...withInputs(b, p.inputs), lenderTerms: [...(b.lenderTerms ?? []), row] };
      next.scenario = { ...next.scenario!, lender_terms_id: id };
      return { bundle: next, row };
    };
    const one = apply(example(), TERMS, "t1");
    const amended = { ...TERMS, rate: 8.75, expires: "2027-03-31" };
    const two = apply(one.bundle, amended, "t2");
    expect(readApplied(two.row.applied)!.previous).toBe("t1");
    expect(termsChanges(draftOf(one.row), amended)).toEqual(["Rate 9.25% → 8.75%", "Valid until 2027-01-31 → 2027-03-31"]);
    const u = planUndoTerms(two.bundle, two.row)!;
    expect(u.restores?.id).toBe("t1");
    const back = { ...withInputs(two.bundle, u.inputs), scenario: { ...two.bundle.scenario!, inputs: u.inputs as Json, lender_terms_id: "t1" } };
    expect(requestHash(buildEngineRequest(back))).toBe(requestHash(buildEngineRequest(one.bundle)));
    const u2 = planUndoTerms(back, one.row)!;
    expect(u2.restores).toBeNull();
    expect(requestHash(buildEngineRequest(withInputs(back, u2.inputs)))).toBe(requestHash(buildEngineRequest(example())));
    expect(versionsOf(two.bundle.lenderTerms!, two.row).map((v) => v.id)).toEqual(["t2", "t1"]);
  });

  it("needs a rate and a limit; strips an officer's details but keeps the lender", () => {
    const r = parseTerms({ lvr: 65 }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/Loan to value.*GST.*Interest rate/);
    expect(noContacts("Example Bank Pty Ltd, contact Ms Jane Citizen on 0412 345 678 or jane@bank.example", 200)).toBe("Example Bank Pty Ltd, contact [removed] on [removed] or [removed]");
  });
});

describe("wiring (To resolve, the list, readings)", () => {
  it("expired quotes are flagged, link to Prior to offer and need no Full feasibility step", async () => {
    const { toResolve } = await import("./to-resolve");
    const { stepOfField } = await import("./routes");
    const { bundle } = applyQuote(example(), draft({ scope: "demolition", amount: 22000, gst: "ex", expires: "2026-12-01", hazmat: { mode: "included" } }));
    const items = toResolve(bundle, null, { today: TODAY }).items.filter((i) => i.id.startsWith("flags:quote:"));
    expect(items).toEqual([expect.objectContaining({ id: "flags:quote:q1:expired", field: "quotes", href: expect.stringMatching(/\/prior#quotes$/) })]);
    expect(stepOfField("quotes")).toBeNull();
    expect(stepOfField("contributions")).toBeNull();
    expect(stepOfField("lenderTerms")).toBeNull();
    // Before it expired: no item.
    expect(toResolve(bundle, null, { today: "2026-11-30" }).items.some((i) => i.id.startsWith("flags:quote:"))).toBe(false);
  });

  it("a site with no quotes, terms or list has none of the new items", async () => {
    const { toResolve } = await import("./to-resolve");
    expect(toResolve(example(), null, { today: TODAY }).items.filter((i) => /^flags:(contrib|quote|terms):/.test(i.id))).toEqual([]);
  });

  it("the list's basis moves with a quote, and when one expires, but not for sites without any", async () => {
    const { listBasis } = await import("./list-block");
    const b = example();
    const ref = { id: "q1", updated_at: ctx.at, expires_on: "2026-12-31" };
    expect(listBasis({ ...b, quotes: [] }, null, TODAY)).toBe(listBasis(b, null, TODAY));
    expect(listBasis({ ...b, lenderTerms: [] }, null, TODAY)).toBe(listBasis(b, null, TODAY));
    const withQuote = listBasis({ ...b, quotes: [ref] }, null, TODAY);
    expect(withQuote).not.toBe(listBasis(b, null, TODAY));
    // The day after it expires, the basis moves (To resolve gains an item); a site with no quotes doesn't.
    expect(listBasis(b, null, "2026-12-31")).toBe(listBasis(b, null, "2027-01-01"));
    expect(listBasis({ ...b, quotes: [ref] }, null, "2026-12-31")).not.toBe(listBasis({ ...b, quotes: [ref] }, null, "2027-01-01"));
  });

  it("a money reading waits for one decision, then nothing", async () => {
    const { openFindings, hasReading } = await import("./document-review");
    const { validateMoney } = await import("../documents/money");
    const { QUOTE_ANSWER } = await import("../documents/test-documents");
    const money = validateMoney(QUOTE_ANSWER, [1, 2], "quote").output;
    const step = { schema: 1, promptVersion: "c2a.1", model: "m", fallbackModel: null, kind: "quote" as const, pages: [1, 2], output: null, money, issues: [], review: null };
    expect(openFindings(step as never)).toBe(1);
    expect(hasReading(step as never)).toBe(true);
    expect(openFindings({ ...step, review: { at: ctx.at, by: "u1", items: [] } } as never)).toBe(0);
    expect(hasReading({ ...step, money: null } as never)).toBe(false);
  });

  it("the reading's starting forms come from what was read", async () => {
    const { quoteDraftFrom, termsDraftFrom } = await import("./money-run");
    const { validateMoney } = await import("../documents/money");
    const { QUOTE_ANSWER, TERMS_ANSWER, REPORT_ANSWER } = await import("../documents/test-documents");
    const q = quoteDraftFrom(validateMoney(QUOTE_ANSWER, [1, 2], "quote").output);
    expect(q).toMatchObject({ scope: "demolition", amount: 38500, gst: "inc", expires: "2026-12-31", hazmat: { mode: "included" } });
    const t = termsDraftFrom(validateMoney(TERMS_ANSWER, [1, 2], "term_sheet").output);
    expect(parseTerms(t, TODAY).ok).toBe(true);
    expect(t).toMatchObject({ lender: "Example Lending Pty Ltd", limit: 2400000, rate: 9.5, term: 24 });
    const r = quoteDraftFrom(validateMoney(REPORT_ANSWER, [1, 2, 3], "report").output);
    expect(r).toMatchObject({ scope: "allowance", amount: 8800, gst: "inc", allowance: { choice: "use" } });
  });
});

describe("a quote's linked allowance (preview feedback)", () => {
  const demo = (hazmat: QuoteDraft["hazmat"]) => draft({ scope: "demolition", amount: 38500, gst: "ex", hazmat });

  it("shows the asbestos allowance under the demolition quote, with the sum", () => {
    const one = applyQuote(example(), demo({ mode: "allowance", cost: 15000 }));
    expect(linkedAllowance(one.bundle, one.row)).toMatchObject({ item: HAZMAT_ITEM, state: "allowance", cost: 15000, fromQuote: true, firmedBy: null, text: "Asbestos / hazmat: $15,000 allowance · Construction · Not yet firmed up" });
    expect(quoteSummary(one.bundle, one.row)).toBe("Demolition $38,500 + $15,000 asbestos allowance = $53,500 ex GST");
    expect(appliedText(demo({ mode: "allowance", cost: 15000, phase: "construction", months: 0 }), { inputs: {}, amountExGst: 38500, record: readApplied(one.row.applied)! })).toEqual([
      "Demolition $38,500 ex GST",
      "Asbestos / hazmat: $15,000 allowance · Construction",
    ]);
  });

  it("a line of the quote firms it up; included says so; the demolition figure leaves the line out", () => {
    const line = applyQuote(example(), demo({ mode: "line", amount: 4000 }));
    expect(linkedAllowance(line.bundle, line.row)).toMatchObject({ state: "firm", text: "Asbestos / hazmat: $4,000 in the quote · Construction · Firmed up: a line of this quote" });
    expect(quoteSummary(line.bundle, line.row)).toBe("Demolition $34,500 + $4,000 asbestos in the quote = $38,500 ex GST");
    const inc = applyQuote(example(), demo({ mode: "included" }));
    expect(linkedAllowance(inc.bundle, inc.row)).toMatchObject({ state: "included", text: "Asbestos / hazmat: in the demolition price" });
    expect(quoteSummary(inc.bundle, inc.row)).toBe("Demolition $38,500 ex GST, asbestos included");
  });

  it("Amend changes the allowance's amount, phase and time; the history says so; Undo steps back", () => {
    const one = applyQuote(example(), demo({ mode: "allowance", cost: 15000 }));
    const start = draftOfQuote(one.row);
    expect(start.hazmat).toEqual({ mode: "allowance", cost: 15000, phase: "construction", months: 0 });
    const parsed = parseDraft({ ...start, hazmat: { mode: "allowance", cost: 18000, phase: "approval", months: 2 } }, TODAY);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const two = applyQuote(one.bundle, parsed.value, "q2");
    expect(buildEngineRequest(two.bundle).checks[HAZMAT_ITEM]).toMatchObject({ cost: 18000, phase: "approval", months: 2, n: buildEngineRequest(one.bundle).checks[HAZMAT_ITEM]?.n });
    expect(buildEngineRequest(two.bundle).inputs.demo).toBe(38500);
    expect(linkedAllowance(two.bundle, two.row)!.text).toBe("Asbestos / hazmat: $18,000 allowance · Approval · 2 months · Not yet firmed up");
    expect(quoteChanges(one.row, { draft: parsed.value, inclusions: [], exclusions: [], record: readApplied(two.row.applied)! })).toEqual([
      "Asbestos / hazmat: $15,000 allowance · Construction → $18,000 allowance · Approval · 2 months",
    ]);
    const back = undo(two.bundle, two.row);
    expect(requestHash(buildEngineRequest(back.bundle))).toBe(requestHash(buildEngineRequest(one.bundle)));
  });

  it("parsing refuses a bad phase or time", () => {
    expect(parseDraft({ scope: "demolition", amount: 1000, gst: "ex", hazmat: { mode: "allowance", cost: 500, phase: "later" } }, TODAY).ok).toBe(false);
    expect(parseDraft({ scope: "demolition", amount: 1000, gst: "ex", hazmat: { mode: "allowance", cost: 500, months: 1.5 } }, TODAY).ok).toBe(false);
  });

  it("Firm up: a survey quote on the item shows as firmed up by a quote, under both quotes", () => {
    const one = applyQuote(example(), demo({ mode: "allowance", cost: 15000 }));
    const survey = applyQuote(one.bundle, draft({ scope: "allowance", amount: 12000, gst: "ex", allowance: { item: HAZMAT_ITEM, choice: "use", months: 0, phase: "construction", note: "Hazmat survey: removal quoted" } }), "q2");
    const row = survey.bundle.quotes!.find((q) => q.id === "q1")!;
    expect(linkedAllowance(survey.bundle, row)).toMatchObject({ state: "firm", cost: 12000, changedSince: true, firmedBy: { id: "q2" }, text: "Asbestos / hazmat: $12,000 allowance · Construction · Firmed up by a quote" });
    expect(quoteSummary(survey.bundle, row)).toBe("Demolition $38,500 + $12,000 asbestos (firmed up) = $50,500 ex GST");
    expect(linkedAllowance(survey.bundle, survey.row)).toMatchObject({ item: HAZMAT_ITEM, state: "firm", fromQuote: true });
  });

  it("a build quote links no allowance", () => {
    const b = applyQuote(example(), draft({ scope: "build", amount: 1400000, gst: "ex" }));
    expect(linkedAllowance(b.bundle, b.row)).toBeNull();
    expect(quoteSummary(b.bundle, b.row)).toBeNull();
  });
});
