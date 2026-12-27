/**
 * The sale price in use, who chose it, and the appraisal behind it (Package
 * D2). Pure, tested.
 *
 * `inputs.priceOverride` stays the engine's input. `scenarios.sale_price`
 * records where it came from: a typed price with the floor area it's for and
 * the reason, or the median-adjusted price, worked out from the sales each
 * time. Without a record nothing changes: the override if there is one, else
 * the plain median, exactly as before (no request hash moves).
 *
 * Viewers can read both columns: never a sale, a name or a document's words.
 */
import { compStats } from "../engine/core/comps.ts";
import type { Comp } from "../engine/core/types.ts";
import { ASSUMED_PREFIX, assumedText, DEFAULT_ELASTICITY, salesBase, scaledPrice, similarMedian, similarSize, type PriceBase, type SimilarMedian } from "../pathways/price.ts";
import { adoptedOf } from "./adopted.ts";
import type { Json, SiteBundle } from "./types.ts";

export type PriceEntry = {
  choice: "typed" | "median";
  /** The price when it was chosen. A median moves with the sales afterwards. */
  price: number | null;
  /** The floor area of the dwelling it's for (m²); null = not recorded. */
  gfa: number | null;
  reason: string | null;
  by: string | null;
  at: string | null;
};
export type SalePrice = PriceEntry & { history: PriceEntry[] };

export const MAX_PRICE_HISTORY = 10;

type Scenario = Pick<NonNullable<SiteBundle["scenario"]>, "inputs" | "sale_price" | "appraisal">;
type PriceBundle = Pick<SiteBundle, "site" | "scenario" | "sales" | "orgDefaults">;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const inputsOf = (s: Scenario | null): Record<string, unknown> => (isObj(s?.inputs) ? s.inputs : {});

/** organisations.defaults.pathways.priceElasticity, when it's a sensible number; else 0.75. */
export function elasticityFrom(defaults: Json): number {
  const e = isObj(defaults) && isObj(defaults.pathways) ? num(defaults.pathways.priceElasticity) : null;
  return e !== null && e >= 0 && e <= 1.5 ? e : DEFAULT_ELASTICITY;
}

function entryOf(v: unknown): PriceEntry | null {
  if (!isObj(v) || (v.choice !== "typed" && v.choice !== "median")) return null;
  const gfa = num(v.gfa);
  return { choice: v.choice, price: num(v.price), gfa: gfa !== null && gfa > 0 ? gfa : null, reason: str(v.reason), by: str(v.by), at: str(v.at) };
}

/** scenarios.sale_price → the record, while it still describes the price in the inputs; else null. */
export function readSalePrice(scenario: Scenario | null): SalePrice | null {
  const e = entryOf(scenario?.sale_price);
  if (!e) return null;
  const set = priceOverrideOf(scenario);
  if (e.choice === "typed" ? set === null || set !== e.price : set !== null) return null;
  const history = isObj(scenario!.sale_price) && Array.isArray(scenario!.sale_price.history) ? scenario!.sale_price.history : [];
  return { ...e, history: history.flatMap((h) => entryOf(h) ?? []).slice(0, MAX_PRICE_HISTORY) };
}

/** The price in the inputs, or null when it's 0 or missing (the median). */
export function priceOverrideOf(scenario: Pick<Scenario, "inputs"> | null): number | null {
  const v = isObj(scenario?.inputs) ? num(scenario.inputs.priceOverride) : null;
  return v !== null && v > 0 ? v : null;
}

export const productGfa = (scenario: Pick<Scenario, "inputs"> | null): number | null => {
  const v = isObj(scenario?.inputs) ? num(scenario.inputs.gfaEach) : null;
  return v !== null && v > 0 ? v : null;
};

export const compsOf = (sales: SiteBundle["sales"]): Comp[] => sales.filter((s) => s.included).map((s) => ({ p: s.price ?? 0, adj: s.adjustment_pct ?? 0, g: s.gfa_m2 ?? 0 }));

/** The scaled median, once someone has chosen it and there are similar-size sales. It stays at the floor area it was chosen for. */
export function chosenMedian(b: PriceBundle): SimilarMedian | null {
  const r = readSalePrice(b.scenario);
  return r?.choice === "median" ? similarMedian(compsOf(b.sales), r.gfa, elasticityFrom(b.orgDefaults)) : null;
}

/** What the engine is sent as `priceOverride`, where that isn't simply the input; null = as it is. */
export const requestPrice = (b: PriceBundle): number | null => chosenMedian(b)?.price ?? null;

/** The price per dwelling the feasibility uses now. */
export function priceInUse(b: PriceBundle): number | null {
  return priceOverrideOf(b.scenario) ?? requestPrice(b) ?? (compStats(compsOf(b.sales)).med || null);
}

/** The floor area a typed price is for. `confirmed`: a person entered or accepted it; else it's the product's. */
export type PriceArea = { gfa: number; confirmed: boolean };

/**
 * Recorded with the price, else the floor area the product had when the price
 * was set: a price from before an adoption is for the product it replaced.
 * Null when the price isn't typed. Nothing is stored until a person accepts or
 * changes it, so no recorded floor area always means unconfirmed.
 */
export function priceArea(b: PriceBundle): PriceArea | null {
  const own = priceOverrideOf(b.scenario);
  if (own === null) return null;
  const r = readSalePrice(b.scenario);
  if (r?.gfa) return { gfa: r.gfa, confirmed: true };
  const d = adoptedOf(b)?.decision;
  // An adoption before D2 wrote its own price at the floor area it adopted, so an unrecorded price since is for that too.
  const since = !d || (r ? !!r.at && !!d.at && r.at > d.at : typeof d.wrote.inputs.priceOverride === "number");
  const before = since ? null : num(d.before.inputs.gfaEach);
  const gfa = before !== null && before > 0 ? before : productGfa(b.scenario);
  return gfa === null ? null : { gfa, confirmed: false };
}

/**
 * What the pathway comparison scales from (owner, 27 Dec 2026): a typed price
 * at its floor area, else the sales behind the price at theirs: those within
 * 25% of the product, else every sale with a floor area, else the median at
 * the product's floor area. Null only when there's no price (or no product size).
 */
export function priceBase(b: PriceBundle): PriceBase | null {
  const own = priceOverrideOf(b.scenario);
  if (own !== null) {
    const area = priceArea(b);
    return area && { from: "typed", price: own, gfa: area.gfa, sales: 0, confirmed: false, ...(area.confirmed ? {} : { unsized: true as const }) };
  }
  const gfa = productGfa(b.scenario);
  if (gfa === null) return null;
  const comps = compsOf(b.sales);
  const near = salesBase(comps.filter((c) => similarSize(c.g ?? 0, gfa)));
  if (near) return near;
  const any = salesBase(comps);
  if (any) return { ...any, confirmed: false, far: true };
  const { med, n } = compStats(comps);
  return med ? { from: "sales", price: med, gfa, sales: n, confirmed: false, unsized: true } : null;
}

/** Written by "Use" on an assumed price, never by a person's own words alone: the server sets it. */
export const isAssumed = (e: PriceEntry | null): boolean => e?.choice === "typed" && !!e.reason?.startsWith(ASSUMED_PREFIX);

export type Suggestion = { price: number; gfa: number; text: string; far: boolean; unsized: boolean };

/** The scaled price for a dwelling of `gfa`, offered and never applied by itself; null when there's nothing to scale from or it's the price already. */
export function suggestPrice(b: PriceBundle, gfa: number | null = productGfa(b.scenario)): Suggestion | null {
  const base = priceBase(b);
  // Sales of another size, or with none recorded, may rank the pathways but never offer a price (D2).
  if (!base || base.far || (base.from === "sales" && base.unsized) || !gfa || gfa <= 0) return null;
  const price = Math.round(scaledPrice(base, gfa, elasticityFrom(b.orgDefaults)));
  const now = priceInUse(b);
  if (now !== null && Math.abs(now - price) < 1) return null;
  // Already scaled: say where from the first time, not from the assumption.
  const r = readSalePrice(b.scenario);
  return { price, gfa, text: base.from === "typed" && isAssumed(r) ? r!.reason! : assumedText(base), far: !similarSize(base.gfa, gfa), unsized: base.unsized === true };
}

/* ---------------- Choosing a price ---------------- */

type Written = { inputs: Json; sale_price: Json };
const today = (b: PriceBundle): PriceEntry => {
  const r = readSalePrice(b.scenario);
  if (r) return { choice: r.choice, price: r.price, gfa: r.gfa, reason: r.reason, by: r.by, at: r.at };
  const set = priceOverrideOf(b.scenario);
  return { choice: set ? "typed" : "median", price: set ?? priceInUse(b), gfa: null, reason: null, by: null, at: null };
};

/** The scenario's columns with another price chosen; the one it replaces goes to the history. */
export function choosePrice(b: PriceBundle, e: PriceEntry): Written {
  const was = today(b);
  const history = [...(was.price !== null ? [was] : []), ...(readSalePrice(b.scenario)?.history ?? [])].slice(0, MAX_PRICE_HISTORY);
  const inputs = { ...inputsOf(b.scenario), priceOverride: e.choice === "typed" ? e.price : 0 } as Json;
  // The median chosen now, for the record: it follows the sales afterwards.
  const price = e.choice === "median" ? priceInUse({ ...b, scenario: { ...b.scenario!, inputs, sale_price: { ...e, price: null, history: [] } as unknown as Json } }) : e.price;
  return { inputs, sale_price: { ...e, price, history } as unknown as Json };
}

/**
 * Undoing an adoption takes the product back to `gfa`: an assumed price for
 * another floor area, or one the adoption itself set (`adoptedAt`), goes back
 * to the latest price before it. Null when the price in use stays.
 */
export function withoutAssumed(b: PriceBundle, gfa: number | null, adoptedAt: string | null = null): Written | null {
  const r = readSalePrice(b.scenario);
  const fits = (h: PriceEntry) => !isAssumed(h) || (!(adoptedAt !== null && h.at === adoptedAt) && h.gfa !== null && gfa !== null && Math.abs(h.gfa - gfa) < 0.5);
  if (!r || fits(r)) return null;
  const i = r.history.findIndex(fits);
  if (i < 0) return null;
  const back = r.history[i];
  const inputs = { ...inputsOf(b.scenario), priceOverride: back.choice === "typed" ? (back.price ?? 0) : 0 } as Json;
  // An unrecorded price goes back to being unrecorded.
  return { inputs, sale_price: back.at ? ({ ...back, history: r.history.slice(i + 1) } as unknown as Json) : null };
}

/* ---------------- The breakdown ---------------- */

export type PriceBreakdown = {
  price: number | null;
  /** In a few words: where the price in use comes from. */
  basis: string;
  sales: { id: string; address: string; price: number; adjustment: number; adjusted: number; gfa: number | null; similar: boolean }[];
  median: number | null;
  scaling: string;
  /** Who chose it; null when it was never recorded. */
  record: SalePrice | null;
  /** The floor area the price is for, where it's known, and whether a person has accepted it. */
  gfa: number | null;
  gfaConfirmed: boolean;
};

const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-AU")}`;

/** How the price in use is worked out (D2), always shown. `adopted`: the price an adoption before D2 wrote. */
export function priceBreakdown(b: PriceBundle, adopted: number | null = null): PriceBreakdown {
  const record = readSalePrice(b.scenario);
  const set = priceOverrideOf(b.scenario);
  const area = priceArea(b);
  const target = record?.gfa ?? productGfa(b.scenario);
  const sales = b.sales
    .filter((s) => s.included && (s.price ?? 0) > 0)
    .map((s) => ({ id: s.id, address: s.address, price: s.price!, adjustment: s.adjustment_pct ?? 0, adjusted: s.price! * (1 + (s.adjustment_pct ?? 0) / 100), gfa: s.gfa_m2 || null, similar: !!s.gfa_m2 && target !== null && similarSize(s.gfa_m2, target) }));
  const median = compStats(compsOf(b.sales)).med || null;
  const scaled = chosenMedian(b);
  const near = sales.filter((s) => s.similar).length;
  const price = priceInUse(b);
  const e = elasticityFrom(b.orgDefaults);
  const [basis, scaling] =
    set !== null
      ? isAssumed(record)
        ? [record!.reason!, `Scaled to ${Math.round(record!.gfa ?? 0)} m² by floor area to the power of ${e}: assumed, not confirmed`]
        : !record && adopted !== null && adopted === set
          ? ["Scaled when the pathway was adopted", "Scaled to the adopted floor area then: assumed, not confirmed"]
          : ["Entered by hand", "None: your own price is never scaled"]
      : scaled
        ? ["Median-adjusted price", `The median of the ${scaled.count} similar-size sales, ${dollars(scaled.median)} at ${Math.round(scaled.medianGfa)} m², scaled to ${Math.round(target!)} m² by floor area to the power of ${e}`]
        : price === null
          ? ["No price yet", "None"]
          : ["Plain median of the sales", record ? `None: ${near} of the 3 sales it needs have a floor area within 25% of ${target === null ? "the product" : `${Math.round(target)} m²`}, so this is the plain median` : "None: this is the plain median"];
  return { price, basis, sales, median, scaling, record, gfa: set !== null ? (area?.gfa ?? null) : scaled ? target : null, gfaConfirmed: set === null || area?.confirmed === true };
}

/* ---------------- Appraisal ---------------- */

export type Appraisal = {
  kind: "agent" | "valuer";
  value: number;
  low: number | null;
  high: number | null;
  /** The floor area it was given for; null when it doesn't say. */
  gfa: number | null;
  /** The product's floor area when it was applied. */
  productGfa: number | null;
  issued: string;
  runId: string | null;
  by: string | null;
  at: string | null;
};

export const APPRAISAL_LABELS: Record<Appraisal["kind"], string> = { agent: "Agent's appraisal", valuer: "Valuation" };
export const APPRAISAL_MONTHS = 3;

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export function readAppraisal(json: Json | undefined): Appraisal | null {
  if (!isObj(json) || (json.kind !== "agent" && json.kind !== "valuer") || !isDay(json.issued)) return null;
  const value = num(json.value);
  if (value === null || value <= 0) return null;
  return { kind: json.kind, value, low: num(json.low), high: num(json.high), gfa: num(json.gfa), productGfa: num(json.productGfa), issued: json.issued, runId: str(json.runId), by: str(json.by), at: str(json.at) };
}

/** Three calendar months after it was issued (the month's last day where it's shorter). */
export function appraisalStaleFrom(issued: string): string {
  const [y, m, d] = issued.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + APPRAISAL_MONTHS + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + APPRAISAL_MONTHS, Math.min(d, last))).toISOString().slice(0, 10);
}
/** Over three months old: flagged, holding nothing (owner, 27 Dec 2026). */
export const appraisalStale = (a: Appraisal, day: string): boolean => day > appraisalStaleFrom(a.issued);

/** Why the applied appraisal doesn't support the price in use, or null when it does. Its age never matters here. */
export function appraisalProblem(b: PriceBundle, a: Appraisal): string | null {
  const gfa = productGfa(b.scenario);
  const its = a.gfa ?? a.productGfa;
  if (gfa !== null && (its === null || !similarSize(its, gfa))) return its === null ? "it doesn't say what floor area it's for" : `it's for ${Math.round(its)} m², and the product is ${Math.round(gfa)} m²`;
  const price = priceInUse(b);
  const top = Math.max(a.value, a.high ?? 0);
  return price !== null && price > top + 1 ? "the price is above it" : null;
}

export function appraisalSupports(b: PriceBundle): boolean {
  const a = readAppraisal(b.scenario?.appraisal);
  return !!a && appraisalProblem(b, a) === null;
}
