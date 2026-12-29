/**
 * "Accept and check later" (Package D1). Pure, tested.
 *
 * A person can accept an unconfirmed value for now: it stops holding the
 * current gate and moves to the Check later list, where it stays (after Offer
 * made too) until someone confirms it or takes it off the list. The value
 * itself stays unconfirmed, so the verdict is Marginal at best and the engine
 * request doesn't move.
 *
 * Only unconfirmed values, and (D3, owner 27 Dec 2026) a blank lot size
 * minimum, which then reads "Not known – check later", never a number, and
 * holds the verdict at Marginal. Never a deal-breaker, a failed test, any other blank, an
 * undecided difference or a duplicate; nor a single sale, which is settled on
 * the Sales step. The price itself can be (D2): the item opens again when the
 * price or the product's floor area changes.
 *
 * A checklist item nobody has answered can be too (D4): it stays blank, so the
 * verdict stays Marginal, and is listed only because someone put it there.
 * Allowances not yet firmed up are on the same list by themselves
 * (to-resolve.ts): they have no entry here and come off with the quote or report.
 *
 * `sites.check_later`: {"<item id>": {basis, label, note, by, at}}. `basis`
 * hashes the value accepted: when the value changes, the item opens again.
 * Viewers can read it, so it never holds a sale or anything from a document.
 */
import { missingPlansHere } from "./contributions-plan.ts";
import { canonicalJson, hash53 } from "./results.ts";
import { priceInUse, productGfa } from "./sale-price.ts";
import type { ResolveItem } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";

export type CheckLaterEntry = { basis: string; label: string; note: string | null; by: string | null; at: string | null };

const LABEL_MAX = 120;

/** The sale price has too little evidence behind it (P4, D2): holds the `full.sales` gate item. */
export const PRICE_EVIDENCE_ITEM = "unconfirmed:adoptedPrice";
/** A contributions plan the rules expect but don't hold may be the site's (D5d): the verdict is Marginal at best until a person says which applies. */
export const MISSING_PLAN_ITEM = "unconfirmed:contributionsPlan";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const at = (json: unknown, key: string): unknown => (isObj(json) ? json[key] : undefined);

export function readCheckLater(json: unknown): Record<string, CheckLaterEntry> {
  const out: Record<string, CheckLaterEntry> = {};
  if (!isObj(json)) return out;
  for (const [id, e] of Object.entries(json)) {
    if (!isObj(e) || typeof e.basis !== "string") continue;
    const s = (k: string) => (typeof e[k] === "string" ? (e[k] as string) : null);
    out[id] = { basis: e.basis, label: s("label") ?? "", note: s("note"), by: s("by"), at: s("at") };
  }
  return out;
}

/** The minimums that can be left as not known. */
export const LOT_SIZE_KEYS = ["minLot", "minSub"] as const;
const isLotSizeGap = (i: Pick<ResolveItem, "id" | "group" | "field">) => i.group === "gaps" && (LOT_SIZE_KEYS as readonly string[]).includes(i.field) && i.id === `gaps:${i.field}`;

/** A blank lot size minimum someone accepted to check later. Entering a value, or "no minimum", ends it. */
export function isNotKnownLater(bundle: SiteBundle, key: string): boolean {
  return isCheckLater(bundle, { id: `gaps:${key}`, group: "gaps", field: key });
}

export function canCheckLater(i: Pick<ResolveItem, "id" | "group" | "field">): boolean {
  if (isLotSizeGap(i)) return true;
  return i.group === "unconfirmed" && i.id.startsWith("unconfirmed:") && (i.field !== "sales" || i.id === PRICE_EVIDENCE_ITEM);
}

/** The value an item is about, whatever its source says. */
function valueOf(bundle: SiteBundle, field: string): unknown {
  const s = bundle.site;
  if (field.startsWith("check:")) {
    const c = at(s.checks, field.slice(6));
    return [at(c, "s") || null, at(c, "sev"), at(c, "cost"), at(c, "months")].map((v) => v ?? null);
  }
  const control = at(s.controls, field);
  if (isObj(control)) return [control.value ?? null, control.none === true];
  const fact = at(s.facts, field);
  if (isObj(fact)) return fact.value ?? null;
  switch (field) {
    case "siteArea":
      return s.site_area_m2;
    case "frontage":
      return s.frontage_m;
    case "lotDp":
      return s.lot_dp;
    case "location":
      return [s.lat, s.lng];
    case "zone":
    case "council":
    case "permissibility":
    case "pathway":
      return s[field];
    case "sales":
      return [priceInUse(bundle), productGfa(bundle.scenario)];
    case "contributions":
      return missingPlansHere(bundle);
    case "gfaEach":
      return at(bundle.scenario?.inputs, "gfaEach") ?? null;
    default:
      return null;
  }
}

export function basisOf(bundle: SiteBundle, i: Pick<ResolveItem, "id" | "field">): string {
  return hash53(canonicalJson([i.id, valueOf(bundle, i.field) ?? null]));
}

/** Whether this item was accepted to check later, at the value it has now. */
export function isCheckLater(bundle: SiteBundle, i: Pick<ResolveItem, "id" | "group" | "field">, entries = readCheckLater(bundle.site.check_later)): boolean {
  return canCheckLater(i) && entries[i.id]?.basis === basisOf(bundle, i);
}

/** What `sites.check_later` becomes: entries whose value has changed or been confirmed since are dropped. */
export function withCheckLater(bundle: SiteBundle, listed: readonly ResolveItem[], item: ResolveItem, add: { by: string; at: string } | null): Record<string, CheckLaterEntry> {
  const had = readCheckLater(bundle.site.check_later);
  const out: Record<string, CheckLaterEntry> = {};
  for (const i of listed) if (i.id !== item.id && isCheckLater(bundle, i, had)) out[i.id] = had[i.id];
  if (add) out[item.id] = { basis: basisOf(bundle, item), label: item.short.split(" — ")[0].slice(0, LABEL_MAX), note: null, ...add };
  return out;
}
