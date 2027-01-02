/**
 * Stage gates (Package A2). Pure, tested.
 *
 * A gate lists what must be done, or waived with a reason, before a site
 * moves forward. The items are built from `toResolve` and the bundle, so the
 * overview's To resolve box, the gate and (A3) the Sites list always agree.
 * An item may only block a gate if it can be resolved at the gate's own stage
 * or an earlier one (owner, 24 Dec 2026; Research and the planning lookup open
 * at any stage). So the Quick screen holds only what it has a field for, and
 * lists the blank planning controls as information (`later`): the next gate
 * holds them. Where no rule pack covers the site, the pathway is information.
 *
 * "The result calculates" can never be waived (nor can the database store
 * such a waiver: `sites_gate_waivers_shape`).
 *
 * Waivers live in `sites.gate_waivers`: {"full.sales": {reason, by, at}}. The
 * price override in place of sales evidence is the `full.sales` waiver, so
 * it can only be recorded when an override is set, or while an adopted
 * product's price needs sales evidence (P4), which the same waiver covers.
 *
 * A value accepted to check later (D1) holds no gate until Offer made, where
 * it needs confirming, a ticked condition or a waiver.
 *
 * Prior to offer → Offer made (C3): an open item carried as a saved, ticked
 * condition counts as done, except a deal-breaker (owner, 24 Dec 2026). A
 * No-go needs the `offer.verdict` waiver, which records what it was given for
 * (`covers`): anything new opens the item again, so a No-go never clears
 * silently.
 */
import { possibleDuplicates } from "../research/dedupe.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { sydneyDay } from "../rules/label.ts";
import { contributionFlags, readContributions } from "./contributions.ts";
import { appliedTerms, termsFlags } from "./lender.ts";
import { offerPrices, readOffer } from "./offer.ts";
import { carried, documentReviewed, isDealBreaker, offerConditions } from "./offer-conditions.ts";
import { packCurrent } from "./offer-pack.ts";
import { confirmedSalesInPrice, evidenceNeeded, hasPriceOverride } from "./price-evidence.ts";
import { appraisalSupports } from "./sale-price.ts";
import { appliedQuotes, buildBasis, quoteFlags } from "./quotes.ts";
import { WIDTH_ITEM } from "./width-check.ts";
import { floodLayerStatus, floodLines, readStreetLots } from "./site-evidence.ts";
import { pathwayAssessment, pathwayEvaluation, type PathwayAssessment } from "./pathways.ts";
import type { StoredResults } from "./results.ts";
import { blankControls } from "./engine-request.ts";
import { fieldHref, fullHref, planningHref, priorHref, quickHref, researchHref } from "./routes.ts";
import { gatesCrossed, type GateKey, type SiteStatus } from "./stages.ts";
import { adoptedOf, priceNeedsEvidence } from "./adopted.ts";
import { ALLOWANCE_ITEM, CONTRIBUTIONS_FIELD, CONTRIBUTIONS_PLAN_ITEM, DOCUMENTS_FIELD, MISSING_PLAN_ITEM, PATHWAY_FIELD, PRICE_EVIDENCE_ITEM, STALE_APPRAISAL_ITEM, TERMS_FIELD, toResolve, type ResolveItem, type ToResolve } from "./to-resolve.ts";
import type { Json, SiteBundle } from "./types.ts";

export const WAIVABLE_ITEMS = [
  "quick.lookup",
  "quick.areaFrontage",
  "quick.zone",
  "quick.price",
  "full.differences",
  "full.unconfirmed",
  "full.research",
  "full.sales",
  "full.duplicates",
  "full.couldntCheck",
  "full.pathway",
  "offer.verdict",
  "offer.certificate",
  "offer.contract",
  "offer.readings",
  "offer.contributions",
  "offer.terms",
  "offer.demolition",
  "offer.build",
  "offer.streetLots",
  "offer.flood",
  "offer.openItems",
  "offer.pack",
] as const;
export type WaivableItem = (typeof WAIVABLE_ITEMS)[number];
export type GateItemId = WaivableItem | "quick.result" | "full.result" | "offer.result";

/** moveStage's refusal when a gate has open items (the client then reopens the gate). */
export const GATE_OPEN = "Some items still need doing or waiving before this move.";

export const MIN_SALES = 3;
export const REASON_MIN = 3;
export const REASON_MAX = 300;

/** `covers`: for `offer.verdict`, the deal-breakers it was given for. */
export type Waiver = { reason: string; by: string | null; at: string | null; covers?: string[] };

export type GateItem = {
  id: GateItemId;
  label: string;
  /** "info": nothing anyone can do here, so it never blocks. */
  state: "done" | "open" | "waived" | "info";
  /** One line: what's left, or what was found. */
  detail: string;
  /** Where to fix it; null when it's done. */
  href: string | null;
  waivable: boolean;
  /** Why it can't be waived as things stand (the price override isn't set). */
  waiveBlocked: string | null;
  waiver: Waiver | null;
  /** The To resolve items behind it (the same ones the overview and the step rail show); empty when done or waived. */
  items: ResolveItem[];
};

export type Gate = {
  key: GateKey;
  title: string;
  items: GateItem[];
  open: number;
  /** Information only: what the next gate will hold and this stage has no field for. */
  later: ResolveItem[];
};

export const GATE_TITLES: Record<GateKey, string> = {
  quick: "Quick screen → Full feasibility",
  full: "Full feasibility → Prior to offer",
  offer: "Prior to offer → Offer made",
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function isWaivable(id: string): id is WaivableItem {
  return (WAIVABLE_ITEMS as readonly string[]).includes(id);
}

/** sites.gate_waivers → known, well-formed waivers only. */
export function readWaivers(json: Json | undefined): Partial<Record<WaivableItem, Waiver>> {
  const out: Partial<Record<WaivableItem, Waiver>> = {};
  if (!isObj(json)) return out;
  for (const [k, v] of Object.entries(json)) {
    if (!isWaivable(k) || !isObj(v) || typeof v.reason !== "string" || !v.reason.trim()) continue;
    out[k] = { reason: v.reason, by: typeof v.by === "string" ? v.by : null, at: typeof v.at === "string" ? v.at : null, ...(Array.isArray(v.covers) ? { covers: v.covers.filter((c): c is string => typeof c === "string") } : {}) };
  }
  return out;
}

/** A waiver's reason as typed: required, 3 to 300 characters. */
export function parseWaiverReason(raw: unknown, missing = "Give a short reason for waiving this."): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (reason.length < REASON_MIN) return { ok: false, error: missing };
  if (reason.length > REASON_MAX) return { ok: false, error: `Keep the reason to ${REASON_MAX} characters.` };
  return { ok: true, reason };
}

const inputsOf = (bundle: SiteBundle): Record<string, unknown> => (isObj(bundle.scenario?.inputs) ? (bundle.scenario!.inputs as Record<string, unknown>) : {});
const positive = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export { confirmedSalesInPrice, hasPriceOverride };

/** Whether the `full.sales` item may be waived: there is an override, or an adopted price, to give a reason for. */
export function canWaiveSales(bundle: SiteBundle): boolean {
  return hasPriceOverride(bundle) || priceNeedsEvidence(bundle) !== null;
}

/** Where the quick screen fixes what stops the money figures, by the engine's name for it. */
const QUICK_FIX: readonly [starts: string, anchor: string][] = [
  ["Purchase price", "q-purchase"],
  ["mApprove", "q-total"],
  ["mBuild", "q-total"],
  ["mSell", "q-total"],
  // The finish level sets the build rate and floor area.
  ["Build rate", "q-quality"],
  ["GFA per dwelling", "q-quality"],
];

/** Other gaps that stop the full result ("inputs" is the engine's own reasons). */
const NEEDED = new Set<string>(["siteArea", "frontage", "purchase", "inputs"]);

type Draft = { id: GateItemId; label: string; done: boolean; detail: string; href: string | null; waiveBlocked?: string | null; items?: ResolveItem[]; info?: boolean };

function summarise(items: readonly ResolveItem[], fallback: string): { detail: string; href: string | null; items: ResolveItem[] } {
  if (!items.length) return { detail: fallback, href: null, items: [] };
  const more = items.length > 1 ? ` (and ${items.length - 1} more)` : "";
  return { detail: `${items[0].text}${more}`, href: items[0].href, items: [...items] };
}

function finish(key: GateKey, drafts: Draft[], waivers: Partial<Record<WaivableItem, Waiver>>, later: ResolveItem[] = []): Gate {
  const items = drafts.map((d): GateItem => {
    const waivable = isWaivable(d.id);
    const waiver = waivable ? (waivers[d.id as WaivableItem] ?? null) : null;
    const state = d.done ? "done" : d.info ? "info" : waiver ? "waived" : "open";
    return { id: d.id, label: d.label, state, detail: d.detail, href: d.done ? null : d.href, waivable, waiveBlocked: d.waiveBlocked ?? null, waiver, items: state === "open" ? (d.items ?? []) : [] };
  });
  return { key, title: GATE_TITLES[key], items, open: items.filter((i) => i.state === "open").length, later };
}

/**
 * The gate for one move. `results` is the site's current calculation (what
 * the page shows Analysts and Admins); `pathway` is `pathwayAssessment`.
 * Built for editors: Viewers' bundles have no lookup or research to judge by.
 */
export function gateFor(key: Exclude<GateKey, "offer">, bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, pathway: PathwayAssessment): Gate {
  const s = bundle.site;
  const id = s.id;
  const mode = bundle.scenario?.mode ?? "quick";
  const waivers = readWaivers(s.gate_waivers);
  const by = (pred: (i: ResolveItem) => boolean) => resolve.items.filter(pred);
  const blank = new Set<string>(blankControls(bundle));
  const cant = results?.issues.length ? `Can't calculate: ${results.issues.join("; ")}` : "Can't calculate yet";

  if (key === "quick") {
    const address = !!s.address?.trim();
    const looked = !!bundle.planning;
    const areaFrontage = by((i) => (i.field === "siteArea" || i.field === "frontage") && i.id !== WIDTH_ITEM);
    // An unconfirmed zone or a difference is held by the next gate: only what this item needs is listed.
    const zoneItems = by((i) => (i.field === "zone" || i.field === "permissibility") && (i.group === "gaps" || i.group === "flags"));
    const calculates = results?.status === "ok" || !!results?.analysis;
    const fix = QUICK_FIX.find(([k]) => results?.issues.some((i) => i.startsWith(k)))?.[1] ?? "results";
    const zoneDone = !!s.zone?.trim() && s.permissibility === "Permitted";
    const price = positive(inputsOf(bundle).purchase);
    return finish(
      "quick",
      [
        {
          id: "quick.lookup",
          label: "Address and planning lookup",
          done: address && looked,
          detail: !address ? "Address: not entered" : looked ? "Looked up" : "Planning lookup not run yet",
          href: !address ? fieldHref(id, mode, "address") : planningHref(id, mode),
        },
        { id: "quick.areaFrontage", label: "Site area and frontage confirmed", done: !areaFrontage.length, ...summarise(areaFrontage, "Confirmed") },
        {
          id: "quick.zone",
          label: "Zone and permissibility",
          done: zoneDone,
          ...(zoneDone ? { detail: `${s.zone}, permitted`, href: null, items: [] } : summarise(zoneItems, s.permissibility === "Prohibited" ? "Prohibited in this zone" : "Permissibility not yet checked")),
          ...(!zoneDone && !zoneItems.length ? { href: fieldHref(id, mode, "permissibility") } : {}),
        },
        { id: "quick.price", label: "Purchase price", done: price, detail: price ? "Entered" : "Purchase price: not entered", href: fieldHref(id, mode, "purchase"), items: by((i) => i.field === "purchase" && i.group === "gaps") },
        {
          id: "quick.result",
          label: "The quick result calculates",
          done: calculates,
          detail: results?.status === "ok" ? "Calculates" : calculates ? "The figures calculate. No verdict until the missing values are filled in" : cant,
          href: quickHref(id, fix),
        },
      ],
      waivers,
      by((i) => (i.group === "gaps" && blank.has(i.field)) || i.id === WIDTH_ITEM),
    );
  }

  const differences = by((i) => i.group === "differences" && i.field !== DOCUMENTS_FIELD);
  const unconfirmed = by((i) => (i.group === "unconfirmed" && i.field !== "sales" && i.id !== MISSING_PLAN_ITEM) || i.id === WIDTH_ITEM);
  const couldnt = by((i) => i.status === "Couldn't check" && i.field !== PATHWAY_FIELD && i.id !== CONTRIBUTIONS_PLAN_ITEM);
  const sales = confirmedSalesInPrice(bundle);
  const override = hasPriceOverride(bundle);
  const dupMap = possibleDuplicates(bundle.sales);
  const dups = bundle.sales.filter((x) => x.included && dupMap.get(x.id)?.length);
  const evidence = by((i) => i.id === PRICE_EVIDENCE_ITEM)[0];
  const later = resolve.checkLater.some((i) => i.id === PRICE_EVIDENCE_ITEM);
  // Closed on the Sales step by any one of three (D2): the sales, an appraisal, or checking later.
  const supported = appraisalSupports(bundle);
  const salesDone = later || (!evidence && evidenceNeeded(bundle) === null && (sales >= MIN_SALES || supported));
  const pathwayItem = by((i) => i.field === PATHWAY_FIELD)[0];
  return finish(
    "full",
    [
      { id: "full.differences", label: "No differences waiting", done: !differences.length, ...summarise(differences, "None waiting") },
      { id: "full.unconfirmed", label: "Values confirmed", done: !unconfirmed.length, ...summarise(unconfirmed, "All confirmed") },
      {
        id: "full.research",
        label: "Research done",
        done: s.research_status === "done",
        detail: s.research_status === "done" ? "Done" : "Claude research not run yet",
        href: researchHref(id, "research"),
      },
      {
        id: "full.sales",
        label: adoptedOf(bundle) && evidence ? "Sales evidence for the adopted product's price" : `${MIN_SALES} confirmed sales in the price, or an appraisal`,
        done: salesDone,
        detail: later ? "Accepted, to check later" : salesDone && supported ? "An appraisal supports the price" : evidence && (adoptedOf(bundle) || !override) ? evidence.text : sales >= MIN_SALES ? `${plural(sales, "confirmed sale")} in the price` : override ? `${plural(sales, "confirmed sale")} in the price; a price override is set: waive this to record why` : `${plural(sales, "confirmed sale")} in the price`,
        href: fullHref(id, "sales", "sales"),
        items: evidence ? [evidence] : [],
        waiveBlocked: canWaiveSales(bundle) ? null : "Use 3 confirmed sales, an appraisal or \"Accept, check later\" on Sales, or enter your own price there first.",
      },
      {
        id: "full.duplicates",
        label: "No possible duplicates in the price",
        done: !dups.length,
        detail: dups.length ? `${dups[0].address} may be the same sale as ${dupMap.get(dups[0].id)!.join(" and ")}` : "None",
        href: fullHref(id, "sales", "sales"),
        items: by((i) => i.group === "duplicates" && dups.some((d) => i.id === `duplicates:${d.id}`)),
      },
      { id: "full.couldntCheck", label: "Nothing left as couldn't check", done: !couldnt.length, ...summarise(couldnt, "None") },
      {
        id: "full.pathway",
        // A ranked option means a rule pack covers the site: a pathway has to be adopted (owner, 19 Dec 2026).
        label: pathway.state === "adopt" || adoptedOf(bundle) ? "Pathway adopted" : "Pathway assessed",
        done: pathway.state === "done",
        detail: pathwayItem?.text ?? pathway.text,
        href: fullHref(id, "pathway", "pathway-assessment"),
        items: pathwayItem ? [pathwayItem] : [],
        info: pathway.noPack === true,
      },
      {
        id: "full.result",
        label: "The full result calculates",
        done: results?.status === "ok",
        detail: results?.status === "ok" ? "Calculates" : cant,
        href: fullHref(id, "finance", "results"),
        items: by((i) => i.group === "gaps" && (blank.has(i.field) || NEEDED.has(i.field))),
      },
    ],
    waivers,
  );
}

/** Why a site is a No-go now: each deal-breaker's item id, and "margin" when the price is too high for the target. */
export function noGoKeys(results: StoredResults | null, resolve: ToResolve): string[] {
  const keys = resolve.items.filter((i) => isDealBreaker(i.id)).map((i) => i.id);
  if (results?.full?.verdict === "no-go" && results.full.reasons.some((r) => r.startsWith("Margin on cost"))) keys.push("margin");
  // Never a No-go with nothing named: the waiver must have something to be for.
  if (!keys.length && results?.full?.verdict !== "go" && results?.full?.verdict !== "marginal") keys.push(results?.full ? "no-go" : "no-verdict");
  return keys;
}

/** Prior to offer → Offer made (C3). Everything here is fixed on Prior to offer or earlier. */
export function offerGate(bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, pathway: PathwayAssessment, ev: PathwayEvaluation | null, today: string): Gate {
  const id = bundle.site.id;
  const waivers = readWaivers(bundle.site.gate_waivers);
  const by = (pred: (i: ResolveItem) => boolean) => resolve.items.filter(pred);
  const at = (anchor: string) => priorHref(id, anchor);

  const settings = readOffer(bundle);
  const prices = offerPrices(bundle, settings.target, settings.min);
  const unreached = prices && [!prices.max && settings.target, !prices.walkAway && settings.min].filter((m) => m !== false);

  const why = noGoKeys(results, resolve);
  const stops = by((i) => isDealBreaker(i.id));
  const verdictWaiver = waivers["offer.verdict"];
  const fresh = verdictWaiver ? why.filter((k) => !(verdictWaiver.covers ?? []).includes(k)) : [];
  // A waiver given for something else doesn't cover what has come up since.
  if (fresh.length) delete waivers["offer.verdict"];
  // The margin as well as the deal-breakers, when both make it a No-go.
  const noGo = { detail: results?.full?.verdict === "no-go" ? results.full.reasons.join("; ") : stops.length ? stops.map((i) => i.short).join("; ") : "No verdict yet", href: stops[0]?.href ?? fullHref(id, "finance", "results"), items: stops };

  const readings = by((i) => i.field === DOCUMENTS_FIELD);
  const inOffer = carried(offerConditions(bundle, resolve, ev, today));
  // Which plan applies is settled on Prior to offer, so only this gate waits for it. On the Check later list, its ticked condition carries it.
  const planOpen = [...resolve.items, ...resolve.checkLater].find((i) => (i.id === CONTRIBUTIONS_PLAN_ITEM || i.id === MISSING_PLAN_ITEM) && !inOffer.has(i.id));
  const contributions = readContributions(bundle.scenario?.contributions)?.items.length ? (planOpen?.text ?? contributionFlags(bundle)[0]?.text) : "Contributions: not itemised yet";
  const terms = appliedTerms(bundle) ? termsFlags(bundle, today)[0]?.text : "No lender terms applied yet";
  const flags = quoteFlags(bundle, today);
  const quote = (scope: "demolition" | "build"): string | undefined => {
    const q = appliedQuotes(bundle).find((x) => x.scope === scope);
    return q ? flags.find((f) => f.quoteId === q.id)?.text : `No ${scope} quote applied yet`;
  };
  const demolish = (buildBasis(bundle)?.demo ?? 1) > 0;
  const demolition = demolish ? quote("demolition") : undefined;
  const build = quote("build");
  const adopted = adoptedOf(bundle);
  const usesPattern = ev?.state === "evaluated" && !!adopted && !!ev.options.find((o) => o.key === adopted.key)?.tests.some((t) => t.pattern);
  const surveyed = !!readStreetLots(bundle);
  const flood = floodLines(bundle, floodLayerStatus(bundle)).done;

  const ownRow = new Set(flags.filter((f) => appliedQuotes(bundle).some((q) => q.id === f.quoteId && q.scope !== "allowance")).map((f) => `flags:quote:${f.quoteId}:${f.kind}`));
  // Checked later means before the offer binds: confirmed, or a ticked condition like anything else (owner, 27 Dec 2026).
  const others = [...resolve.items, ...resolve.checkLater].filter((i) => !isDealBreaker(i.id) && !i.id.startsWith(ALLOWANCE_ITEM) && i.id !== STALE_APPRAISAL_ITEM && !(i.id === PRICE_EVIDENCE_ITEM && !adopted && waivers["full.sales"]) && ![DOCUMENTS_FIELD, CONTRIBUTIONS_FIELD, TERMS_FIELD].includes(i.field) && !ownRow.has(i.id) && !(i.field === PATHWAY_FIELD && pathway.noPack));
  const open = others.filter((i) => !inOffer.has(i.id));
  const pack = bundle.packs?.[0];
  const packed = !!pack && packCurrent(bundle, results, resolve, ev, today);

  return finish(
    "offer",
    [
      {
        id: "offer.result",
        label: "The max offer and walk-away price calculate",
        done: !!prices && !unreached!.length,
        detail: !prices ? (results?.issues.length ? `Can't calculate: ${results.issues.join("; ")}` : "Can't calculate yet") : unreached!.length ? `No land price gives a ${unreached!.join("% or ")}% margin` : "Calculate",
        href: prices ? at("offer-pack") : fullHref(id, "finance", "results"),
      },
      {
        id: "offer.verdict",
        label: "The verdict isn't a No-go",
        done: !why.length,
        ...(why.length ? { ...noGo, detail: `${noGo.detail}. ${fresh.length ? "Not covered by the earlier waiver: waive it again with a reason" : "A ticked condition doesn't clear it: resolve it, or waive it with a reason"}` } : { detail: results!.full!.label, href: null }),
      },
      { id: "offer.certificate", label: "s10.7 certificate read and applied", done: documentReviewed(bundle, "certificate"), detail: documentReviewed(bundle, "certificate") ? "Applied" : "No s10.7 certificate applied yet", href: at("documents") },
      { id: "offer.contract", label: "Vendor's contract read and applied", done: documentReviewed(bundle, "contract"), detail: documentReviewed(bundle, "contract") ? "Applied" : "No contract reviewed yet", href: at("documents") },
      { id: "offer.readings", label: "No reading waiting for review", done: !readings.length, ...summarise(readings, "None waiting") },
      { id: "offer.contributions", label: "Contributions itemised", done: !contributions, detail: contributions ?? "Itemised, and equal to the feasibility's figure", href: at("contributions"), items: [...new Set([...by((i) => i.field === CONTRIBUTIONS_FIELD), ...(planOpen ? [planOpen] : [])])] },
      { id: "offer.terms", label: "Lender terms applied and in date", done: !terms, detail: terms ?? "Applied", href: at("lender-terms"), items: by((i) => i.field === TERMS_FIELD) },
      { id: "offer.demolition", label: "Demolition quote applied and in date", done: !demolition, detail: demolition ?? (demolish ? "Applied" : "No demolition cost"), href: at("quotes") },
      { id: "offer.build", label: "Build quote applied and in date", done: !build, detail: build ?? "Applied", href: at("quotes") },
      ...(usesPattern ? [{ id: "offer.streetLots" as const, label: "Street lot survey saved", done: surveyed, detail: surveyed ? "Saved" : "The adopted pathway is tested against the street's lots: survey the street", href: at("street-survey") }] : []),
      { id: "offer.flood", label: "Council flood mapping answered", done: flood, detail: flood ? "Answered" : "Council flood and overland flow mapping: not answered yet", href: at("flood") },
      { id: "offer.openItems", label: "Everything else resolved, or a ticked condition of the offer", done: !open.length, ...summarise(open, others.length ? "Carried as conditions of the offer" : "Nothing open") },
      { id: "offer.pack", label: "Offer pack saved and up to date", done: packed, detail: packed ? `Version ${pack!.version}` : pack ? `Version ${pack.version} is out of date: save the offer pack again` : "No offer pack saved yet", href: at("offer-pack") },
    ],
    waivers,
  );
}

export type SiteGates = {
  evaluation: PathwayEvaluation | null;
  pathway: PathwayAssessment;
  resolve: ToResolve;
  gates: Record<GateKey, Gate>;
};

/** Everything the tracker and the gates need, with the pathway evaluated once. */
export function siteGates(bundle: SiteBundle, results: StoredResults | null, today: string = sydneyDay(new Date())): SiteGates {
  const evaluation = pathwayEvaluation(bundle, today);
  const pathway = pathwayAssessment(bundle, evaluation);
  const resolve = toResolve(bundle, results, { pathway: evaluation, today });
  return {
    evaluation,
    pathway,
    resolve,
    gates: { quick: gateFor("quick", bundle, results, resolve, pathway), full: gateFor("full", bundle, results, resolve, pathway), offer: offerGate(bundle, results, resolve, pathway, evaluation, today) },
  };
}

/** Open items on the gates a move to `to` would pass; empty means the move may go ahead. */
export function blockingItems(gates: Record<GateKey, Gate>, from: string, to: SiteStatus): GateItem[] {
  return gatesCrossed(from, to).flatMap((k) => gates[k].items.filter((i) => i.state === "open"));
}
