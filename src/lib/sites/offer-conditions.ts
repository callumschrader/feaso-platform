/**
 * Recommended conditions for the offer (Package C3). Pure, tested.
 *
 * Worked out from the site each time, each with a stable key. A person edits
 * the wording, ticks which to include and adds their own; `site_offers` keeps
 * those choices. Prompts for a solicitor to word, not contract drafting.
 *
 * `covers` names the To resolve items a condition carries to the gate into
 * Offer made (`offer.openItems`). It counts there only once someone has saved
 * it ticked: a suggestion nobody has looked at clears nothing. A deal-breaker's
 * condition carries nothing (owner, 24 Dec 2026): it needs a waiver with a
 * reason. The gate's own rows (certificate, contract, quotes, terms, flood)
 * need doing or waiving, whatever is ticked.
 *
 * The wording may go to an agent ("Copy conditions"), so it never states our
 * allowances or the lender's figures: those are in `from`, which stays inside.
 */
import { CHECKLIST_ITEMS } from "../engine/core/checklist.ts";
import { riskAllowances } from "../engine/core/risk.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { adoptedOf } from "./adopted.ts";
import { canCheckLater, PRICE_EVIDENCE_ITEM } from "./check-later.ts";
import { readStepDocument, reviewDone } from "./document-review.ts";
import { latestRuns } from "./documents-view.ts";
import { readChecks } from "./engine-request.ts";
import { readCertificate } from "./facts.ts";
import { allowanceText } from "./format.ts";
import { appliedTerms, draftOf, termsFlags } from "./lender.ts";
import { cleanText, readOffer, type SavedCondition } from "./offer.ts";
import { councilChecks } from "./pathways.ts";
import { DOCUMENT_CHECKS, pathwayChecks, PRIOR_ITEMS } from "./prior.ts";
import { appliedQuotes, quoteFlags, quoteName } from "./quotes.ts";
import { hash53 } from "./results.ts";
import { floodLayerStatus, floodLines, readProposedLots } from "./site-evidence.ts";
import { ALLOWANCE_ITEM, type ToResolve } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";

export const CATEGORIES = ["Finance", "Due diligence", "Title and contract", "Survey", "Planning", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Condition = {
  key: string;
  category: Category;
  text: string;
  /** Where it comes from, in a few words. */
  from: string;
  include: boolean;
  edited: boolean;
  custom: boolean;
  /** Saved with this tick by a person; until then the tick is only a suggestion. */
  saved: boolean;
  /** An edited condition whose reason has gone. */
  resolved: boolean;
  /** For a deal-breaker: ticking it never clears the gate. */
  dealBreaker: boolean;
  /** To resolve items it carries to the gate while saved and ticked. */
  covers: string[];
};
type Draft = Pick<Condition, "key" | "category" | "text" | "from" | "covers"> & { tick?: boolean; dealBreaker?: boolean };

export const NEEDS_REVIEW = "Needs review";
const TITLE_TOPICS = ["easement", "sewer", "restriction"];

export type TitleFinding = { key: string; topic: string; text: string };
/** What the reviewed documents say affects the title: easements, sewer lines, restrictions. */
export function titleFindings(bundle: SiteBundle): TitleFinding[] {
  const out = new Map<string, TitleFinding>();
  for (const run of latestRuns(bundle.documentRuns ?? []).values()) {
    const step = readStepDocument(run.step_document);
    if (!step?.output || !reviewDone(step)) continue;
    for (const f of step.output.findings) {
      if (f.status !== "affected" || !TITLE_TOPICS.includes(f.topic)) continue;
      const text = cleanText(f.detail || f.class || "Affected", 200);
      const key = hash53(`${f.topic}|${text}`);
      out.set(key, { key, topic: f.topic, text });
    }
  }
  return [...out.values()];
}

/** Findings of the applied s10.7 that say the site is affected, flood aside (it has its own row). */
export function certificateFindings(bundle: SiteBundle): { topic: string; label: string; cls: string | null }[] {
  const LABEL: Record<string, string> = { heritage: "Heritage", bushfire: "Bushfire", aircraftNoise: "Aircraft noise", acidSulfate: "Acid sulfate soils", contamination: "Contamination", landslip: "Landslip", roadWidening: "Road widening", trees: "Trees", complyingDevelopment: "Complying development" };
  return Object.entries(readCertificate(bundle.site.facts)?.findings ?? {}).flatMap(([topic, f]) => (f.status === "affected" && LABEL[topic] ? [{ topic, label: LABEL[topic], cls: f.class }] : []));
}

/** A document of this kind has been read and its findings reviewed (or it had none). */
export function documentReviewed(bundle: SiteBundle, kind: "certificate" | "contract"): boolean {
  const steps = [...latestRuns(bundle.documentRuns ?? []).values()].map((r) => readStepDocument(r.step_document)).filter((s) => s?.kind === kind && !!s.output);
  // Rows are saved one at a time (D1): part-way through isn't reviewed.
  if (steps.some((s) => s!.review?.left)) return false;
  if (kind === "certificate" && readCertificate(bundle.site.facts)) return true;
  return steps.some((s) => {
    return !!s?.output && (reviewDone(s) || s.output.values.length + s.output.findings.length === 0);
  });
}

export const isDealBreaker = (id: string): boolean => id.startsWith("flags:check:") || id.startsWith("flags:fail:") || id === "flags:permissibility";
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function suggested(bundle: SiteBundle, resolve: ToResolve, ev: PathwayEvaluation | null, today: string): Draft[] {
  const out: Draft[] = [];
  const add = (d: Draft) => {
    if (!out.some((x) => x.key === d.key)) out.push(d);
  };
  const checks = readChecks(bundle.site.checks);
  // What was accepted to check later is always a condition, ticked (D1).
  const items = [...resolve.items, ...resolve.checkLater];
  const later = new Set(resolve.checkLater.map((i) => i.id));

  // Finance
  const terms = appliedTerms(bundle);
  if (!terms) add({ key: "terms:none", category: "Finance", from: "No lender terms applied", text: "Subject to finance approval on terms acceptable to the purchaser", covers: [] });
  else {
    const d = draftOf(terms);
    add({ key: "terms:finance", category: "Finance", from: "Lender terms", text: `Subject to formal finance approval${d.lender ? ` from ${d.lender}` : ""} on the terms offered`, covers: [] });
    for (const f of termsFlags(bundle, today)) {
      const text = f.kind === "expired" ? "Subject to the lender renewing its expired terms" : f.kind === "term" ? "Subject to the lender extending the loan term to cover the programme" : "Subject to finance for the full loan, or more equity: the loan is over the lender's limit";
      add({ key: `terms:${f.kind}`, category: "Finance", from: f.short, text, covers: [] });
    }
    if (d.presales) add({ key: "terms:presales", category: "Finance", from: `Lender terms, pre-sales: ${d.presales}`, text: "Subject to meeting the lender's pre-sale requirement", covers: [] });
    if (d.equity) add({ key: "terms:equity", category: "Finance", from: `Lender terms, equity: ${d.equity}`, text: "Subject to meeting the lender's equity requirement", covers: [] });
    if (d.conditions.length) add({ key: "terms:conditions", category: "Finance", from: `Lender terms, conditions: ${d.conditions.join("; ")}`, text: "Subject to satisfying the lender's conditions", covers: [] });
  }
  for (const f of quoteFlags(bundle, today)) {
    const q = appliedQuotes(bundle).find((x) => x.id === f.quoteId)!;
    const text = f.kind === "expired" ? `Subject to renewing the expired ${lower(quoteName(q))}` : `Subject to an updated ${lower(quoteName(q))}: it no longer matches the feasibility`;
    add({ key: `quote:${f.quoteId}:${f.kind}`, category: "Due diligence", from: f.short, text, covers: [`flags:quote:${f.quoteId}:${f.kind}`] });
  }

  // Deal-breakers: listed first among due diligence, and never enough by themselves.
  for (const i of items.filter((x) => isDealBreaker(x.id))) add({ key: `stop:${i.id}`, category: i.id.startsWith("flags:check:") ? "Due diligence" : "Planning", from: "Deal-breaker", text: `Subject to resolving, to the purchaser's satisfaction: ${lower(i.short.split(" — ")[0])}`, covers: [], dealBreaker: true });

  // Checklist
  for (const a of riskAllowances(checks)) {
    if (a.firm) continue;
    add({ key: `allowance:${a.item}`, category: "Due diligence", from: `Allowance not firmed up: ${allowanceText(a)}`, text: `Subject to a quote or report on ${lower(a.item)} satisfactory to the purchaser`, covers: [`${ALLOWANCE_ITEM}${a.item}`] });
  }
  for (const item of CHECKLIST_ITEMS) {
    const s = checks[item]?.s;
    if (s === NEEDS_REVIEW) add({ key: `review:${item}`, category: "Due diligence", from: "Checklist: needs review", text: `Subject to satisfactory due diligence on ${lower(item)}`, covers: [`unconfirmed:check:${item}`] });
    else if (!s) add({ key: `todo:${item}`, category: "Due diligence", from: "Checklist: not looked at", text: `Subject to satisfactory due diligence on ${lower(item)}`, covers: [`unconfirmed:check:${item}`], tick: false });
  }

  // Documents, title and certificate
  if (!documentReviewed(bundle, "certificate")) add({ key: "document:certificate", category: "Title and contract", from: "No s10.7 certificate applied", text: "Subject to the purchaser's review of a current section 10.7 planning certificate", covers: [] });
  if (!documentReviewed(bundle, "contract")) add({ key: "document:contract", category: "Title and contract", from: "Contract not reviewed", text: "Subject to the purchaser's review of the contract, title search, deposited plan and any 88B instrument", covers: [] });
  for (const i of items.filter((x) => x.id.startsWith("differences:document:"))) add({ key: `reading:${i.id}`, category: "Title and contract", from: "Reading not reviewed", text: `Subject to the purchaser's review of the ${lower(i.text.split(":")[0])}`, covers: [] });
  for (const f of titleFindings(bundle)) add({ key: `title:${f.key}`, category: "Title and contract", from: `Title: ${f.topic}`, text: `Subject to advice that this doesn't prevent the development: ${f.text}`, covers: [] });
  for (const f of certificateFindings(bundle)) add({ key: `s107:${f.topic}`, category: "Planning", from: "s10.7 certificate", text: `Subject to advice on ${lower(f.label)}${f.cls ? ` (${f.cls})` : ""}, as shown on the section 10.7 certificate`, covers: [] });
  if (!floodLines(bundle, floodLayerStatus(bundle)).done) add({ key: "document:flood", category: "Planning", from: "Council flood mapping not answered", text: "Subject to a council flood certificate satisfactory to the purchaser", covers: [] });

  // Survey
  for (const [field, name] of [["siteArea", "site area"], ["frontage", "frontage"]] as const) {
    const i = items.find((x) => x.field === field && (x.group === "unconfirmed" || x.group === "gaps"));
    if (i) add({ key: `survey:${field}`, category: "Survey", from: i.short, text: `Subject to a survey confirming the ${name}${i.group === "unconfirmed" ? ` (${field === "siteArea" ? `${bundle.site.site_area_m2} m²` : `${bundle.site.frontage_m} m`})` : ""}`, covers: [`unconfirmed:${field}`, `gaps:${field}`, `gaps:map:${field}`] });
  }
  const lots = readProposedLots(bundle);
  if (lots && !lots.value.accepted) add({ key: "survey:proposedLots", category: "Survey", from: "Proposed lots — unconfirmed", text: "Subject to a surveyor's plan confirming the proposed lots' areas and frontages", covers: [] });

  // Planning
  const cdc = adoptedOf(bundle)?.route === "CDC";
  for (const i of items.filter((x) => x.id.startsWith("flags:variation:"))) {
    const what = lower(i.short.split(" — ")[0]);
    add({ key: i.id, category: "Planning", from: cdc ? "Variation certificate not granted yet" : "Variation sought", text: cdc ? `Subject to the council granting a variation certificate for complying development: ${what}` : `Subject to planning advice supporting a variation: ${what}`, covers: [i.id] });
  }
  const pathway = pathwayChecks(ev, adoptedOf(bundle)?.key);
  for (const c of pathway?.checks ?? []) add({ key: `pathway:${hash53(c)}`, category: "Planning", from: `Pathway check: ${pathway!.option}`, text: `Subject to confirming: ${lower(c)}`, covers: [] });
  const council = councilChecks(bundle);
  for (const c of council?.checks ?? []) {
    if (c.done) continue;
    const measure = items.find((i) => i.id.startsWith("unconfirmed:measure:") && i.short === c.item);
    add({ key: `council:${hash53(c.item)}`, category: "Planning", from: `${council!.council}: council check`, text: `Subject to confirming: ${lower(c.item)}`, covers: measure ? [measure.id] : [] });
  }
  // Any other site or planning value still open.
  const taken = new Set(out.flatMap((d) => d.covers));
  for (const i of items) {
    if (taken.has(i.id) || !(carriable(i.id, i.field) || (later.has(i.id) && canCheckLater(i)))) continue;
    if (i.id === PRICE_EVIDENCE_ITEM) {
      add({ key: `open:${i.id}`, category: "Due diligence", from: i.short, text: "Subject to an independent valuation of the completed dwellings satisfactory to the purchaser", covers: [i.id] });
      continue;
    }
    add({ key: `open:${i.id}`, category: "Planning", from: i.short, text: `Subject to confirming: ${lower(i.short.split(" — ")[0])}`, covers: [i.id] });
  }
  for (const c of DOCUMENT_CHECKS.filter((x) => !x.item.startsWith("Council flood"))) add({ key: `docs:${hash53(c.item)}`, category: "Due diligence", from: "Constraints to check from documents", text: `Subject to satisfactory checks of ${lower(c.item)}`, covers: [], tick: false });
  for (const c of PRIOR_ITEMS) add({ key: `prior:${hash53(c)}`, category: "Planning", from: "Due diligence", text: `Subject to: ${lower(c)}`, covers: [], tick: false });
  return out;
}

/** Items a condition on the seller can carry: site and planning facts. Our own figures, sales and pathway choice can't be. */
function carriable(id: string, field: string): boolean {
  if (isDealBreaker(id) || id.startsWith(ALLOWANCE_ITEM) || id.startsWith("differences:") || id.startsWith("duplicates:")) return false;
  if (["sales", "purchase", "contrib", "contributions", "quotes", "lenderTerms", "gfaEach", "research", "inputs", "pathwayOptions", "documents"].includes(field)) return false;
  return id.startsWith("unconfirmed:") || id.startsWith("gaps:");
}

/** Suggestions with the person's saved wording, ticks and additions. */
export function offerConditions(bundle: SiteBundle, resolve: ToResolve, ev: PathwayEvaluation | null, today: string): Condition[] {
  const saved = new Map<string, SavedCondition>(readOffer(bundle).conditions.map((c) => [c.key, c]));
  const later = new Set(resolve.checkLater.map((i) => i.id));
  // An allowance already says it isn't firmed up; saying it twice would put every saved pack out of date.
  const drafts = suggested(bundle, resolve, ev, today).map((d) => (d.covers.some((c) => later.has(c) && !c.startsWith(ALLOWANCE_ITEM)) ? { ...d, tick: true, from: `Check later: ${d.from}` } : d));
  const out = drafts.map((d): Condition => {
    const s = saved.get(d.key);
    return { key: d.key, category: d.category, text: s?.text ?? cleanText(d.text), from: cleanText(d.from), include: s?.include ?? d.tick !== false, edited: !!s?.text, custom: false, saved: !!s, resolved: false, dealBreaker: d.dealBreaker === true, covers: d.dealBreaker ? [] : d.covers };
  });
  for (const s of saved.values()) {
    if (out.some((c) => c.key === s.key) || !s.text) continue;
    out.push({ key: s.key, category: "Other", text: s.text, from: s.custom ? "Added by hand" : "Source resolved", include: s.include, edited: true, custom: s.custom, saved: true, resolved: !s.custom, dealBreaker: false, covers: [] });
  }
  return out.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
}

/** What the saved, ticked conditions carry to the gate. */
export const carried = (conditions: readonly Condition[]): Set<string> => new Set(conditions.filter((c) => c.saved && c.include && !c.dealBreaker).flatMap((c) => c.covers));
