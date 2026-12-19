/**
 * Placing a research sale on the NSW address register (research improvements,
 * part 1): its point (for the distance from the site) and its official
 * address (for de-duplication). Pure apart from the FetchFn passed in, so
 * tests replay the register's answers.
 *
 * - An exact match wins. Otherwise one candidate that is the same address once
 *   punctuation and street types are ignored ("Earlwood Ave" / "EARLWOOD
 *   AVENUE", "Rd" / "ROAD") is accepted as a near match. Several near matches,
 *   or candidates that are only similar, place nothing.
 * - A failed or slow query is retried once.
 * - A lettered address that isn't on the register yet (a new 37B, part 3)
 *   is measured from its parent lot (37); failing that, a Lot/DP the research
 *   found is measured from the lot's centre. Neither gives an official
 *   address, so the de-duplication key keeps the letter: 37A and 37B never
 *   become the same property.
 * - Every result says why, so a run can report how many sales it placed and
 *   why the others weren't.
 */
import { queryFeatures, whereQueryUrl, type FetchFn, type Point } from "../planning/arcgis.ts";
import { LOT_LAYER } from "../planning/layers.ts";
import type { DistanceBasis } from "./comps.ts";
import { searchText, STREET_TYPES } from "../planning/address.ts";
import { searchAddresses, type AddressMatch } from "../planning/lookup.ts";
import { cleanAddress } from "./dedupe.ts";

export type PlaceWhy = "exact" | "near" | "parent lot" | "lot" | "no match" | "several matches" | "timeout" | "error";

/** Where a sale is; `official` only when its own address was matched (never the parent's). */
export type Placement = { point: Point; official: string | null } | null;

export type Located = { placed: Placement; why: PlaceWhy; basis: DistanceBasis | null };

/**
 * An address for a near comparison: upper case, punctuation dropped, "37 B"
 * joined to "37B", and every street-type abbreviation spelt out (searchText
 * expands only the first one after a name).
 */
export function nearForm(address: string): string {
  return address
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\b(\d+)\s+([A-Z])\b(?=\s)/g, "$1$2")
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => STREET_TYPES[t] ?? t)
    .join(" ");
}

/** The candidate to accept for a searched address, and why. */
export function pickMatch(text: string, matches: readonly AddressMatch[]): Located {
  const exact = matches.find((m) => m.address === text);
  if (exact) return { placed: { point: exact.point, official: exact.address }, why: "exact", basis: "address" };
  const want = nearForm(text);
  const near = matches.filter((m) => nearForm(m.address) === want);
  if (near.length === 1) return { placed: { point: near[0].point, official: near[0].address }, why: "near", basis: "address" };
  if (near.length > 1) return { placed: null, why: "several matches", basis: null };
  return { placed: null, why: "no match", basis: null };
}

/** "37B Earlwood Ave, Earlwood" → "37 Earlwood Ave, Earlwood"; null when the number has no letter (or it's a unit). */
export function parentAddress(address: string): string | null {
  const clean = cleanAddress(address);
  const m = /^(\d+)\s?([A-Za-z])(?=[\s,])(.*)$/.exec(clean);
  return m ? `${m[1]}${m[3]}` : null;
}

/** "Lot 15 DP 13843" → "15//DP13843" (the cadastre's lotidstring); "Lot 1 Sec 2 DP 1234" → "1/2/DP1234"; null otherwise. */
export function lotIdString(lotDp: string | null | undefined): string | null {
  const m = /^\s*lot\s*([0-9A-Z]+)\s*(?:,?\s*sec(?:tion)?\s*([0-9A-Z]+))?\s*,?\s*(DP|SP)\s*(\d+)\s*$/i.exec(lotDp ?? "");
  return m ? `${m[1].toUpperCase()}/${(m[2] ?? "").toUpperCase()}/${m[3].toUpperCase()}${m[4]}` : null;
}

/** The middle of a lot's outline (the average of its outer ring's corners; WGS84). */
export function ringCentre(rings: number[][][] | undefined): Point | null {
  const ring = rings?.[0];
  if (!ring?.length) return null;
  const pts = ring.length > 1 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring;
  const lng = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lat = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return Number.isFinite(lng) && Number.isFinite(lat) ? { lng, lat } : null;
}

type LocateOpts = { timeoutMs?: number; backoffMs?: number; lotDp?: string | null };

const whyOf = (e: unknown): PlaceWhy => (e instanceof Error && /timed out/.test(e.message) ? "timeout" : "error");

/**
 * Places a sale: its own address on the register (one retry after a
 * failure); else, for a lettered address, its parent lot; else its Lot/DP.
 * A failed query stops there (and says so) rather than guessing.
 */
export async function locateSale(fetchFn: FetchFn, address: string, opts: LocateOpts = {}): Promise<Located> {
  const q = { attempts: 2, timeoutMs: opts.timeoutMs ?? 8000, backoffMs: opts.backoffMs ?? 500 };
  const clean = cleanAddress(address);
  const text = searchText(clean);
  let own: Located = { placed: null, why: "no match", basis: null };
  if (text) {
    try {
      own = pickMatch(text, await searchAddresses(fetchFn, clean, 5, q));
    } catch (e) {
      return { placed: null, why: whyOf(e), basis: null };
    }
    if (own.placed) return own;
  }
  const parent = parentAddress(address);
  const parentText = parent ? searchText(parent) : "";
  if (parent && parentText) {
    try {
      const p = pickMatch(parentText, await searchAddresses(fetchFn, parent, 5, q));
      if (p.placed) return { placed: { point: p.placed.point, official: null }, why: "parent lot", basis: "parent_lot" };
    } catch (e) {
      return { placed: null, why: whyOf(e), basis: null };
    }
  }
  const lotId = lotIdString(opts.lotDp);
  if (lotId) {
    try {
      const url = whereQueryUrl(LOT_LAYER, `lotidstring = '${lotId.replace(/'/g, "")}'`, "lotidstring", { returnGeometry: true, limit: 2 });
      const lots = await queryFeatures(fetchFn, url, q);
      const centre = lots.length === 1 ? ringCentre(lots[0].geometry?.rings) : null;
      if (centre) return { placed: { point: centre, official: null }, why: "lot", basis: "lot" };
    } catch (e) {
      return { placed: null, why: whyOf(e), basis: null };
    }
  }
  return own;
}

/** "3 of 4 placed", why the others weren't, and which were measured from a parent lot or lot, for the run's record. */
export function placementSummary(results: readonly { address: string; located: Located }[]): {
  placed: number;
  of: number;
  misses: { address: string; why: PlaceWhy }[];
  approx: { address: string; why: PlaceWhy }[];
} {
  const misses = results.filter((r) => !r.located.placed).map((r) => ({ address: r.address, why: r.located.why }));
  const approx = results.filter((r) => r.located.placed && (r.located.why === "parent lot" || r.located.why === "lot")).map((r) => ({ address: r.address, why: r.located.why }));
  return { placed: results.length - misses.length, of: results.length, misses, approx };
}
