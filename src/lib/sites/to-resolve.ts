/**
 * The site page's "To resolve" box (Package A1), built only from data the app
 * already has. Pure, tested. The same function gives the Sites list its count
 * (A3), so the two always agree.
 *
 * Groups, in the order shown:
 *   differences  research or lookup values waiting for Accept or Reject
 *   unconfirmed  values entered or found but not yet ticked Confirmed
 *   flags        failed standards, variations sought, checklist issues, the
 *                existing "still to resolve" flags
 *   gaps         missing values, values the map didn't give, layers that
 *                couldn't be read, inputs the engine refused
 *   duplicates   sales that may be the same sale
 *
 * An unconfirmed value a person accepted to check later (D1) leaves the list
 * for `checkLater`, and comes back if the value changes.
 *
 * Viewers can't read research runs or licensed sales (RLS), so their bundle
 * has none and they simply get fewer items.
 */
import { packsOf } from "../rules/versions.ts";
import { CHECKLIST_ITEMS } from "../engine/core/checklist.ts";
import { allowanceOf } from "../engine/core/risk.ts";
import { PRICE_TEST } from "../engine/duplex/standards.ts";
import { possibleDuplicates } from "../research/dedupe.ts";
import { adoptedOf, assumedGfa, configForSite } from "./adopted.ts";
import { isPolicyItem, mapAnswer, notCleared, POLICY_TOPICS, type PolicyTopic } from "./certificate-policy.ts";
import { answerKind } from "./permission-meta.ts";
import { canCheckLater, isCheckLater, LOT_SIZE_KEYS, MISSING_PLAN_ITEM, PRICE_EVIDENCE_ITEM } from "./check-later.ts";
import { missingPlansHere } from "./contributions-plan.ts";
import { devTypeOf } from "./dev-types.ts";
import { evidenceNeeded } from "./price-evidence.ts";
import { APPRAISAL_LABELS, appraisalStale, readAppraisal } from "./sale-price.ts";
import { blankControls, controlKeysFor, readChecks, readControls } from "./engine-request.ts";
import { readCertificate, readFacts, unconfirmedFacts } from "./facts.ts";
import { FIELD_META_KEYS, readFieldMeta, type FieldMetaKey } from "./field-meta.ts";
import { stillToResolve } from "./flags.ts";
import { allowanceText, money } from "./format.ts";
import { contributionsPlanOf, levyDrift, openMeasures, packNoMinimum, packOffers, pathwayAssessment, pathwayEvaluation, permissibilityOf } from "./pathways.ts";
import { readPlanningRun } from "./planning-view.ts";
import { WIDTH_ITEM, widthProblem } from "./width-check.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { packChanges } from "./proposals.ts";
import { readResearchRun } from "./research-run-view.ts";
import type { StoredResults } from "./results.ts";
import { latestRuns } from "./documents-view.ts";
import { openFindings, readStepDocument } from "./document-review.ts";
import { KIND_LABELS } from "../documents/files.ts";
import { contributionFlags, readContributions } from "./contributions.ts";
import { termsFlags } from "./lender.ts";
import { quoteFlags } from "./quotes.ts";
import { dayText, sydneyDay } from "../rules/label.ts";
import { documentHref, fieldHref, fullHref, planningHref, priorHref, quickHref, researchHref } from "./routes.ts";
import type { SiteBundle } from "./types.ts";

export type GroupKey = "differences" | "unconfirmed" | "flags" | "gaps" | "duplicates";

export const GROUP_LABELS: Record<GroupKey, string> = {
  differences: "Differences",
  unconfirmed: "Unconfirmed",
  flags: "Flags",
  gaps: "Gaps and couldn't check",
  duplicates: "Possible duplicates",
};

/** The status word shown beside an item (ux-principles: Differs, Unconfirmed, Flag, Gap, Couldn't check). */
export type StatusWord = "Differs" | "Unconfirmed" | "Flag" | "Gap" | "Couldn't check" | "Duplicate?";

export type ResolveItem = {
  /** Stable within a site, e.g. "unconfirmed:frontage". */
  id: string;
  group: GroupKey;
  /** The site field, input or area it concerns (used to place it on a step in A2). */
  field: string;
  text: string;
  /** One line in plain words for the step's "To close out" list, e.g. "Frontage — unconfirmed". */
  short: string;
  status: StatusWord;
  href: string;
};

export type ToResolve = {
  count: number;
  items: ResolveItem[];
  /** Accepted to check later (D1): not counted and holding no gate before Offer made, until the value changes. */
  checkLater: ResolveItem[];
  groups: { key: GroupKey; label: string; items: ResolveItem[] }[];
};

/** The To resolve field of the pathway assessment (not "pathway", which is the approval pathway). */
export const PATHWAY_FIELD = "pathwayOptions";

export { MISSING_PLAN_ITEM, PRICE_EVIDENCE_ITEM };
/** The appraisal behind the price is over 3 months old (D2). Never blocks a gate (owner, 27 Dec 2026). */
export const STALE_APPRAISAL_ITEM = "flags:appraisal:stale";

/** The field of document findings waiting for review (C1): on Prior to offer, not a full feasibility step or gate. */
export const DOCUMENTS_FIELD = "documents";
/** Prior to offer rows (C2a): no Full feasibility step. */
export const CONTRIBUTIONS_FIELD = "contributions";
/** Which of the council's contributions plans applies (D5d). */
export const CONTRIBUTIONS_PLAN_ITEM = "gaps:contributions:plan";
export const QUOTES_FIELD = "quotes";
export const TERMS_FIELD = "lenderTerms";

/** Item ids of allowances waiting for a quote or report. */
export const ALLOWANCE_ITEM = "flags:allowance:";

/** A checklist item with no answer, as it reads on the Check later list; null once it has one. */
export function blankCheckItem(bundle: SiteBundle, item: string): ResolveItem | null {
  if (readChecks(bundle.site.checks)[item]?.s) return null;
  const mode = bundle.scenario?.mode === "full" ? "full" : "quick";
  return { id: `unconfirmed:check:${item}`, group: "unconfirmed", field: `check:${item}`, text: `${item}: not checked yet`, short: `${item} — not checked yet`, status: "Unconfirmed", href: fieldHref(bundle.site.id, mode, `check:${item}`) };
}

const gfaOf = (b: SiteBundle): number | null => {
  const g = (b.scenario?.inputs as Record<string, unknown> | null | undefined)?.gfaEach;
  return typeof g === "number" ? g : null;
};

/** What the map didn't give but a person can enter, besides the site's own controls: "Go to it" opens the field itself. */
const ENTERED_HERE = new Set<string>(["siteArea", "frontage", "zone", "council", "lotDp"]);

const GROUP_ORDER: readonly GroupKey[] = ["differences", "unconfirmed", "flags", "gaps", "duplicates"];

const META_LABELS: Record<FieldMetaKey, string> = {
  zone: "Zone",
  permissibility: "Permissibility",
  council: "Council / LEP",
  lotDp: "Lot / DP",
  location: "Location",
  pathway: "Approval pathway",
};

const unitOf = (k: string) => (k === "maxFSR" ? ":1" : k === "minFront" || k === "maxHt" || k === "frontage" ? " m" : " m²");
export const showValue = (k: string, v: number) => (k === "maxFSR" ? `${v}:1` : `${v.toLocaleString("en-AU")}${unitOf(k)}`);
/** The source's name only ("NSW Planning Portal, Land Zoning (…), 12 Dec 2026" → "NSW Planning Portal"): one line per item; the full source is at the field. */
export function shortSource(source: string | null | undefined): string {
  const t = source?.trim();
  if (!t) return "not yet checked";
  return t.split(/,\s/)[0].trim() || t;
}
const fromSource = shortSource;

/**
 * `opts.pathway`: the site's pathway evaluation when the caller already has it
 * (it runs the engine per option); otherwise it's worked out here.
 */
export function toResolve(bundle: SiteBundle, results: StoredResults | null, opts: { pathway?: PathwayEvaluation | null; today?: string } = {}): ToResolve {
  const s = bundle.site;
  const id = s.id;
  const mode = bundle.scenario?.mode ?? "quick";
  const devType = devTypeOf(bundle);
  const cfg = configForSite(bundle);
  const items: ResolveItem[] = [];
  const add = (i: Omit<ResolveItem, "short"> & { short?: string }) => {
    if (!items.some((x) => x.id === i.id)) items.push({ ...i, short: i.short ?? i.text });
  };

  // --- Differences: values waiting for Accept or Reject ---------------------
  const planning = readPlanningRun(bundle.planning ?? null, packsOf(bundle));
  for (const p of planning?.pending ?? []) {
    add({
      id: `differences:planning:${p.field}`,
      group: "differences",
      field: p.field,
      text: `${p.label}: the lookup found ${p.display}${p.current ? `, the site has ${p.current}` : ""}`,
      short: `${p.label} — differs from ${p.pack ? "the rule pack" : "the planning lookup"}`,
      status: "Differs",
      href: planningHref(id, mode, "planning-differences"),
    });
  }
  const research = readResearchRun(bundle.researchRun ?? null);
  for (const p of research?.pending ?? []) {
    add({
      id: `differences:research:${p.field}`,
      group: "differences",
      field: p.field,
      text: `${p.label}: research found ${p.display}${p.current ? `, the site has ${p.current}` : ""}`,
      short: `${p.label} — differs from research`,
      status: "Differs",
      href: researchHref(id, "differences"),
    });
  }

  // The council's rules have changed since the site was last looked up (D5d): only a lookup offers the new value.
  for (const c of packChanges(bundle, opts.today)) {
    if (items.some((i) => i.field === c.control)) continue;
    const label = cfg.controlLabels[c.control] ?? c.control;
    const says = `the ${c.pack.name} rule pack now says ${showValue(c.control, c.value)}`;
    add({ id: `differences:pack:${c.control}`, group: "differences", field: c.control, text: `${label}: ${says}, this site has ${c.current === null ? "no minimum" : showValue(c.control, c.current)}: look up planning again`, short: `${label} — ${says}: look up planning again`, status: "Differs", href: planningHref(id, mode) });
  }

  for (const run of latestRuns(bundle.documentRuns ?? []).values()) {
    const step = readStepDocument(run.step_document);
    const n = openFindings(step);
    if (!n) continue;
    const what = step!.money ? `${KIND_LABELS[step!.kind]}: read, waiting to be applied or set aside` : `${KIND_LABELS[step!.kind]}: ${n} finding${n === 1 ? "" : "s"} to review`;
    add({ id: `differences:document:${run.id}`, group: "differences", field: DOCUMENTS_FIELD, text: what, status: "Differs", href: documentHref(id, run.id) });
  }

  // --- Site area, frontage and controls: unconfirmed, or a gap --------------
  const blank = new Set<string>(blankControls(bundle));
  // Packs fill values only during a lookup: say so when today's pack answers a blank.
  const offers = new Map(blank.size ? packOffers(bundle, opts.today).filter((v) => blank.has(v.control)).map((v) => [v.control as string, v]) : []);
  const noMinimum = blank.has("minSub") ? packNoMinimum(bundle, opts.today) : null;
  const confirmable: { key: string; label: string; value: number | null; source: string | null; accepted: boolean }[] = [
    { key: "siteArea", label: "Site area", value: s.site_area_m2, source: s.site_area_source, accepted: s.site_area_accepted !== false },
    { key: "frontage", label: "Frontage", value: s.frontage_m, source: s.frontage_source, accepted: s.frontage_accepted !== false },
  ];
  const controls = readControls(s.controls, packsOf(bundle));
  for (const k of controlKeysFor(bundle)) {
    const c = controls[k];
    confirmable.push({
      key: k,
      label: cfg.controlLabels[k] ?? k,
      value: typeof c?.value === "number" ? c.value : null,
      source: c?.source ?? null,
      accepted: c?.accepted !== false,
    });
  }
  for (const c of confirmable) {
    if (c.value === null) {
      const offer = offers.get(c.key);
      if (offer) {
        const has = `the ${offer.pack.name} rule pack has ${showValue(c.key, offer.value)}: look up planning again`;
        add({ id: `gaps:${c.key}`, group: "gaps", field: c.key, text: `${c.label}: not entered; ${has}`, short: `${c.label} — not entered; ${has}`, status: "Gap", href: planningHref(id, mode) });
        continue;
      }
      if (c.key === "minSub" && blank.has("minSub") && noMinimum) {
        const says = `the ${noMinimum.pack.name} rule pack says there's no minimum: look up planning again`;
        add({ id: "gaps:minSub", group: "gaps", field: "minSub", text: `${c.label}: not entered; ${says}`, short: `${c.label} — not entered; ${says}`, status: "Gap", href: planningHref(id, mode) });
        continue;
      }
      // "No minimum (council has none)" is an answer. A blank the engine needs is always a gap; one it doesn't need, only while unconfirmed.
      if (controls[c.key]?.none) continue;
      if (c.accepted && !blank.has(c.key) && c.key !== "siteArea" && c.key !== "frontage") continue;
      add({ id: `gaps:${c.key}`, group: "gaps", field: c.key, text: `${c.label}: not entered`, short: `${c.label} — not entered`, status: "Gap", href: fieldHref(id, mode, c.key) });
    } else if (!c.accepted) {
      add({
        id: `unconfirmed:${c.key}`,
        group: "unconfirmed",
        field: c.key,
        text: `${c.label} ${showValue(c.key, c.value)}: ${fromSource(c.source)}`,
        short: `${c.label} — unconfirmed`,
        status: "Unconfirmed",
        href: fieldHref(id, mode, c.key),
      });
    }
  }

  // Researched values without their own column (field_meta; no entry = confirmed).
  const meta = readFieldMeta(s.field_meta);
  const permission = permissibilityOf(bundle, opts.today);
  const permitted = `${cfg.useName} permitted`;
  for (const k of FIELD_META_KEYS) {
    const e = meta.fields[k];
    if (e && e.accepted === false) {
      // Only a "yes" waits to be confirmed; blank and prohibited have their own items (D3).
      if (k === "permissibility" && s.permissibility !== "Permitted") continue;
      // Lot / DP is the cadastre's, with nothing to tick (D1): only one from elsewhere still needs checking against it.
      if (k === "lotDp" && e.source?.startsWith("NSW cadastre")) continue;
      const value = k === "lotDp" ? s.lot_dp : k === "location" ? null : (s[k as "zone" | "permissibility" | "council" | "pathway"] ?? null);
      add({
        id: `unconfirmed:${k}`,
        group: "unconfirmed",
        field: k,
        text: k === "permissibility" && permission?.value === "Permitted" ? `${permitted}: ${permission.detail}` : `${META_LABELS[k]}${value ? ` ${value}` : ""}: ${fromSource(e.source)}`,
        short: k === "permissibility" ? `${permitted} — unconfirmed` : k === "lotDp" ? "Lot / DP — not from the cadastre: look up planning again" : `${META_LABELS[k]} — unconfirmed`,
        status: "Unconfirmed",
        href: fieldHref(id, mode, k),
      });
    }
  }
  // The site's answer no longer matches what the rules give, and no lookup difference says so already.
  const held = answerKind(s);
  if (permission && (held === "typed" || held === "rules") && permission.value !== s.permissibility && !items.some((i) => i.group === "differences" && i.field === "permissibility")) {
    add({ id: "differences:permissibility", group: "differences", field: "permissibility", text: `${permitted}: the site has ${s.permissibility}, the rules now give ${permission.value === "Check" ? "no answer" : permission.value}. ${permission.detail}`, short: `${permitted} — differs from the rules`, status: "Differs", href: fieldHref(id, mode, "permissibility") });
  }
  for (const [item, e] of Object.entries(meta.checks)) {
    if (e.accepted === false) {
      add({
        id: `unconfirmed:check:${item}`,
        group: "unconfirmed",
        field: `check:${item}`,
        text: `${item}: ${fromSource(e.source)}`,
        short: `${item} — unconfirmed`,
        status: "Unconfirmed",
        href: fieldHref(id, mode, `check:${item}`),
      });
    }
  }

  // Cleared by an s10.7 "no policy restriction" before D1, though the map shows it: open until a person looks at it.
  const certificate = readCertificate(s.facts)?.findings ?? {};
  for (const topic of Object.keys(POLICY_TOPICS) as PolicyTopic[]) {
    const { item } = POLICY_TOPICS[topic];
    if (certificate[topic]?.status !== "not affected" || meta.checks[item]?.authority !== "s10.7" || readChecks(s.checks)[item]?.s !== "Clear / complies" || mapAnswer(bundle, topic).state !== "mapped") continue;
    add({
      id: `unconfirmed:certificate:${item}`,
      group: "unconfirmed",
      field: `check:${item}`,
      text: `${item}: ${notCleared(bundle, topic)}`,
      short: `${item} — mapped, so the s10.7 doesn't clear it`,
      status: "Unconfirmed",
      href: fieldHref(id, mode, `check:${item}`),
    });
  }

  // Site facts from the lookup (pathway engine P1) not yet confirmed.
  const facts = readFacts(s.facts);
  const FACT_LABELS = { localProvisions: "Clause Application area", lotSizeMap: "Lot Size Map", siteType: "Site type (which side is the street)" } as const;
  for (const k of unconfirmedFacts(s)) {
    const e = facts[k]!;
    const v = k === "lotSizeMap" && typeof e.value === "number" ? ` ${e.value.toLocaleString("en-AU")} m²` : k === "localProvisions" && typeof e.value === "string" ? ` ${e.value}` : "";
    add({ id: `unconfirmed:fact:${k}`, group: "unconfirmed", field: k, text: `${FACT_LABELS[k]}${v}: ${fromSource(e.source)}`, short: `${FACT_LABELS[k]} — unconfirmed`, status: "Unconfirmed", href: fieldHref(id, mode, k) });
  }

  // What the council's rules need measured (Randwick: the neighbours' front setbacks).
  for (const m of openMeasures(bundle)) {
    const field = `check:${m.check}`;
    add({ id: `unconfirmed:measure:${m.check}`, group: "unconfirmed", field, text: `${m.item}. Then mark "${m.check}" in the checklist`, short: m.item, status: "Unconfirmed", href: fieldHref(id, "full", field) });
  }

  // Sales found by research or pasted, not yet confirmed.
  for (const sale of bundle.sales) {
    if (sale.accepted === false) {
      add({
        id: `unconfirmed:sale:${sale.id}`,
        group: "unconfirmed",
        field: "sales",
        text: `Sale ${sale.address}${sale.price ? ` ${money(sale.price)}` : ""}: from research, not yet confirmed`,
        short: `Sale ${sale.address} — unconfirmed`,
        status: "Unconfirmed",
        href: fullHref(id, "sales", "sales"),
      });
    }
  }

  // The adopted pathway's floor area and price (P4): assumptions until a person confirms the one and sales support the other.
  const gfa = assumedGfa(bundle);
  if (gfa !== null) {
    add({ id: "unconfirmed:gfaEach", group: "unconfirmed", field: "gfaEach", text: `Floor area ${Math.round(gfa)} m² each: the most the adopted pathway allows`, short: "Floor area per dwelling — unconfirmed", status: "Unconfirmed", href: fullHref(id, "site", "field-gfaEach") });
  }
  // Viewers can't see licensed sales, so the saved result's own test answers for them.
  const tested = results?.standards?.find((t) => t.id === PRICE_TEST);
  const unseen = bundle.limited === true && !!results?.standards;
  const gfaNow = gfaOf(bundle);
  // Without an adopted pathway, only once Full feasibility has started: the Quick screen has nowhere to add sales.
  const text = unseen ? (tested && gfaNow !== null ? `Price for the adopted product (≈${Math.round(gfaNow)} m²) needs sales evidence` : null) : adoptedOf(bundle) || (mode === "full" && !bundle.limited) ? evidenceNeeded(bundle) : null;
  if (text !== null) {
    add({ id: PRICE_EVIDENCE_ITEM, group: "unconfirmed", field: "sales", text, status: "Unconfirmed", href: fullHref(id, "sales", "exit-priceOverride") });
  }

  // --- Flags ---------------------------------------------------------------
  const variations = (s.variations && typeof s.variations === "object" && !Array.isArray(s.variations) ? s.variations : {}) as Record<string, { clause?: unknown }>;
  for (const t of results?.standards ?? []) {
    if (t.variation === "sought") {
      const clause = typeof variations[t.id]?.clause === "string" ? ` (${variations[t.id].clause as string})` : "";
      add({ id: `flags:variation:${t.id}`, group: "flags", field: `test:${t.id}`, text: `${t.label}: fails, variation sought${clause}`, short: `${t.label} — fails, variation sought`, status: "Flag", href: fullHref(id, "site", "standards") });
    } else if (t.status === "fail") {
      add({ id: `flags:fail:${t.id}`, group: "flags", field: `test:${t.id}`, text: `${t.label}: fails (${t.detail})`, short: `${t.label} — fails`, status: "Flag", href: fullHref(id, "site", "standards") });
    }
  }
  // Settled on Site and planning, where the survey or deposited plan can be named.
  const width = widthProblem(bundle);
  if (width) add({ id: WIDTH_ITEM, group: "flags", field: "frontage", text: `${width.charAt(0).toUpperCase()}${width.slice(1)}. Correct it, or confirm it from a deposited plan or survey`, short: "Street frontage — check the width", status: "Flag", href: fullHref(id, "site", "field-frontage") });
  for (const [item, c] of Object.entries(readChecks(s.checks))) {
    if (c?.s !== "Issue") continue;
    const at = { group: "flags", field: `check:${item}`, status: "Flag", href: fieldHref(id, mode, `check:${item}`) } as const;
    const a = allowanceOf(item, c);
    if (a) {
      // The allowance closes the item (owner, 27 Dec 2026): firming it up is on the Check later list and in the offer pack's conditions, and blocks no gate.
      if (!a.firm) add({ ...at, id: `${ALLOWANCE_ITEM}${item}`, text: `${item}: firm up the allowance (quote/report), ${allowanceText(a)}`, short: `${item} — firm up the allowance (quote/report)` });
    } else if (c.sev === "allow") {
      add({ ...at, id: `flags:check:${item}`, text: `${item}: the allowance isn't complete, so it counts as a deal-breaker`, short: `${item} — allowance not complete` });
    } else {
      add({ ...at, id: `flags:check:${item}`, text: `${item}: deal-breaker${c.n?.trim() ? `: ${c.n.trim()}` : ""}`, short: `${item} — deal-breaker` });
    }
  }
  if (s.permissibility === "Prohibited") {
    add({ id: "flags:permissibility", group: "flags", field: "permissibility", text: `${cfg.useName}: prohibited in this zone`, short: `${cfg.useName} — prohibited in this zone`, status: "Flag", href: fieldHref(id, mode, "permissibility") });
  }
  const inputs = (bundle.scenario?.inputs && typeof bundle.scenario.inputs === "object" && !Array.isArray(bundle.scenario.inputs) ? bundle.scenario.inputs : {}) as Record<string, unknown>;
  for (const f of stillToResolve(s.research_status, results, inputs)) {
    const where = f.startsWith("Address not yet researched")
      ? { field: "research", href: researchHref(id, "research") }
      : f.startsWith("No sales evidence")
        ? { field: "sales", href: fullHref(id, "sales", "sales") }
        : f.startsWith("Purchase price")
          ? { field: "purchase", href: fieldHref(id, mode, "purchase") }
          : { field: "sales", href: fullHref(id, "sales", "exit-scenario") };
    add({ id: `flags:${f.slice(0, 24)}`, group: "flags", ...where, text: f, status: "Flag" });
  }

  const appraisal = readAppraisal(bundle.scenario?.appraisal);
  if (appraisal && appraisalStale(appraisal, opts.today ?? sydneyDay(new Date()))) {
    const what = APPRAISAL_LABELS[appraisal.kind];
    add({ id: STALE_APPRAISAL_ITEM, group: "flags", field: "sales", text: `${what} issued ${dayText(appraisal.issued)}: over 3 months old, ask for an update`, short: `${what} — over 3 months old`, status: "Flag", href: fullHref(id, "sales", "appraisal") });
  }

  // An itemised list (C2a) has its own flags, so the adopted pathway's levy check stands aside.
  const levy = readContributions(bundle.scenario?.contributions)?.items.length ? null : levyDrift(bundle);
  if (levy) {
    add({ id: "flags:contrib", group: "flags", field: "contrib", text: `Contributions: ${levy.plan ? "the council's plan for this site" : "the council's levy follows the building cost, which"} now gives ${money(levy.now)}. The site has ${money(levy.was)}`, short: `Contributions — costs now give ${money(levy.now)}`, status: "Flag", href: fieldHref(id, "full", "contrib") });
  }

  // Contributions, quotes and lender terms (C2a): only once something is itemised or applied.
  const today = opts.today ?? sydneyDay(new Date());
  const plan = contributionsPlanOf(bundle);
  // One the rules don't hold holds the verdict too (engine-request.ts), so it can be put on the Check later list.
  const absent = devType === "duplex" ? missingPlansHere(bundle) : [];
  if (absent.length) add({ id: MISSING_PLAN_ITEM, group: "unconfirmed", field: CONTRIBUTIONS_FIELD, text: `Contributions: ${absent.join(" and ")} may apply here, and ${absent.length > 1 ? "aren't" : "isn't"} in the council's rules. Check with the council, then choose the plan`, short: "Contributions — a plan that may apply isn't in the rules", status: "Unconfirmed", href: `${priorHref(id)}#contributions` });
  else if (plan?.open) add({ id: CONTRIBUTIONS_PLAN_ITEM, group: "gaps", field: CONTRIBUTIONS_FIELD, text: `Contributions plan: ${plan.open}`, short: "Contributions — check which plan applies", status: "Couldn't check", href: `${priorHref(id)}#contributions` });
  for (const f of contributionFlags(bundle)) add({ id: `flags:contrib:${f.kind}`, group: "flags", field: CONTRIBUTIONS_FIELD, text: f.text, short: f.short, status: "Flag", href: `${priorHref(id)}#contributions` });
  for (const f of quoteFlags(bundle, today)) add({ id: `flags:quote:${f.quoteId}:${f.kind}`, group: "flags", field: QUOTES_FIELD, text: f.text, short: f.short, status: "Flag", href: `${priorHref(id)}#quotes` });
  for (const f of termsFlags(bundle, today)) add({ id: `flags:terms:${f.kind}`, group: "flags", field: TERMS_FIELD, text: f.text, short: f.short, status: "Flag", href: `${priorHref(id)}#lender-terms` });

  // --- Gaps and couldn't check ----------------------------------------------
  if (!s.address?.trim()) add({ id: "gaps:address", group: "gaps", field: "address", text: "Address: not entered", short: "Address — not entered", status: "Gap", href: fieldHref(id, mode, "address") });
  if (!s.zone?.trim()) add({ id: "gaps:zone", group: "gaps", field: "zone", text: "Zone: not entered", short: "Zone — not entered", status: "Gap", href: fieldHref(id, mode, "zone") });
  if (!s.permissibility || s.permissibility === "Check") {
    const known = permission && permission.value !== "Check" ? permission : null;
    const text = known ? `${permitted}: ${known.detail}. Look up planning again to record it` : `${permitted}: not known${permission ? `. ${permission.detail}` : ""}`;
    add({ id: "gaps:permissibility", group: "gaps", field: "permissibility", text, short: known ? `${permitted} — look up planning again` : `${permitted} — not known`, status: "Gap", href: known ? planningHref(id, mode) : fieldHref(id, mode, "permissibility") });
  }
  if (bundle.scenario && !(typeof inputs.purchase === "number" && inputs.purchase > 0)) {
    add({ id: "gaps:purchase", group: "gaps", field: "purchase", text: "Purchase price: not entered", short: "Purchase price — not entered", status: "Gap", href: fieldHref(id, mode, "purchase") });
  }
  // A control with a confirmed value is settled: the map's "not on the map" or "couldn't check" no longer
  // needs action (the Research page's planning table still shows what the map said). Hazards always stay.
  const confirmedValue = (field: string): boolean => {
    // Accepted to check later settles the map's gap too: there is a value, and it's on the Check later list.
    if (items.some((i) => i.field === field && isCheckLater(bundle, i))) return true;
    if (controls[field]?.none) return true;
    const c = confirmable.find((x) => x.key === field);
    if (c) return c.value !== null && c.accepted;
    if (field === "localProvisions") return facts.localProvisions?.accepted === true;
    if (field === "siteType" || field === "widthAtBuildingLine") return facts.siteType?.accepted === true;
    if (field === "lmr") return facts.lmr?.authority === "user";
    if (field === "zone" || field === "council" || field === "lotDp") {
      const value = field === "lotDp" ? s.lot_dp : s[field];
      return typeof value === "string" && value.trim() !== "" && meta.fields[field]?.accepted !== false;
    }
    return false;
  };
  for (const f of planning?.findings ?? []) {
    if ((f.state === "unmapped" || f.state === "unread") && f.group === "controls" && confirmedValue(f.field)) continue;
    // The rule pack answers this blank: its item is above. So does a blank lot minimum, which can be checked later (D3).
    if (offers.has(f.field) || (f.field === "minSub" && noMinimum)) continue;
    if (f.state === "unmapped" && (LOT_SIZE_KEYS as readonly string[]).includes(f.field) && blank.has(f.field)) continue;
    // An applied s10.7 certificate answers what the map didn't (C1).
    if (f.field.startsWith("check:") && meta.checks[f.field.slice(6)]?.authority === "s10.7" && !isPolicyItem(f.field.slice(6))) continue;
    // Most LEPs have no Clause Application map: nothing to do unless it couldn't be read.
    if (f.field === "localProvisions" && f.state === "unmapped") continue;
    if (f.field === "lmr" && f.state === "unmapped") {
      add({ id: "gaps:map:lmr", group: "gaps", field: "lmr", text: "Low and mid-rise housing area: walking distance needed, check the LMR viewer and record the answer", short: "Low and mid-rise housing area — couldn't check: record the LMR viewer's answer", status: "Couldn't check", href: fieldHref(id, mode, "lmr") });
      continue;
    }
    if (f.state === "unread") {
      add({ id: `gaps:map:${f.field}`, group: "gaps", field: f.field, text: `${f.label}: couldn't check, the map didn't load`, short: `${f.label} — couldn't check, the map didn't load`, status: "Couldn't check", href: planningHref(id, mode, "planning-findings") });
    } else if (f.state === "unmapped") {
      add({ id: `gaps:map:${f.field}`, group: "gaps", field: f.field, text: `${f.label}: not on the map, check the LEP/DCP or council`, short: `${f.label} — not on the map`, status: "Gap", href: ENTERED_HERE.has(f.field) || (controlKeysFor(bundle) as string[]).includes(f.field) ? fieldHref(id, mode, f.field) : planningHref(id, mode, "planning-findings") });
    }
  }
  // The engine's reasons usually repeat the gaps above: list them only when nothing else explains them.
  if (results?.status === "incomplete" && !items.some((i) => i.group === "gaps")) {
    for (const issue of results.issues) {
      add({ id: `gaps:engine:${issue}`, group: "gaps", field: "inputs", text: `Can't calculate: ${issue}`, status: "Gap", href: mode === "full" ? fullHref(id, "finance", "results") : quickHref(id, "results") });
    }
  }

  // --- Pathway (A2): not assessed, not ranked, or nothing passes ---------------
  // Only once a lookup has run and can be read (Viewers can't: they get no item).
  if (devType === "duplex" && bundle.planning) {
    const ev = opts.pathway !== undefined ? opts.pathway : pathwayEvaluation(bundle, opts.today);
    const a = pathwayAssessment(bundle, ev);
    if (a.state !== "done") {
      add({
        id: "pathway:assessment",
        group: a.state === "flag" ? "flags" : "gaps",
        field: PATHWAY_FIELD,
        text: a.text,
        ...(a.state === "adopt" ? { short: "Pathway — none adopted yet" } : {}),
        status: a.state === "flag" ? "Flag" : a.state === "couldnt" ? "Couldn't check" : "Gap",
        href: fullHref(id, "pathway", "pathway-assessment"),
      });
    }
  }

  // --- Possible duplicates ----------------------------------------------------
  const dups = possibleDuplicates(bundle.sales);
  for (const sale of bundle.sales) {
    const others = dups.get(sale.id);
    if (others?.length) {
      add({
        id: `duplicates:${sale.id}`,
        group: "duplicates",
        field: "sales",
        text: `${sale.address} may be the same sale as ${others.join(" and ")}`,
        short: `${sale.address} — possible duplicate`,
        status: "Duplicate?",
        href: fullHref(id, "sales", "sales"),
      });
    }
  }

  // One item per field: what the map said beats a bare "not entered".
  const mapped = new Set(items.filter((i) => i.id.startsWith("gaps:map:")).map((i) => i.field));
  for (let n = items.length - 1; n >= 0; n--) if (items[n].group === "gaps" && !items[n].id.startsWith("gaps:map:") && mapped.has(items[n].field)) items.splice(n, 1);

  const checkLater = items.filter((i) => i.id.startsWith(ALLOWANCE_ITEM) || (canCheckLater(i) && isCheckLater(bundle, i)));
  for (const i of checkLater) items.splice(items.indexOf(i), 1);
  // Checklist items nobody has answered, put on the list by a person (D4). Otherwise a blank one isn't an item at all.
  for (const item of CHECKLIST_ITEMS) {
    const i = blankCheckItem(bundle, item);
    if (i && isCheckLater(bundle, i) && ![...items, ...checkLater].some((x) => x.id === i.id)) checkLater.push(i);
  }

  const groups = GROUP_ORDER.map((key) => ({ key, label: GROUP_LABELS[key], items: items.filter((i) => i.group === key) })).filter((g) => g.items.length);
  const ordered = groups.flatMap((g) => g.items);
  return { count: ordered.length, items: ordered, checkLater, groups };
}
