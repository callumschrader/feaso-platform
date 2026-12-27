/**
 * The offer pack's risk register (Package C3). Pure, tested. Ranked HIGH,
 * MEDIUM, LOW, then by what each does to the figures; each has a suggested
 * mitigation a person can replace. The overview's top 3 risks are separate
 * (risks.ts). No sale addresses here: the register goes into the PDF.
 */
import { calc } from "../engine/core/calc.ts";
import { CHECKLIST_ITEMS } from "../engine/core/checklist.ts";
import { allowanceOf, riskAllowances } from "../engine/core/risk.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { adoptedOf, priceNeedsEvidence } from "./adopted.ts";
import { readChecks } from "./engine-request.ts";
import { allowanceText, money, monthsText, pct } from "./format.ts";
import { appliedTerms, coreOf, termsFlags } from "./lender.ts";
import { cleanText, offerPrices, readOffer } from "./offer.ts";
import { documentReviewed, isDealBreaker, NEEDS_REVIEW, titleFindings } from "./offer-conditions.ts";
import { appraisalSupports } from "./sale-price.ts";
import { confirmedSalesInPrice, hasPriceOverride } from "./price-evidence.ts";
import type { StoredResults } from "./results.ts";
import type { Severity } from "./risks.ts";
import { FLOOD_ITEM, floodLayerStatus, floodLines, floodNote, readFlood } from "./site-evidence.ts";
import type { ToResolve } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";

export type OfferRisk = {
  key: string;
  severity: Severity;
  title: string;
  detail: string;
  /** What it does to the figures, or null when it isn't priced. */
  effect: string | null;
  mitigation: string;
  /** The mitigation is a person's own wording. */
  edited: boolean;
};

const RANK: Record<Severity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const worse = (a: Severity, b: Severity): Severity => (RANK[a] <= RANK[b] ? a : b);
/** The approval delay and price fall the register tests. */
export const DELAY_MONTHS = 3;
export const PRICE_FALL = 0.05;
export const MIN_EVIDENCE = 3;

export function offerRisks(bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, ev: PathwayEvaluation | null, today: string): OfferRisk[] {
  const settings = readOffer(bundle);
  const checks = readChecks(bundle.site.checks);
  const core = coreOf(bundle);
  const prices = offerPrices(bundle, settings.target, settings.min);
  const base = core && prices ? calc(core) : null;
  const out: (OfferRisk & { dollars: number })[] = [];
  const add = (r: Omit<OfferRisk, "edited">, dollars = 0) => {
    const own = settings.mitigations[r.key];
    out.push({ ...r, title: cleanText(r.title), detail: cleanText(r.detail), mitigation: own ?? r.mitigation, edited: !!own, dollars: Math.abs(dollars) });
  };

  for (const i of resolve.items.filter((x) => isDealBreaker(x.id) && x.id !== `flags:check:${FLOOD_ITEM}`)) {
    const [title, ...rest] = i.text.split(": ");
    add({ key: i.id, severity: "HIGH", title, detail: rest.join(": ").replace(/^deal-breaker(: |$)/, "") || "Marked as a deal-breaker on the checklist", effect: "No-go until resolved", mitigation: "Resolve it before exchange, or don't proceed" });
  }

  for (const a of riskAllowances(checks).filter((x) => x.item !== FLOOD_ITEM)) {
    add(
      { key: `allowance:${a.item}`, severity: a.firm ? "LOW" : "MEDIUM", title: a.item, detail: a.note, effect: `${allowanceText(a)} already in the figures`, mitigation: a.firm ? "Quote or report on file; hold to its scope" : "Get a quote or report before exchange" },
      a.cost,
    );
  }

  // Flood: one line, from the council's mapping, the s10.7 and the checklist together.
  const flood = readFlood(bundle)?.value ?? null;
  const fl = floodLines(bundle, floodLayerStatus(bundle));
  const fCheck = checks[FLOOD_ITEM];
  const fAllow = allowanceOf(FLOOD_ITEM, fCheck);
  const fStop = resolve.items.some((i) => i.id === `flags:check:${FLOOD_ITEM}`);
  const hit = fl.lines.some((l) => l.state === "affected");
  if (hit || fStop || fAllow || !fl.done) {
    const byHazard: Severity | null = flood?.hazard ? ({ floodway: "HIGH", high: "HIGH", medium: "MEDIUM", low: "LOW" } as const)[flood.hazard] : null;
    let severity: Severity = byHazard ?? (hit || !fl.done ? "MEDIUM" : "LOW");
    if (fStop) severity = "HIGH";
    else if (fAllow && !fAllow.firm) severity = worse(severity, "MEDIUM");
    const found = fl.lines.filter((l) => l.state === "affected").map((l) => `${l.label}: ${l.text}`);
    add(
      {
        key: "flood",
        severity,
        title: "Flood and overland flow",
        detail: flood ? floodNote(flood) : [...found, "The council's flood mapping hasn't been checked"].join(". "),
        effect: fStop ? "No-go until resolved" : fAllow ? `${allowanceText(fAllow)} already in the figures` : null,
        mitigation: !fl.done ? "Get a council flood certificate before exchange" : "Design to the flood planning level; confirm with a flood report",
      },
      fAllow?.cost,
    );
  }

  for (const f of titleFindings(bundle)) add({ key: `title:${f.key}`, severity: "MEDIUM", title: `Title: ${f.topic}`, detail: f.text, effect: null, mitigation: "Have a solicitor and surveyor confirm it doesn't limit the building" });
  if (!documentReviewed(bundle, "contract")) add({ key: "title:unread", severity: "MEDIUM", title: "Title not reviewed", detail: "The contract, title search and any 88B instrument haven't been reviewed", effect: null, mitigation: "Review them before exchange" });

  if (core && base) {
    const adopted = adoptedOf(bundle);
    const option = adopted && ev?.state === "evaluated" ? ev.options.find((o) => o.key === adopted.key) : null;
    const allowed = core.mApprove;
    const usual = option?.months.approve ?? null;
    const variation = !!results?.standards?.some((t) => t.variation === "sought") || !!option?.variation;
    const late = calc({ ...core, mApprove: core.mApprove + DELAY_MONTHS });
    const cost = base.profit - late.profit;
    add(
      {
        key: "approval",
        severity: (usual !== null && allowed < usual) || variation ? "MEDIUM" : "LOW",
        title: "Approval takes longer than allowed",
        detail: `The feasibility allows ${monthsText(allowed)}${usual === null ? "" : `; ${adopted!.label} is modelled at ${monthsText(usual)}`}${variation ? ". A variation is sought" : ""}`,
        effect: `${DELAY_MONTHS} more months: profit down ${money(cost)}, margin ${pct(late.marginOnCost)}`,
        mitigation: "Pre-DA advice before exchange, and a settlement long enough to cover the approval",
      },
      cost,
    );
    const n = confirmedSalesInPrice(bundle);
    const low = calc(core, { pf: 1 - PRICE_FALL });
    const appraised = appraisalSupports(bundle);
    const thin = priceNeedsEvidence(bundle) !== null;
    add(
      {
        key: "price",
        severity: appraised ? "LOW" : n === 0 ? "HIGH" : n < MIN_EVIDENCE || thin ? "MEDIUM" : "LOW",
        title: "Sale prices lower than modelled",
        detail: `${n} confirmed ${n === 1 ? "sale" : "sales"} in the price${hasPriceOverride(bundle) ? "; the price is set by hand" : ""}${thin ? "; too few are close to the adopted floor area" : ""}${appraised ? "; an appraisal supports it" : ""}`,
        effect: `Prices ${PRICE_FALL * 100}% lower: profit down ${money(base.profit - low.profit)}, margin ${pct(low.marginOnCost)}`,
        mitigation: !appraised && (n < MIN_EVIDENCE || thin) ? "Confirm more recent sales of similar new homes, or get an agent's appraisal" : "Check new sales again before exchange",
      },
      base.profit - low.profit,
    );
    if (prices!.max && prices!.walkAway && base.purchase > prices!.max.price) {
      const over = base.purchase > prices!.walkAway.price;
      add(
        { key: "purchase", severity: over ? "HIGH" : "MEDIUM", title: over ? "Price entered is above the walk-away price" : "Price entered is above the max offer", detail: `${money(base.purchase)} entered, against ${money(over ? prices!.walkAway.price : prices!.max.price)}`, effect: `Margin ${pct(base.marginOnCost)} at that price`, mitigation: "Hold to the walk-away price" },
        base.purchase - prices!.max.price,
      );
    }
  }

  const terms = termsFlags(bundle, today);
  if (!appliedTerms(bundle)) add({ key: "finance", severity: "MEDIUM", title: "Finance not arranged", detail: "No lender's terms are applied; the feasibility uses assumed ones", effect: null, mitigation: "Get a term sheet, or make the offer subject to finance" });
  else if (terms.length) add({ key: "finance", severity: "MEDIUM", title: "Lender terms need attention", detail: terms.map((t) => t.text.replace(/^Lender terms: /, "")).join(". "), effect: null, mitigation: "Update the terms with the lender before exchange" });

  const review = CHECKLIST_ITEMS.filter((i) => checks[i]?.s === NEEDS_REVIEW);
  const unseen = CHECKLIST_ITEMS.filter((i) => !checks[i]?.s);
  if (review.length || unseen.length) {
    const parts = [review.length && `Needs review: ${review.join(", ")}`, unseen.length && `${unseen.length} checklist ${unseen.length === 1 ? "item" : "items"} not looked at`].filter(Boolean);
    add({ key: "diligence", severity: review.length ? "MEDIUM" : "LOW", title: "Due diligence not finished", detail: parts.join(". "), effect: null, mitigation: "Finish the checklist, or carry the items as conditions" });
  }

  return out
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.dollars - a.dollars)
    .map(({ dollars: _d, ...r }) => (void _d, r));
}
