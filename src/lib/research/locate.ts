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
 * - Every result says why, so a run can report how many sales it placed and
 *   why the others weren't.
 */
import type { FetchFn, Point } from "../planning/arcgis.ts";
import { searchText, STREET_TYPES } from "../planning/address.ts";
import { searchAddresses, type AddressMatch } from "../planning/lookup.ts";
import { cleanAddress } from "./dedupe.ts";

export type PlaceWhy = "exact" | "near" | "no match" | "several matches" | "timeout" | "error";

export type Placement = { point: Point; official: string } | null;

export type Located = { placed: Placement; why: PlaceWhy };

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
  if (exact) return { placed: { point: exact.point, official: exact.address }, why: "exact" };
  const want = nearForm(text);
  const near = matches.filter((m) => nearForm(m.address) === want);
  if (near.length === 1) return { placed: { point: near[0].point, official: near[0].address }, why: "near" };
  if (near.length > 1) return { placed: null, why: "several matches" };
  return { placed: null, why: "no match" };
}

/** Looks the sale's address up on the register (one retry after a failure). */
export async function locateSale(fetchFn: FetchFn, address: string, opts: { timeoutMs?: number; backoffMs?: number } = {}): Promise<Located> {
  const clean = cleanAddress(address);
  const text = searchText(clean);
  if (!text) return { placed: null, why: "no match" };
  try {
    const matches = await searchAddresses(fetchFn, clean, 5, { attempts: 2, timeoutMs: opts.timeoutMs ?? 8000, backoffMs: opts.backoffMs ?? 500 });
    return pickMatch(text, matches);
  } catch (e) {
    return { placed: null, why: e instanceof Error && /timed out/.test(e.message) ? "timeout" : "error" };
  }
}

/** "3 of 4 placed" and why the others weren't, for the run's record. */
export function placementSummary(results: readonly { address: string; located: Located }[]): { placed: number; of: number; misses: { address: string; why: PlaceWhy }[] } {
  const misses = results.filter((r) => !r.located.placed).map((r) => ({ address: r.address, why: r.located.why }));
  return { placed: results.length - misses.length, of: results.length, misses };
}
