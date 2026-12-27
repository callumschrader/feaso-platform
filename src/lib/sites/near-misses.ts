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
import { propertyKey, relation } from "../research/dedupe.ts";
import { LINK_MISMATCH, linkMatches } from "../research/link-match.ts";
import { urlKey } from "../research/transcript.ts";
import { hash53 } from "./results.ts";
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
  /** The link given wasn't about this address, so it isn't shown. */
  linkDropped: boolean;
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

/**
 * Reads a stored sale's link. Newer runs checked every link against its
 * address when they ran (output.linksChecked); for older ones it's checked
 * here with the titles they stored, so a mismatched link is never shown.
 */
export function storedLinks(stepClaude: unknown): (address: string, url: unknown, dropped?: unknown) => { url: string | null; linkDropped: boolean } {
  const c = isObj(stepClaude) ? stepClaude : {};
  const checked = isObj(c.output) && c.output.linksChecked === true;
  const titles = new Map<string, string[]>();
  if (!checked)
    for (const s of Array.isArray(c.seen) ? c.seen : []) {
      const k = isObj(s) && typeof s.url === "string" && typeof s.title === "string" ? urlKey(s.url) : null;
      if (k) titles.set(k, [...(titles.get(k) ?? []), (s as { title: string }).title]);
    }
  return (address, raw, dropped) => {
    const url = safeUrl(raw);
    if (!url) return { url: null, linkDropped: dropped === true };
    if (checked || linkMatches(url, address, { titles: titles.get(urlKey(url) ?? "") ?? [], text: "" })) return { url, linkDropped: false };
    return { url: null, linkDropped: true };
  };
}

/** A run's near misses (step_claude.output.nearMisses), re-checked; [] for older runs. */
export function readNearMisses(stepClaude: Json | null | undefined): NearMissView[] {
  const c = isObj(stepClaude) ? stepClaude : {};
  const out = isObj(c.output) ? c.output : {};
  const list = Array.isArray(out.nearMisses) ? out.nearMisses : [];
  const link = storedLinks(stepClaude);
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
          ...link(text(m.address, 200), m.url, m.linkDropped),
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
    field_sources: { price: { source: BY_HAND, at: ids.at, by: ids.userId }, ...(nm.linkDropped ? { source_url: { source: LINK_MISMATCH } } : {}) },
  };
}

type OnFile = { id?: string; address: string; address_key?: string | null; run_id?: string | null };
const keysOf = (s: Pick<OnFile, "address" | "address_key">) => [s.address_key, propertyKey(s.address, null)].filter((k): k is string => !!k);

/**
 * The sale on file of a near miss's property, whatever its price or date: the
 * one rule for the Sales step (hidden), the Research page ("Added as sale")
 * and the server (refused), so they always agree. `official` is the register's
 * address for the near miss, where it was looked up.
 */
export function nearMissOnFile<T extends OnFile>(address: string, sales: readonly T[], official?: string | null): T | null {
  const mine = new Set([propertyKey(address, null), propertyKey(address, official)]);
  return sales.find((s) => keysOf(s).some((k) => mine.has(k))) ?? null;
}

/** Near misses not yet on the site, with their position in the run's list. */
export function openNearMisses(list: readonly NearMissView[], sales: readonly OnFile[]): { index: number; nm: NearMissView }[] {
  return list.flatMap((nm, index) => (nearMissOnFile(nm.address, sales) ? [] : [{ index, nm }]));
}

/** How an ignored near miss is stored: Viewers can read the site, so never its address. */
export const nearMissKey = (siteId: string, address: string): string => hash53(`${siteId}|${propertyKey(address, null)}`);

/** Near misses not on the site, split by whether someone chose to ignore them (D1). */
export function splitNearMisses(site: { id: string; ignored_near_misses?: readonly string[] }, list: readonly NearMissView[], sales: readonly OnFile[]) {
  const hidden = new Set(site.ignored_near_misses ?? []);
  const open = openNearMisses(list, sales);
  return { shown: open.filter((x) => !hidden.has(nearMissKey(site.id, x.nm.address))), ignored: open.filter((x) => hidden.has(nearMissKey(site.id, x.nm.address))) };
}

/** For the Research page: a near miss's sale on file, and whether it came from this run's "Add as sale…". */
export function nearMissSale(nm: Pick<NearMissView, "address">, runId: string, sales: readonly (OnFile & { id: string })[]): { saleId: string; added: boolean } | null {
  const s = nearMissOnFile(nm.address, sales);
  return s ? { saleId: s.id, added: s.run_id === runId } : null;
}

/** True when a context sale is already on file (the dedupe rule: same property, and the same price or dates within 60 days), whatever was decided about its neighbours ("keep both"). */
export function contextOnFile(
  c: { address: string; date: string; precision: "day" | "month"; price: number },
  sales: readonly { address: string; address_key?: string | null; sold_date: string | null; sold_date_precision?: string | null; price: number | null }[],
): boolean {
  const key = propertyKey(c.address, null);
  return sales.some((s) =>
    keysOf(s).some((k) => relation({ key, date: c.date || null, precision: c.precision, price: c.price }, { key: k, date: s.sold_date, precision: s.sold_date_precision === "month" ? "month" : "day", price: s.price }) === "same"),
  );
}

/** True when a sale on file was stored without its link because it wasn't about the address. */
export function linkWasDropped(fieldSources: Json | null | undefined): boolean {
  const u = isObj(fieldSources) ? fieldSources.source_url : null;
  return isObj(u) && u.source === LINK_MISMATCH;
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
