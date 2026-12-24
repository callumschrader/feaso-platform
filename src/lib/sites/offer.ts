/**
 * The offer pack's prices and settings (Package C3). Pure, tested.
 *
 *   max offer    the land price at the target margin on cost
 *   walk-away    the land price at the minimum acceptable margin
 *
 * Both are the engine's own residual land value with the margin swapped, so
 * duty, finance and allowances are recalculated at each price. The margins
 * here belong to the offer pack only (owner, 24 Dec 2026): the verdict, the
 * header's max offer and the Sites list keep the organisation's target.
 *
 * `site_offers` keeps only what a person changed or ticked.
 */
import { calc } from "../engine/core/calc.ts";
import { residualLandValue } from "../engine/core/solvers.ts";
import { devTypeOf } from "./dev-types.ts";
import { targetMarginPct } from "./engine-request.ts";
import { coreOf, noContacts, overLimitAt } from "./lender.ts";
import { TARGET_MAX, TARGET_MIN, TARGET_STEP } from "./settings-limits.ts";
import type { Json, SiteBundle } from "./types.ts";

/** The minimum acceptable margin on cost until a site sets its own (owner, 24 Dec 2026). */
export const DEFAULT_MIN_MARGIN = 15;
export const TEXT_MAX = 500;
export const MAX_CUSTOM = 20;
const MAX_CONDITIONS = 100;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Typed text as the pack prints it: contact details, ABNs and titled names out. A plain name can't be spotted, so a person checks before saving. */
export const cleanText = (v: unknown, max = TEXT_MAX): string => noContacts(typeof v === "string" ? v.replace(/\b(?:ABN|ACN)\b[\s:]*(?:\d\s?){9,11}/gi, "[removed]") : "", max);

/** `text` null: the suggested wording, which follows the site. */
export type SavedCondition = { key: string; text: string | null; include: boolean; custom: boolean };
export type OfferSettings = {
  target: number;
  min: number;
  /** The organisation's target, which the verdict uses. */
  orgTarget: number;
  conditions: SavedCondition[];
  /** Risk key → the person's mitigation. */
  mitigations: Record<string, string>;
};

export function readConditions(json: Json | undefined): SavedCondition[] {
  return (Array.isArray(json) ? json : []).flatMap((c) =>
    isObj(c) && typeof c.key === "string" ? [{ key: c.key, text: typeof c.text === "string" && c.text.trim() ? c.text : null, include: c.include === true, custom: c.custom === true }] : [],
  );
}

export function readOffer(bundle: SiteBundle): OfferSettings {
  const o = bundle.offer;
  const orgTarget = targetMarginPct(bundle.orgDefaults, devTypeOf(bundle));
  const target = o?.target_margin_pct ?? orgTarget;
  const mitigations: Record<string, string> = {};
  for (const [k, v] of Object.entries(isObj(o?.risks) ? o.risks : {})) if (isObj(v) && typeof v.mitigation === "string" && v.mitigation.trim()) mitigations[k] = v.mitigation;
  return { target, min: Math.min(target, o?.min_margin_pct ?? DEFAULT_MIN_MARGIN), orgTarget, conditions: readConditions(o?.conditions), mitigations };
}

export type OfferEdit = { target: number | null; min: number | null; conditions: SavedCondition[]; risks: Record<string, { mitigation: string }> };

/** What the browser sends, checked. A blank margin goes back to the default. */
export function parseOffer(raw: unknown, orgTarget: number): { ok: true; value: OfferEdit } | { ok: false; errors: string[] } {
  if (!isObj(raw)) return { ok: false, errors: ["Not an offer"] };
  const errors: string[] = [];
  const margin = (v: unknown, name: string, lo: number): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "string" ? Number(v.trim().replace(/%$/, "")) : typeof v === "number" ? v : NaN;
    if (!Number.isFinite(n) || n < lo || n > TARGET_MAX || Math.abs(n / TARGET_STEP - Math.round(n / TARGET_STEP)) > 1e-9) {
      errors.push(`${name}: ${lo}% to ${TARGET_MAX}%, in steps of ${TARGET_STEP}%`);
      return null;
    }
    return n;
  };
  const target = margin(raw.target, "Target margin", TARGET_MIN);
  const min = margin(raw.min, "Minimum margin", 0);
  if (!errors.length && min !== null && min > (target ?? orgTarget)) errors.push("Minimum margin: can't be more than the target margin");
  const conditions: SavedCondition[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(raw.conditions) ? raw.conditions : [];
  if (list.length > MAX_CONDITIONS) errors.push(`At most ${MAX_CONDITIONS} conditions`);
  for (const c of list.slice(0, MAX_CONDITIONS)) {
    const key = isObj(c) && typeof c.key === "string" ? c.key.slice(0, 200) : "";
    if (!isObj(c) || !key || seen.has(key)) continue;
    seen.add(key);
    const custom = key.startsWith("custom:");
    const text = cleanText(c.text) || null;
    if (custom && !text) {
      errors.push("A condition you added needs its wording");
      continue;
    }
    conditions.push({ key, text, include: c.include === true, custom });
  }
  if (conditions.filter((c) => c.custom).length > MAX_CUSTOM) errors.push(`At most ${MAX_CUSTOM} conditions of your own`);
  const risks: OfferEdit["risks"] = {};
  for (const [k, v] of Object.entries(isObj(raw.mitigations) ? raw.mitigations : {}).slice(0, 100)) {
    const mitigation = cleanText(v);
    if (mitigation) risks[k.slice(0, 200)] = { mitigation };
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: { target, min, conditions, risks } };
}

/* ------------------------------------------------------------------ */
/* Prices                                                               */
/* ------------------------------------------------------------------ */

export type OfferPrice = {
  price: number;
  marginOnCost: number;
  profit: number;
  equity: number;
  totalCost: number;
  equityIRR: number | null;
  /** More equity than the model shows, because the loan would pass the lender's limit at this price. */
  extraEquity: number;
};
export type OfferPrices = { entered: OfferPrice | null; max: OfferPrice | null; walkAway: OfferPrice | null };

/** Null when the feasibility doesn't calculate; `entered` when no price is entered; `max` or `walkAway` is null when no land price gives that margin. */
export function offerPrices(bundle: SiteBundle, target: number, min: number): OfferPrices | null {
  const core = coreOf(bundle);
  if (!core) return null;
  let base;
  try {
    base = calc(core);
  } catch {
    return null;
  }
  if (!Number.isFinite(base.profit) || base.grossRevenue <= 0) return null;
  const at = (r: ReturnType<typeof calc>): OfferPrice => ({
    price: r.purchase,
    marginOnCost: r.marginOnCost,
    profit: r.profit,
    equity: r.equity,
    totalCost: r.totalDevelopmentCost,
    equityIRR: Number.isFinite(r.equityIRR) ? r.equityIRR : null,
    extraEquity: overLimitAt(bundle, core, r.purchase),
  });
  const solve = (margin: number): OfferPrice | null => {
    const r = calc(core, { purchase: residualLandValue({ ...core, target: margin }, base) });
    // The search ends at its limits when no price reaches the margin.
    return r.purchase >= 1 && Math.abs(r.marginOnCost - margin / 100) < 1e-6 ? at(r) : null;
  };
  return { entered: base.purchase > 0 ? at(base) : null, max: solve(target), walkAway: solve(min) };
}
