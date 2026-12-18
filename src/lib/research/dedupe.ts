/**
 * Recognising the same sale twice (owner decision after the 5c-2 preview,
 * 9 Dec 2026). Pure, tested.
 *
 * - Property: the official address from the NSW address register (the 5a
 *   geocoder) when it was found, else the normalised text address, with any
 *   description after a dash dropped ("44A Bayview Ave, Earlwood – luxury
 *   duplex" is 44A Bayview Avenue).
 * - Same sale: same property AND (same price, or sale dates within 60 days:
 *   contract vs settlement).
 * - Different dwellings are never the same property: 12A vs 12B, Unit 1 vs
 *   Unit 2.
 * - Unsure: the same property with a different price and dates far apart, or
 *   a plain number next to the same number with a letter (44 vs 44A) at a
 *   similar price or date: kept apart and flagged "possible duplicate".
 * - Merging keeps the most complete record (an opened page first, then the
 *   most fields filled), fills its gaps from the others, and keeps every
 *   source link.
 */
import { addressKey } from "./comps.ts";

export const SAME_SALE_DAYS = 60;
/** "Similar price" for the unsure 44 / 44A case. */
export const SIMILAR_PRICE = 0.05;

/** Drops a description after a dash or in brackets: "44A Bayview Ave, Earlwood – luxury duplex" → "44A Bayview Ave, Earlwood". */
export function cleanAddress(address: string): string {
  return address
    .split(/\s+[–—-]\s+/)[0]
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The property a sale is of: the official address where found, else the cleaned text. */
export function propertyKey(address: string, official: string | null | undefined): string {
  return addressKey(official?.trim() ? official : cleanAddress(address));
}

/** "2/44A BAYVIEW AVENUE EARLWOOD" → unit "2", number "44", suffix "A", street "BAYVIEW AVENUE EARLWOOD". */
export function splitKey(key: string): { unit: string; number: string; suffix: string; street: string } | null {
  const m = /^(?:(\d+[A-Z]?)\/)?(\d+)([A-Z]?)(?:-\d+[A-Z]?)?\s+(.+)$/.exec(key);
  return m ? { unit: m[1] ?? "", number: m[2], suffix: m[3], street: m[4] } : null;
}

export type DatedSale = { date: string | null; precision?: "day" | "month" | null; price: number | null };

const dayNo = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) || 1) / 86_400_000;

/** Days between two sale dates; a month-only date counts as any day of its month. Null if either is missing. */
export function daysApart(a: DatedSale, b: DatedSale): number | null {
  if (!a.date || !b.date) return null;
  const range = (s: DatedSale): [number, number] => {
    const start = dayNo(s.date!.slice(0, 7) + (s.precision === "month" ? "-01" : s.date!.slice(7, 10) || "-01"));
    if (s.precision !== "month") return [start, start];
    const y = +s.date!.slice(0, 4);
    const mo = +s.date!.slice(5, 7);
    return [start, Date.UTC(y, mo, 0) / 86_400_000];
  };
  const [a0, a1] = range(a);
  const [b0, b1] = range(b);
  return Math.max(0, a0 - b1, b0 - a1);
}

export type Relation = "same" | "possible" | null;

/**
 * How two sales relate, given their property keys: the same sale, possibly
 * the same (keep both, flag), or unrelated.
 */
export function relation(a: DatedSale & { key: string }, b: DatedSale & { key: string }): Relation {
  const days = daysApart(a, b);
  const samePrice = a.price !== null && a.price === b.price;
  const close = days !== null && days <= SAME_SALE_DAYS;
  if (a.key === b.key) return samePrice || close ? "same" : "possible";
  // 44 vs 44A (never 12A vs 12B, never different units).
  const x = splitKey(a.key);
  const y = splitKey(b.key);
  if (!x || !y || x.street !== y.street || x.unit !== y.unit || x.number !== y.number) return null;
  if (x.suffix === y.suffix || (x.suffix && y.suffix)) return null;
  const similar = a.price !== null && b.price !== null && Math.abs(a.price - b.price) <= SIMILAR_PRICE * Math.max(a.price, b.price);
  return similar || close ? "possible" : null;
}

/** Groups items that are the same sale (transitively). */
export function groupSame<T>(items: T[], view: (t: T) => DatedSale & { key: string }): T[][] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) if (relation(view(items[i]), view(items[j])) === "same") parent[find(j)] = find(i);
  const groups = new Map<number, T[]>();
  items.forEach((t, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), t]));
  return [...groups.values()];
}

/** Fields that count towards "most complete". */
export const DETAIL_FIELDS = ["land", "gfa", "beds", "baths", "cars", "newBuild", "product", "title", "buildYear", "description", "adjReason"] as const;

const filled = (v: unknown) => v !== null && v !== undefined && v !== "";

/** Most complete first: an opened page, then more fields filled, then a day-precise date. */
export function completeness(s: Record<string, unknown> & { seenIn?: string | null; precision?: string | null }, fields: readonly string[] = DETAIL_FIELDS): number {
  return (s.seenIn === "opened" ? 1000 : 0) + fields.filter((f) => filled(s[f])).length * 10 + (s.precision === "day" ? 1 : 0);
}

/** Merges a group: the most complete record, its empty fields filled from the others, and every link. */
export function mergeRecords<T extends Record<string, unknown> & { seenIn?: string | null; precision?: string | null }>(group: T[], urlsOf: (t: T) => string[], fields: readonly string[] = DETAIL_FIELDS): { merged: T; kept: T; urls: string[] } {
  const ranked = [...group].sort((a, b) => completeness(b, fields) - completeness(a, fields));
  const merged = { ...ranked[0] } as Record<string, unknown>;
  for (const other of ranked.slice(1)) for (const f of fields) if (!filled(merged[f]) && filled(other[f])) merged[f] = other[f];
  const urls = [...new Set(ranked.flatMap(urlsOf).filter(Boolean))];
  return { merged: merged as T, kept: ranked[0], urls };
}

type FlagRow = {
  id: string;
  address: string;
  address_key?: string | null;
  sold_date: string | null;
  sold_date_precision?: string | null;
  price: number | null;
  /** Sales a person decided are not this one ("Not a duplicate – keep both"): never flagged with them again. */
  distinct_from?: readonly string[] | null;
};

/**
 * Pairs of sales on a site that may be the same sale (unsure: not merged; a
 * person decides), each as [earlier row, later row] in the order given. A pair
 * either side has marked "not a duplicate" is left out.
 */
export function duplicatePairs(rows: readonly FlagRow[]): [string, string][] {
  const v = rows.map((r) => ({ key: r.address_key || propertyKey(r.address, null), date: r.sold_date, precision: (r.sold_date_precision as "day" | "month" | null) ?? "day", price: r.price }));
  const out: [string, string][] = [];
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      if (!relation(v[i], v[j])) continue; // "same" on file too: also flagged, a person decides
      if (rows[i].distinct_from?.includes(rows[j].id) || rows[j].distinct_from?.includes(rows[i].id)) continue;
      out.push([rows[i].id, rows[j].id]);
    }
  return out;
}

/** Sales on a site that may be the same as another (unsure: not merged). Map of sale id → the other addresses. */
export function possibleDuplicates(rows: readonly FlagRow[]): Map<string, string[]> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string[]>();
  for (const [a, b] of duplicatePairs(rows)) {
    out.set(a, [...(out.get(a) ?? []), cleanAddress(byId.get(b)!.address)]);
    out.set(b, [...(out.get(b) ?? []), cleanAddress(byId.get(a)!.address)]);
  }
  return out;
}
