/**
 * Every To resolve item's and gate item's "Go to it" must land on something: an anchor, and an
 * element with that id on the page it names. Renders each Full feasibility
 * step (the editor and the read-only view) and the quick screen on the
 * server, as the page does, and looks for the id in the HTML. Items that
 * point to Prior to offer or a document are checked
 * against the ids those pages' source files set.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { StageEdit } from "./live-stage";
import { benchmarkBundle, sized, CONTROLS } from "@/lib/sites/test-bundle";
import { canCheckLater, withCheckLater, type CheckLaterEntry } from "@/lib/sites/check-later";
import { nearMissKey } from "@/lib/sites/near-misses";
import { validateDocument } from "@/lib/documents/validate";
import { CERTIFICATE_ANSWER } from "@/lib/documents/test-documents";
import { planAdopt } from "@/lib/sites/adopt";
import type { StepDocument } from "@/lib/sites/document-review";
import { planTerms, solveTerms, termsColumns, type TermsDraft } from "@/lib/sites/lender";
import { pathwayEvaluation } from "@/lib/sites/pathways";
import { planQuote } from "@/lib/sites/quotes";
import { ALLOWANCE_ITEM, PRICE_EVIDENCE_ITEM, type ResolveItem } from "@/lib/sites/to-resolve";
import { FULL_STEPS } from "@/lib/sites/routes";
import type { DocumentRunRow, Json, QuoteRow, SiteBundle, TermsRow } from "@/lib/sites/types";

vi.mock("next/navigation", () => import("./test-nav"));
// Server actions: never called while rendering.
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { CASES, quickDone, siteFor } = await import("./test-gate-links");
const { CheckLaterBlank, CheckLaterButton, CheckLaterPanel } = await import("./check-later");
const { LiveStage } = await import("./live-stage");
const { landing, pageHtml, sourceIds, stageOf } = await import("./test-pages");

const AT = "2026-12-07T10:00:00.000Z";
const SOURCE = (s: string) => ({ source: s, sourceUrl: "https://portal.spatial.nsw.gov.au/x", accepted: false, runId: "run-1", at: AT });
const fact = (value: string | number) => ({ value, source: "NSW Planning Portal", sourceUrl: null, authority: "map", accepted: false, runId: "run-1", at: AT, by: null });

/** A site with every kind of site-step item open: researched values, checklist items, facts, controls and measurements unconfirmed. */
function unconfirmedSite(mode: "full" | "screening"): SiteBundle {
  const b = benchmarkBundle(1, {
    site: {
      status: mode,
      address: "43 Prince Edward Avenue, Earlwood",
      lot_dp: "1/DP12345",
      council: "Canterbury-Bankstown LEP 2023",
      pathway: "DA",
      lat: -33.92,
      lng: 151.13,
      frontage_accepted: false,
      frontage_source: "Placeholder",
      site_area_accepted: false,
      site_area_source: "Placeholder",
      controls: { ...CONTROLS, maxFSR: { value: 0.5, source: "Research", accepted: false } },
      checks: { "Flood planning area": { s: "Issue", n: "On the map", sev: "deal" } },
      field_meta: {
        location: SOURCE("NSW address point for 43 PRINCE EDWARD AVENUE EARLWOOD, 7 Dec 2026"),
        zone: SOURCE("NSW Planning Portal"),
        council: SOURCE("NSW Planning Portal"),
        lotDp: SOURCE("NSW cadastre"),
        pathway: SOURCE("Research"),
        permissibility: SOURCE("Research"),
        checks: { "Flood planning area": SOURCE("NSW Planning Portal") },
      },
      facts: { localProvisions: fact("Area 2"), lotSizeMap: fact(450), siteType: fact("interior") },
    },
    sales: benchmarkBundle(1).sales.map((s, i) => (i === 0 ? { ...s, source: "claude", accepted: false, licensed: true } : s)),
  });
  return { ...b, scenario: { ...b.scenario!, mode: mode === "full" ? "full" : "quick" } };
}

/** A site with gaps: no address, zone, permissibility or purchase price. */
function gapSite(): SiteBundle {
  return benchmarkBundle(1, { site: { address: null, zone: null, permissibility: null }, inputs: { purchase: undefined } });
}

const pending = (field: string, label: string) => ({ field, label, value: "R3", display: "R3", source: "NSW Planning Portal", sourceUrl: null, current: "R2", outcome: "pending" });

/** A site with flags: not researched, prohibited, failing standards (one with a variation), checklist allowances, a kept dwelling, differences to review, possible duplicates and a lookup (pathway). */
function flagSite(): SiteBundle {
  const sales = benchmarkBundle(1).sales;
  const b = benchmarkBundle(1, {
    site: {
      research_status: "none",
      permissibility: "Prohibited",
      frontage_m: 6,
      controls: { ...CONTROLS, maxHt: { value: 5, source: "LEP", accepted: true } },
      variations: { frontage: { clause: "cl 4.6", note: "Corner lot" } },
      checks: {
        "Bushfire prone land": { s: "Issue", n: "", sev: "allow" },
        "Contamination (previous uses)": { s: "Issue", n: "Old service station next door", sev: "allow", cost: 20000, months: 1, phase: "approval" },
        // Cleared by the s10.7 before D1, though the map shows it.
        "Acid sulfate soils": { s: "Clear / complies", n: "" },
      },
      field_meta: { checks: { "Acid sulfate soils": { ...SOURCE("s10.7 certificate"), accepted: true, authority: "s10.7" } } },
      facts: { certificate: { ...fact(0), authority: "s10.7", value: { date: null, findings: { acidSulfate: { status: "not affected", class: null } } } } },
    },
    inputs: { scenario: "Sell one, keep one", purchase: 9_000_000 },
    sales: [...sales, { ...sales[0], id: "sale-dup" }],
  });
  return {
    ...b,
    planning: { id: "run-p", status: "ok", started_at: AT, finished_at: AT, step_planning: { lookup: { layers: [{ key: "acidSulfate", status: "found", features: [{ LAY_CLASS: "Class 5" }] }] } }, proposals: [pending("zone", "Zone")] as never, updated_at: AT },
    researchRun: { id: "run-r", status: "ok", started_at: AT, finished_at: AT, error: null, steps: {}, step_claude: {}, step_sales: {}, proposals: [pending("zone", "Zone")] as never, updated_at: AT },
  };
}

/** A site with no sales and a value the engine refuses (no gap explains it): "Can't calculate". */
function engineSite(mode: "full" | "screening"): SiteBundle {
  const b = benchmarkBundle(1, { site: { status: mode }, inputs: { buildRate: -5 }, sales: [] });
  return { ...b, scenario: { ...b.scenario!, mode: mode === "full" ? "full" : "quick" } };
}

/** A site with money and a document to look at: an expired quote and term sheet, a contributions list that no longer matches, a reading to review. */
function moneySite(): SiteBundle {
  const ctx = { userId: "u1", at: AT };
  const b = benchmarkBundle(0, { inputs: { contrib: 40000 } });
  const quote = planQuote(b, { scope: "build", amount: 1450000, gst: "ex", floorArea: null, issued: null, expires: "2026-12-01", includes: ["external", "prelims"], hazmat: null, allowance: null }, ctx);
  if (!quote.ok) throw new Error(quote.error);
  const draft: TermsDraft = { lender: "Example Bank", limit: 2500000, lcr: 75, lcrBasis: "incl_finance", lvr: 65, lvrBasis: "grv_inc_gst", rate: 9.25, estabPct: 1.5, linePct: 1, fees: [], term: 24, presales: null, equity: null, conditions: [], issued: "2026-10-10", expires: "2026-12-01" };
  const solved = solveTerms(b, draft);
  if (!solved.ok) throw new Error(solved.error);
  const items = [{ id: "a", label: "A", amount: 30833, basis: "fixed", source: "x", sourceUrl: null, checked: "2026-12-01" }];
  const step: StepDocument = { schema: 1, promptVersion: "t", model: "m", fallbackModel: null, kind: "certificate", pages: [1], output: validateDocument(CERTIFICATE_ANSWER, [1, 2, 3, 4, 5, 6, 7, 8]).output, issues: [], review: null };
  return {
    ...b,
    scenario: { ...b.scenario!, contributions: { items, by: "u", at: AT } as unknown as Json, lender_terms_id: "t1" },
    quotes: [{ id: "q1", scope: "build", status: "applied", expires_on: "2026-12-01", amount_ex_gst: 1450000, applied: quote.plan.record as unknown as Json } as unknown as QuoteRow],
    lenderTerms: [{ id: "t1", applied: planTerms(b, solved.solved, ctx).record as unknown as Json, ...termsColumns(draft) } as unknown as TermsRow],
    documentRuns: [{ id: "run-d", document_id: "d", status: "ok", error: null, started_at: AT, updated_at: AT, step_document: step as unknown as Json } as DocumentRunRow],
  };
}

/** Randwick with a pathway adopted, then a dearer build: the levy moved, the price has no evidence, the front setback needs measuring. */
async function adoptedSite(): Promise<SiteBundle> {
  const looked = quickDone(await siteFor(CASES.find((c) => c.pack === "RANDWICK")!, "full", "looked up"));
  const b = sized({ ...looked, site: { ...looked.site, site_area_m2: 700, frontage_m: 18, facts: { ...(looked.site.facts as object), frontage: { value: 18, source: "Survey", authority: "plan", accepted: true } } as Json }, scenario: { ...looked.scenario!, inputs: { ...(looked.scenario!.inputs as object), priceOverride: 2_900_000 } as Json } });
  const ev = pathwayEvaluation(b, "2026-12-22");
  if (ev?.state !== "evaluated") throw new Error("not evaluated");
  const adopted = planAdopt(b, ev, ev.ranking[0], null, { userId: "u1", at: AT })!.bundle;
  const inputs = adopted.scenario!.inputs as Record<string, number>;
  return { ...adopted, scenario: { ...adopted.scenario!, inputs: { ...inputs, buildRate: 6000 } as Json } };
}

/** One sale, a typed price, and an appraisal over 3 months old for another size (D2). */
function staleAppraisalSite(): SiteBundle {
  const b = benchmarkBundle(1, { inputs: { priceOverride: 2_900_000, gfaEach: 190 } });
  return { ...b, sales: b.sales.slice(0, 1), scenario: { ...b.scenario!, appraisal: { kind: "agent", value: 2_900_000, low: null, high: null, gfa: 100, productGfa: 190, issued: "2026-06-01", runId: null, by: "u1", at: AT } } };
}

/** The rules say permitted and the site, answered before D3, says prohibited, with no lookup difference waiting (D3). */
async function differsSite(): Promise<SiteBundle> {
  const b = await siteFor(CASES.find((c) => c.pack === "CB-Area2")!, "full", "filled");
  return { ...b, site: { ...b.site, permissibility: "Prohibited", field_meta: {} }, planning: { ...b.planning!, proposals: [] } };
}

/** Options that could be ranked, but no price at all: the pathway item must still land (D3 preview feedback). */
async function unpricedSite(): Promise<SiteBundle> {
  const b = quickDone(await siteFor(CASES.find((c) => c.pack === "CB-Area2")!, "full", "looked up"));
  return { ...b, sales: [], scenario: { ...b.scenario!, sale_price: null, inputs: { ...(b.scenario!.inputs as object), priceOverride: 0 } as Json } };
}

const SITES: [string, SiteBundle][] = [
  ["no price, so no ranking", await unpricedSite()],
  ["ranked, none adopted", quickDone(await siteFor(CASES.find((c) => c.pack === "CB-Area2")!, "full", "looked up"))],
  ["unconfirmed, full", unconfirmedSite("full")],
  ["unconfirmed, quick screen", unconfirmedSite("screening")],
  ["gaps", gapSite()],
  ["flags", flagSite()],
  ["price with an old appraisal", staleAppraisalSite()],
  ["no sales", benchmarkBundle(1, { sales: [], inputs: { priceOverride: 0 } })],
  ["engine, full", engineSite("full")],
  ["engine, quick screen", engineSite("screening")],
  ["money and documents", moneySite()],
  ["adopted pathway", await adoptedSite()],
  ["permissibility differs from the rules", await differsSite()],
  ["low and mid-rise area to check", await siteFor(CASES.find((c) => c.name === "Inner West, LMR")!, "full", "blank")],
];

const site = (name: string): SiteBundle => SITES.find(([n]) => n === name)![1];

/** A site again, with everything that can wait accepted to check later (D1). */
function parked(b: SiteBundle): SiteBundle {
  const { resolve } = stageOf(b);
  const later = resolve.items.filter(canCheckLater).reduce<Record<string, CheckLaterEntry>>((had, i) => ({ ...had, ...withCheckLater(b, [], i, { by: "u1", at: AT }) }), {});
  return { ...b, site: { ...b.site, check_later: later as unknown as Json } };
}

const itemsOf = (b: SiteBundle) => stageOf(b).resolve.items;

describe("To resolve: every Go to it lands on a row", () => {
  it("the pathway item lands whether the options are ranked, not ranked or not assessed", () => {
    const seen = SITES.flatMap(([name, b]) => itemsOf(b).filter((i) => i.id === "pathway:assessment").map((i) => ({ name, b, i })));
    expect(seen.map((x) => x.i.text).filter((t) => t.startsWith("Pathway not ranked – add a sale price"))).toHaveLength(1);
    expect(seen.some((x) => x.i.text.startsWith("No pathway adopted yet"))).toBe(true);
    expect(seen.some((x) => x.i.text.startsWith("Pathway not assessed"))).toBe(true);
    for (const { name, b, i } of seen) expect([name, landing(b)(i.href)]).toEqual([name, null]);
  });

  for (const [name, b] of SITES) {
    describe(name, () => {
      const items = itemsOf(b);
      const id = b.site.id;
      it("has items to check", () => expect(items.length).toBeGreaterThan(0));

      const lands = landing(b);
      for (const item of items as ResolveItem[]) it(`${item.id} → ${item.href.replace(id, ":id")}`, () => expect(lands(item.href)).toBeNull());
      for (const gate of ["quick", "full", "offer"] as const) {
        for (const g of stageOf(b).gates[gate].items) if (g.href) it(`gate item ${g.id} → ${g.href.replace(id, ":id")}`, () => expect(lands(g.href!)).toBeNull());
      }
    });
  }

  it("Check later (D1): the panel lists every value accepted that way, its Go to it lands, and its row says so", () => {
    const was = site("unconfirmed, full");
    const b = parked(was);
    const { resolve, gates } = stageOf(b);
    expect(resolve.checkLater.map((i) => i.id).sort()).toEqual(itemsOf(was).filter(canCheckLater).map((i) => i.id).sort());
    expect(resolve.checkLater.length).toBeGreaterThan(8);
    expect(resolve.items.filter(canCheckLater)).toEqual([]);
    const lands = landing(b);
    for (const i of resolve.checkLater) expect([i.id, lands(i.href)]).toEqual([i.id, null]);
    const [editor, reader] = pageHtml(b, `/sites/${b.site.id}/full/site`);
    for (const page of [editor, reader]) expect(page).toContain("Check later");
    const panel = (edit: StageEdit | null) => renderToStaticMarkup(<LiveStage resolve={resolve} gates={gates} edit={edit}><CheckLaterPanel /></LiveStage>);
    expect(panel(null)).toContain(`Check later (${resolve.checkLater.length})`);
    expect(panel(null)).not.toContain("Take off the list");
    expect(panel({ siteId: b.site.id, token: "t" })).toContain("Take off the list");
  });

  it("an allowance not firmed up lands on its row, and comes off the list only with its quote or report (D4)", () => {
    const b = site("flags");
    const { resolve, gates } = stageOf(b);
    const later = resolve.checkLater.filter((i) => i.id.startsWith(ALLOWANCE_ITEM));
    expect(later).toHaveLength(1);
    expect(landing(b)(later[0].href)).toBeNull();
    const panel = renderToStaticMarkup(<LiveStage resolve={{ ...resolve, checkLater: later }} gates={gates} edit={{ siteId: b.site.id, token: "t" }}><CheckLaterPanel /></LiveStage>);
    expect(panel).toContain("firm up the allowance");
    expect(panel).not.toContain("Take off the list");
  });

  it("the services item links to BYDA in a new tab, and a blank item can be checked later (D4)", () => {
    const b = site("flags");
    const [editor] = pageHtml(b, `/sites/${b.site.id}/full/site`);
    const row = editor.slice(editor.indexOf('id="field-check-easements'));
    expect(row.slice(0, row.indexOf("</details>"))).toMatch(/href="https:\/\/www\.byda\.com\.au\/?" target="_blank"/);
    expect(editor).toContain("Before You Dig (BYDA)");
    const { resolve, gates } = stageOf(b);
    const button = (edit: StageEdit | null) => renderToStaticMarkup(<LiveStage resolve={resolve} gates={gates} edit={edit}><CheckLaterBlank bundle={b} item="Dial Before You Dig" /></LiveStage>);
    expect(button({ siteId: "s", token: "t" })).toContain('data-check-later="unconfirmed:check:Dial Before You Dig"');
    expect(button(null)).not.toContain("data-check-later");
  });

  it("Accept, check later shows only to someone who can edit, and only beside values that can wait", () => {
    const { resolve, gates } = stageOf(site("flags"));
    const all = [...resolve.items, ...itemsOf(site("unconfirmed, full"))];
    const shown = (edit: StageEdit | null) => all.filter((i) => renderToStaticMarkup(<LiveStage resolve={resolve} gates={gates} edit={edit}><CheckLaterButton item={i} /></LiveStage>).includes("data-check-later"));
    expect(shown(null)).toEqual([]);
    expect(shown({ siteId: "s", token: "t" }).map((i) => i.id)).toEqual(all.filter(canCheckLater).map((i) => i.id));
    expect(all.length).toBeGreaterThan(shown({ siteId: "s", token: "t" }).length);
  });

  it("the price breakdown always shows, for editors and readers, with the choices for editors only (D2)", () => {
    const b = SITES.find(([n]) => n === "price with an old appraisal")![1];
    const [editor, reader] = pageHtml(b, `/sites/${b.site.id}/full/sales`);
    for (const page of [editor, reader]) for (const line of ["price", "sales", "median", "scaling", "gfa", "by"]) expect(page).toContain(`data-price-line="${line}"`);
    for (const t of ["Use median-adjusted price", "Enter my own", "Accept, check later"]) expect(reader).not.toContain(t);
    for (const t of ["Use median-adjusted price", "Enter my own"]) expect(editor).toContain(t);
  });

  it("Lot / DP is read-only in the editor, and the site is called by its address or a nickname (D1)", () => {
    const [editor] = pageHtml(site("unconfirmed, full"), `/sites/${site("unconfirmed, full").site.id}/full/site`);
    const row = editor.slice(editor.indexOf('id="site-lot_dp"'));
    expect(row.slice(0, row.indexOf("</details>"))).not.toMatch(/<input|<select/);
    expect(editor).toContain("Nickname (optional)");
    expect(editor).not.toContain("Site name");
  });

  it("near misses sit after the sales, closed, with ignored ones set aside (D1)", () => {
    const base = site("unconfirmed, full");
    const run = { id: "run-n", status: "ok", started_at: AT, finished_at: AT, error: null, steps: {}, step_sales: {}, proposals: [], updated_at: AT, step_claude: { output: { nearMisses: ["37B Test Ave, Earlwood", "40 Test Ave, Earlwood"].map((address) => ({ address, reason: "price not published", url: "https://www.example.com/x" })) } } } as unknown as SiteBundle["researchRun"];
    const b: SiteBundle = { ...base, researchRun: run, site: { ...base.site, ignored_near_misses: [nearMissKey(base.site.id, "40 Test Ave, Earlwood")] } };
    const [html] = pageHtml(b, `/sites/${b.site.id}/full/sales`);
    const list = html.indexOf('data-testid="near-misses"');
    expect(list).toBeGreaterThan(html.lastIndexOf('id="sale-'));
    expect(html.slice(html.lastIndexOf("<details", list), html.indexOf(">", list))).not.toContain(" open");
    expect(html).toContain("Near misses (<!-- -->1<!-- -->)".replace(/<!-- -->/g, ""));
    const ignored = html.indexOf('data-testid="near-misses-ignored"');
    expect(html.indexOf("37B Test Ave")).toBeLessThan(ignored);
    expect(html.indexOf("40 Test Ave")).toBeGreaterThan(ignored);
  });

  it("covers every kind of item To resolve can list: a new kind needs a site above", () => {
    const source = readFileSync("src/lib/sites/to-resolve.ts", "utf8");
    // Each `id:` in the source, up to its first variable, and the two named by constants.
    const kinds = [...source.matchAll(/\bid: (?:"([^"]+)"|`([^`$]+))/g)].map((m) => m[1] ?? m[2]).concat(PRICE_EVIDENCE_ITEM, ALLOWANCE_ITEM);
    expect(kinds.length).toBeGreaterThan(25);
    // An allowance not firmed up is listed under Check later (D4).
    const ids = SITES.flatMap(([, b]) => [...itemsOf(b), ...stageOf(b).resolve.checkLater].map((i) => i.id));
    expect([...new Set(kinds)].filter((k) => !ids.some((i) => i.startsWith(k)))).toEqual([]);
    // Kinds that share a prefix with others.
    for (const k of ["unconfirmed:siteArea", "unconfirmed:maxFSR", "unconfirmed:zone", "unconfirmed:location", "flags:Address not yet", "flags:No sales evidence", "flags:Retained dwelling"]) expect(ids.some((i) => i.startsWith(k)), k).toBe(true);
  });

  it("the Location row has the map link, opening in a new tab, in the editor and the read-only view", () => {
    const b = site("unconfirmed, full");
    const link = 'href="https://www.google.com/maps/search/?api=1&amp;query=-33.920000,151.130000" target="_blank" rel="noopener noreferrer"';
    for (const page of pageHtml(b, `/sites/${b.site.id}/full/site`)) {
      const row = page.slice(page.indexOf('id="field-location"'));
      expect(row.slice(0, row.indexOf("</details>"))).toContain(link);
    }
  });

  it("the step page puts the read-only results under #results", () => {
    expect(readFileSync(join(process.cwd(), "src/app/(app)/sites/[id]/full/[step]/page.tsx"), "utf8")).toContain('<section id="results"');
  });

  it("the Prior to offer anchors the money flags use exist", () => {
    const prior = sourceIds("prior");
    for (const a of ["contributions", "quotes", "lender-terms"]) expect(prior.has(a), a).toBe(true);
  });

  it("covers every full feasibility step's renderer", () => {
    for (const step of FULL_STEPS) expect(() => pageHtml(site("unconfirmed, full"), `/sites/${site("unconfirmed, full").site.id}/full/${step}`)).not.toThrow();
  });
});
