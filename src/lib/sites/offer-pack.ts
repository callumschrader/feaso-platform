/**
 * What an offer pack says (Package C3). Pure, tested. `packContent` works the
 * whole pack out from the site; saving freezes it as a version with a PDF.
 * `packBasis` hashes it, so a saved pack is out of date exactly when a new one
 * would say something different.
 *
 * Internal: it has the walk-away price. It never holds a user's name, a sale's
 * address (count, dates and median only), a quote from a document or a file name.
 */
import { packsOf } from "../rules/versions.ts";
import { calc } from "../engine/core/calc.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { adoptedOf, configForSite } from "./adopted.ts";
import { readContributions } from "./contributions.ts";
import { controlKeysFor, readControls } from "./engine-request.ts";
import { money, monthsText, monthYear, pct, pctValue, quantity, sourceText } from "./format.ts";
import { appliedTerms, coreOf } from "./lender.ts";
import { cleanText, offerPrices, readOffer, type OfferPrice } from "./offer.ts";
import { offerConditions } from "./offer-conditions.ts";
import { offerRisks, type OfferRisk } from "./offer-risks.ts";
import { pathwayLabel } from "./overview.ts";
import { confirmedSalesInPrice, hasPriceOverride } from "./price-evidence.ts";
import { appliedQuotes, SCOPE_LABELS } from "./quotes.ts";
import { canonicalJson, hash53, type StoredResults } from "./results.ts";
import type { ToResolve } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";

export const PACK_SCHEMA = 1;
export const INTERNAL = "Internal: contains the walk-away price";
export const SOLICITOR = "Prompts for negotiation, not contract wording: have a solicitor word any condition before exchange.";

export type PriceTable = { columns: string[]; rows: { label: string; values: string[] }[]; notes: string[] };
export type Assumption = { label: string; value: string; source: string };
export type PackContent = {
  site: string;
  address: string;
  verdict: string;
  reasons: string[];
  prices: PriceTable;
  facts: [label: string, value: string][];
  conditions: { category: string; text: string; from: string }[];
  risks: Pick<OfferRisk, "severity" | "title" | "detail" | "effect" | "mitigation">[];
  assumptions: Assumption[];
};
export type PackSnapshot = { schema: typeof PACK_SCHEMA; basis: string; savedOn: string; content: PackContent };

/** The three prices side by side: what's entered, the max offer and the walk-away. Null when nothing calculates. */
export function priceTable(bundle: SiteBundle): PriceTable | null {
  const s = readOffer(bundle);
  const p = offerPrices(bundle, s.target, s.min);
  if (!p) return null;
  const cols: (OfferPrice | null)[] = [p.max, p.walkAway, p.entered];
  const row = (label: string, show: (x: OfferPrice) => string) => ({ label, values: cols.map((c) => (c ? show(c) : "—")) });
  const rows = [
    row("Land price", (x) => money(x.price)),
    row("Margin on cost", (x) => pct(x.marginOnCost)),
    row("Profit", (x) => money(x.profit)),
    row("Equity needed", (x) => money(x.equity)),
    row("Total development cost", (x) => money(x.totalCost)),
    row("Equity IRR", (x) => pct(x.equityIRR)),
  ];
  if (cols.some((c) => c && c.extraEquity > 0)) rows.push(row("Extra equity (lender's limit)", (x) => (x.extraEquity > 0 ? `about ${money(x.extraEquity)}` : "—")));
  const notes: string[] = [];
  if (!p.max) notes.push(`No land price gives a ${pctValue(s.target)} margin.`);
  if (!p.walkAway) notes.push(`No land price gives a ${pctValue(s.min)} margin.`);
  if (rows.length > 6) notes.push("At some of these prices the loan would pass the lender's limit, so more equity is needed than the model shows.");
  if (s.target !== s.orgTarget) notes.push(`This pack's target is ${pctValue(s.target)}. The site's verdict and max offer elsewhere use the organisation's ${pctValue(s.orgTarget)}.`);
  return { columns: [`Max offer (${pctValue(s.target)})`, `Walk-away (${pctValue(s.min)})`, "Price entered"], rows, notes };
}

/** Sales behind the price: how many, when and the median. Never an address. */
export function salesLine(bundle: SiteBundle): string {
  const used = bundle.sales.filter((s) => s.included && s.accepted !== false && (s.price ?? 0) > 0);
  if (!used.length) return "No confirmed sales in the price";
  const prices = used.map((s) => s.price!).sort((a, b) => a - b);
  const mid = prices.length >> 1;
  const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  const dates = used.flatMap((s) => (s.sold_date ? [s.sold_date] : [])).sort();
  const span = dates.length ? `, ${dates[0].slice(0, 7) === dates.at(-1)!.slice(0, 7) ? monthYear(dates[0]) : `${monthYear(dates[0])} to ${monthYear(dates.at(-1))}`}` : "";
  return `${confirmedSalesInPrice(bundle)} confirmed ${used.length === 1 ? "sale" : "sales"}${span}, median ${money(median)}`;
}

function assumptions(bundle: SiteBundle): Assumption[] {
  const core = coreOf(bundle);
  if (!core) return [];
  const r = calc(core);
  const s = bundle.site;
  const cfg = configForSite(bundle);
  const out: Assumption[] = [];
  const add = (label: string, value: string, source = "") => out.push({ label, value, source: cleanText(sourceText(source), 200).replace(/^[a-z]/, (c) => c.toUpperCase()) });
  const mark = (source: string | null | undefined, ok: boolean) => `${source?.trim() || "Entered"}${ok ? "" : " (unconfirmed)"}`;
  if (s.site_area_m2 !== null) add("Site area", quantity(s.site_area_m2, "m²"), mark(s.site_area_source, s.site_area_accepted !== false));
  if (s.frontage_m !== null) add("Frontage", quantity(s.frontage_m, "m"), mark(s.frontage_source, s.frontage_accepted !== false));
  if (s.zone) add("Zone", s.zone);
  const controls = readControls(s.controls, packsOf(bundle));
  for (const k of controlKeysFor(bundle)) {
    const c = controls[k];
    if (c?.none) add(cfg.controlLabels[k] ?? k, "No minimum", mark(c.source, c.accepted !== false));
    else if (typeof c?.value === "number") add(cfg.controlLabels[k] ?? k, k === "maxFSR" ? `${c.value}:1` : quantity(c.value, k === "minFront" || k === "maxHt" ? "m" : "m²"), mark(c.source, c.accepted !== false));
  }
  const quoted = (scope: "build" | "demolition") => (appliedQuotes(bundle).some((q) => q.scope === scope) ? SCOPE_LABELS[scope] : "Feasibility input");
  add("Dwellings", `${core.dwellings}, ${quantity(core.gfaEach, "m²")} each${core.sold < core.dwellings ? `; ${core.dwellings - core.sold} kept` : ""}`);
  add("Sale price", `${money(r.pricePerDwelling)} each`, hasPriceOverride(bundle) ? `Set by hand. ${salesLine(bundle)}` : salesLine(bundle));
  add("Build rate", `${money(core.buildRate)} per m²`, quoted("build"));
  add("Demolition", money(core.demo), core.demo > 0 ? quoted("demolition") : "");
  add("Contributions", money(core.contrib), readContributions(bundle.scenario?.contributions)?.items.length ? "Itemised list" : "Feasibility input");
  add("Contingency", pctValue(core.cont));
  add("Programme", `${monthsText(r.months)}: approval ${core.mApprove + (core.risk?.approvalMonths ?? 0)}, build ${core.mBuild + (core.risk?.constructionMonths ?? 0)}, sales ${core.mSell}`, core.risk ? "Includes the checklist's allowances" : "");
  const terms = appliedTerms(bundle);
  add("Finance", `${pctValue(core.lvr)} of costs at ${pctValue(core.rate)}, fees ${pctValue(core.estab)}`, terms ? `Lender's terms${terms.lender ? ` from ${terms.lender}` : ""}` : "Assumed");
  add("Transfer duty", `NSW rates, ${core.dutyTable.replace(/^NSW-/, "").replace(/-/g, "–")}`, "Worked out again at each price");
  add("GST", "Margin scheme");
  return out;
}

/** Null when the figures don't calculate: there's nothing to put in a pack. */
export function packContent(bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, ev: PathwayEvaluation | null, today: string): PackContent | null {
  const prices = priceTable(bundle);
  const core = coreOf(bundle);
  if (!prices || !core) return null;
  const r = calc(core);
  return {
    site: cleanText(bundle.site.name, 200),
    address: cleanText(bundle.site.address ?? "", 300),
    verdict: results?.full?.label ?? "No verdict yet",
    reasons: (results?.full?.reasons ?? results?.issues ?? []).map((x) => cleanText(x)),
    prices,
    facts: [
      ["Pathway", pathwayLabel(bundle.scenario?.dev_type, adoptedOf(bundle)?.label)],
      ["Dwellings", `${core.dwellings}, ${quantity(core.gfaEach, "m²")} each`],
      ["Gross realisation", money(r.grossRevenue)],
      ["Programme", monthsText(r.months)],
      ["Sales evidence", salesLine(bundle)],
    ],
    conditions: offerConditions(bundle, resolve, ev, today).filter((c) => c.include).map(({ category, text, from }) => ({ category, text, from })),
    risks: offerRisks(bundle, results, resolve, ev, today).map(({ severity, title, detail, effect, mitigation }) => ({ severity, title, detail, effect, mitigation })),
    assumptions: assumptions(bundle),
  };
}

export const packBasis = (c: PackContent): string => hash53(canonicalJson(c));

/** The latest saved pack still says what a new one would. */
export function packCurrent(bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, ev: PathwayEvaluation | null, today: string): boolean {
  const last = bundle.packs?.[0];
  const now = last ? packContent(bundle, results, resolve, ev, today) : null;
  return !!last && !!now && last.basis === packBasis(now);
}

/** The ticked conditions for an agent: the wording only, not where each comes from (`from` can hold our figures). */
export const conditionsText = (conditions: readonly { text: string }[]): string => conditions.map((c, i) => `${i + 1}. ${c.text}`).join("\n");
