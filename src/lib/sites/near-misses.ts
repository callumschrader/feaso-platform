/**
 * Near misses (research improvements part 2): sales a research run found
 * just outside what a comparable needs, listed in the Research panel and on
 * the Sales step with "Add as sale…". Nothing here writes: a person
 * completes the sale form and saves it.
 *
 * Also the product the research is told about (bedrooms, bathrooms, floor
 * area per dwelling) and the bedroom difference shown on a sale's row.
 * Pure, tested.
 */
import { lotDpOf, NEAR_MISS_REASONS, type NearMissReason, type ProductSpec } from "../research/validate.ts";
import { productFromJson, type AppDevType } from "./dev-types.ts";
import { BY_HAND } from "./edit.ts";
import { safeUrl } from "./format.ts";
import { propertyKey } from "../research/dedupe.ts";
import type { Json, ScenarioRow } from "./types.ts";

export type NearMissView = {
  address: string;
  reason: NearMissReason;
  note: string;
  soldDate: string | null;
  precision: "day" | "month" | null;
  price: number | null;
  beds: number | null;
  gfa: number | null;
  land: number | null;
  product: string | null;
  description: string;
  url: string | null;
  seenIn: "opened" | "search_only";
  lotDp: string | null;
};

export const NEAR_MISS_TEXT: Record<NearMissReason, string> = {
  "price not published": "Price not published",
  "outside distance": "Just outside 1.5 km",
  "outside date range": "Older than 24 months",
  "unclear type": "Type unclear",
  "bedrooms differ": "Bedrooms differ",
  "floor area differs": "Floor area differs",
  "address not on register": "Address not on the register yet",
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A run's near misses (step_claude.output.nearMisses), re-checked; [] for older runs. */
export function readNearMisses(stepClaude: Json | null | undefined): NearMissView[] {
  const c = isObj(stepClaude) ? stepClaude : {};
  const out = isObj(c.output) ? c.output : {};
  const list = Array.isArray(out.nearMisses) ? out.nearMisses : [];
  return list
    .flatMap((m): NearMissView[] => {
      if (!isObj(m) || !text(m.address, 200) || !(NEAR_MISS_REASONS as readonly string[]).includes(String(m.reason))) return [];
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(m.soldDate)) ? String(m.soldDate) : null;
      return [
        {
          address: text(m.address, 200),
          reason: m.reason as NearMissReason,
          note: text(m.note, 200),
          soldDate: date,
          precision: date ? (m.precision === "month" ? "month" : "day") : null,
          price: num(m.price),
          beds: num(m.beds),
          gfa: num(m.gfa),
          land: num(m.land),
          product: text(m.product, 40) || null,
          description: text(m.description, 280),
          url: safeUrl(m.url),
          seenIn: m.seenIn === "opened" ? "opened" : "search_only",
          lotDp: lotDpOf(m.lotDp),
        },
      ];
    })
    .slice(0, 15);
}

/** The product per dwelling, as the research is told it: bedrooms and bathrooms from the selectors, floor area from the inputs. */
export function productSpec(scenario: Pick<ScenarioRow, "product" | "inputs"> | null | undefined, devType: AppDevType): ProductSpec | null {
  if (!scenario) return null;
  const typed = productFromJson(scenario.product as Json, devType).typed;
  const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const inputs = isObj(scenario.inputs) ? scenario.inputs : {};
  const gfa = num(inputs.gfaEach);
  const spec = { beds: int(typed.beds), baths: int(typed.baths), gfaEach: gfa !== null && gfa > 0 ? gfa : null };
  return spec.beds === null && spec.baths === null && spec.gfaEach === null ? null : spec;
}

/** "5 bedrooms, 1 more than your product", or null when either is unknown or they're the same. */
export function bedDifference(saleBeds: number | null | undefined, productBeds: number | null | undefined): string | null {
  if (saleBeds == null || productBeds == null || saleBeds === productBeds) return null;
  const d = saleBeds - productBeds;
  return `${saleBeds} bedrooms, ${Math.abs(d)} ${d > 0 ? "more" : "fewer"} than your product`;
}

/* ------------------------------------------------------------------ */
/* "Add as sale…"                                                       */
/* ------------------------------------------------------------------ */

/** What the person completes for a near miss before it's added. */
export type NearMissAdd = {
  runId: string;
  /** Position in the run's near misses; with `address`, so a changed list is refused. */
  index: number;
  address: string;
  price: number;
  soldDate: string;
  precision: "day" | "month";
  beds: number | null;
  baths: number | null;
  cars: number | null;
  land: number | null;
  gfa: number | null;
  adjustmentPct: number;
  adjReason: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PRICE_RANGE = [100_000, 50_000_000] as const;

/** Checks an "Add as sale…" request: a price (A$100k–50M) and a sale date are required. */
export function parseNearMissAdd(raw: unknown, today: string): { ok: true; value: NearMissAdd } | { ok: false; errors: string[] } {
  const r = isObj(raw) ? raw : {};
  const errors: string[] = [];
  const runId = typeof r.runId === "string" && UUID.test(r.runId) ? r.runId : null;
  const index = typeof r.index === "number" && Number.isInteger(r.index) && r.index >= 0 && r.index < 15 ? r.index : null;
  const address = text(r.address, 200);
  if (!runId || index === null || !address) errors.push("This near miss can't be found. Reload the page.");
  const price = typeof r.price === "number" && Number.isFinite(r.price) ? Math.round(r.price) : null;
  if (price === null) errors.push("Price: enter the sale price");
  else if (price < PRICE_RANGE[0] || price > PRICE_RANGE[1]) errors.push("Price: must be between $100,000 and $50,000,000");
  const soldDate = typeof r.soldDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.soldDate) && !Number.isNaN(Date.parse(`${r.soldDate}T00:00:00Z`)) ? r.soldDate : null;
  if (!soldDate) errors.push("Sold date: enter the date it sold");
  else if (soldDate > today) errors.push("Sold date: can't be in the future");
  const opt = (k: string, label: string, min: number, max: number, int = false): number | null => {
    const v = r[k];
    if (v === null || v === undefined || v === "") return null;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) {
      errors.push(`${label}: must be ${int ? "a whole number " : ""}between ${min} and ${max}`);
      return null;
    }
    return v;
  };
  const value = {
    beds: opt("beds", "Beds", 0, 20, true),
    baths: opt("baths", "Baths", 0, 20, true),
    cars: opt("cars", "Cars", 0, 20, true),
    land: opt("land", "Land", 1, 1e6),
    gfa: opt("gfa", "GFA", 1, 1e5),
    adjustmentPct: opt("adjustmentPct", "Adjust %", -100, 100) ?? 0,
  };
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { runId: runId!, index: index!, address, price: price!, soldDate: soldDate!, precision: r.precision === "month" ? "month" : "day", ...value, adjReason: text(r.adjReason, 200) || null },
  };
}

/**
 * The sales_evidence row for a near miss a person completed: a research sale
 * (source 'claude', licensed, unconfirmed, not used in the price) whose price
 * is recorded as entered by hand; the link stays the research source.
 */
export function nearMissRow(
  nm: NearMissView,
  add: NearMissAdd,
  place: { addressKey: string; distanceM: number | null; distanceBasis: string | null },
  ids: { orgId: string; siteId: string; userId: string; at: string },
) {
  return {
    org_id: ids.orgId,
    site_id: ids.siteId,
    run_id: add.runId,
    address: nm.address,
    address_key: place.addressKey,
    sold_date: add.soldDate,
    sold_date_precision: add.precision,
    price: add.price,
    land_m2: add.land,
    gfa_m2: add.gfa,
    beds: add.beds,
    baths: add.baths,
    cars: add.cars,
    adjustment_pct: add.adjustmentPct,
    adj_reason: add.adjReason,
    description: nm.description || null,
    distance_m: place.distanceM,
    distance_basis: place.distanceM === null ? null : place.distanceBasis,
    seen_in: nm.seenIn,
    source: "claude",
    source_url: nm.url,
    licensed: true,
    accepted: false,
    included: false,
    field_sources: { price: { source: BY_HAND, at: ids.at, by: ids.userId } },
  };
}

/** Near misses not yet on the site (same property as a sale on file: hidden), with their position in the run's list. */
export function openNearMisses(list: readonly NearMissView[], sales: readonly { address: string; address_key?: string | null }[]): { index: number; nm: NearMissView }[] {
  const keys = new Set(sales.flatMap((s) => [s.address_key, propertyKey(s.address, null)].filter((k): k is string => !!k)));
  return list.flatMap((nm, index) => (keys.has(propertyKey(nm.address, null)) ? [] : [{ index, nm }]));
}

/** "650 m from the site", noting when it's measured from the parent lot or the lot. */
export function distanceText(m: number | null | undefined, basis: string | null | undefined): string | null {
  if (m == null) return null;
  const d = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
  return `${d} from the site${basis === "parent_lot" ? " (from the parent lot)" : basis === "lot" ? " (from the lot)" : ""}`;
}

/** True when the sale's price was typed in by a person (field_sources.price). */
export function priceEnteredByHand(fieldSources: Json | null | undefined): boolean {
  const p = isObj(fieldSources) ? fieldSources.price : null;
  return isObj(p) && p.source === BY_HAND;
}
