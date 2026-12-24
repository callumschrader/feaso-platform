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
 * price override in place of 3 confirmed sales is the `full.sales` waiver, so
 * it can only be recorded when an override is set, or while an adopted
 * product's price needs sales evidence (P4), which the same waiver covers.
 */
import { possibleDuplicates } from "../research/dedupe.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { pathwayAssessment, pathwayEvaluation, type PathwayAssessment } from "./pathways.ts";
import type { StoredResults } from "./results.ts";
import { blankControls } from "./engine-request.ts";
import { fieldHref, fullHref, planningHref, quickHref, researchHref } from "./routes.ts";
import { gatesCrossed, type GateKey, type SiteStatus } from "./stages.ts";
import { adoptedOf, priceNeedsEvidence } from "./adopted.ts";
import { DOCUMENTS_FIELD, PATHWAY_FIELD, PRICE_EVIDENCE_ITEM, toResolve, type ResolveItem, type ToResolve } from "./to-resolve.ts";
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
] as const;
export type WaivableItem = (typeof WAIVABLE_ITEMS)[number];
export type GateItemId = WaivableItem | "quick.result" | "full.result";

/** moveStage's refusal when a gate has open items (the client then reopens the gate). */
export const GATE_OPEN = "Some items still need doing or waiving before this move.";

export const MIN_SALES = 3;
export const REASON_MIN = 3;
export const REASON_MAX = 300;

export type Waiver = { reason: string; by: string | null; at: string | null };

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
    out[k] = { reason: v.reason, by: typeof v.by === "string" ? v.by : null, at: typeof v.at === "string" ? v.at : null };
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

/** True when a sale price override is set (the alternative to 3 confirmed sales). */
export function hasPriceOverride(bundle: SiteBundle): boolean {
  return positive(inputsOf(bundle).priceOverride);
}

/** Whether the `full.sales` item may be waived: there is an override, or an adopted price, to give a reason for. */
export function canWaiveSales(bundle: SiteBundle): boolean {
  return hasPriceOverride(bundle) || priceNeedsEvidence(bundle) !== null;
}

/** Sales used in the price and confirmed. */
export function confirmedSalesInPrice(bundle: SiteBundle): number {
  return bundle.sales.filter((s) => s.included && s.accepted !== false).length;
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
export function gateFor(key: GateKey, bundle: SiteBundle, results: StoredResults | null, resolve: ToResolve, pathway: PathwayAssessment): Gate {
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
    const areaFrontage = by((i) => i.field === "siteArea" || i.field === "frontage");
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
      by((i) => i.group === "gaps" && blank.has(i.field)),
    );
  }

  const differences = by((i) => i.group === "differences" && i.field !== DOCUMENTS_FIELD);
  const unconfirmed = by((i) => i.group === "unconfirmed" && i.field !== "sales");
  const couldnt = by((i) => i.status === "Couldn't check" && i.field !== PATHWAY_FIELD);
  const sales = confirmedSalesInPrice(bundle);
  const override = hasPriceOverride(bundle);
  const dupMap = possibleDuplicates(bundle.sales);
  const dups = bundle.sales.filter((x) => x.included && dupMap.get(x.id)?.length);
  const evidence = by((i) => i.id === PRICE_EVIDENCE_ITEM)[0];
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
        label: evidence ? "Sales evidence for the adopted product's price" : `${MIN_SALES} confirmed sales in the price, or a price override`,
        done: sales >= MIN_SALES && !evidence,
        detail: evidence ? evidence.text : sales >= MIN_SALES ? `${plural(sales, "confirmed sale")} in the price` : override ? `${plural(sales, "confirmed sale")} in the price; a price override is set: waive this to record why` : `${plural(sales, "confirmed sale")} in the price`,
        href: fullHref(id, "sales", "sales"),
        items: evidence ? [evidence] : [],
        waiveBlocked: canWaiveSales(bundle) ? null : "Set a sale price override on Sales first, or use 3 confirmed sales.",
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

export type SiteGates = {
  evaluation: PathwayEvaluation | null;
  pathway: PathwayAssessment;
  resolve: ToResolve;
  gates: Record<GateKey, Gate>;
};

/** Everything the tracker and the gates need, with the pathway evaluated once. */
export function siteGates(bundle: SiteBundle, results: StoredResults | null, today?: string): SiteGates {
  const evaluation = pathwayEvaluation(bundle, today);
  const pathway = pathwayAssessment(bundle, evaluation);
  const resolve = toResolve(bundle, results, { pathway: evaluation, today });
  return {
    evaluation,
    pathway,
    resolve,
    gates: { quick: gateFor("quick", bundle, results, resolve, pathway), full: gateFor("full", bundle, results, resolve, pathway) },
  };
}

/** Open items on the gates a move to `to` would pass; empty means the move may go ahead. */
export function blockingItems(gates: Record<GateKey, Gate>, from: string, to: SiteStatus): GateItem[] {
  return gatesCrossed(from, to).flatMap((k) => gates[k].items.filter((i) => i.state === "open"));
}
