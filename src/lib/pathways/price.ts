/**
 * What a dwelling of another size would sell for. Pure, tested.
 *
 * Two uses, kept apart (Package D2; owner, 27 Dec 2026):
 * - the median-adjusted price the feasibility may use: scaled only from 3 or
 *   more sales whose floor areas are within 25% of the dwelling
 *   (`similarMedian`), else the plain median;
 * - the comparison between pathway options, which have different floor areas:
 *   a price scaled by floor area to the power e (0.75), "assumed, for
 *   comparison only". It scales from the floor area a price really refers to
 *   (`PriceBase`); where none is recorded, the product's floor area stands in
 *   for it, unconfirmed (D3 preview feedback), so a price always ranks.
 */
import { compStats } from "../engine/core/comps.ts";
import type { Comp } from "../engine/core/types.ts";

/** Used unless the organisation's defaults hold `pathways.priceElasticity`. */
export const DEFAULT_ELASTICITY = 0.75;
export const MIN_COMPS = 3;
/** How far a sale's floor area may be from the dwelling's to count as similar. */
export const SIMILAR_BAND = 0.25;

/** A price and the floor area it's really for. */
export type PriceBase = {
  from: "typed" | "sales";
  price: number;
  gfa: number;
  /** Sales behind it (0 for a typed price). */
  sales: number;
  confirmed: boolean;
  /** No floor area is recorded for the price: the product's stands in for it, unconfirmed (owner, 27 Dec 2026). */
  unsized?: true;
  /** No sale is within 25% of the product's floor area: every sale with one is used, as a rough guide. */
  far?: true;
};

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const measured = (comps: readonly Comp[]) => comps.filter((c) => c.p > 0 && (c.g ?? 0) > 0);

export const similarSize = (area: number, gfa: number): boolean => Math.abs(area - gfa) <= gfa * SIMILAR_BAND + 1e-9;

export function scaledPrice(base: Pick<PriceBase, "price" | "gfa">, gfa: number, elasticity: number): number {
  return base.price * Math.pow(gfa / base.gfa, elasticity);
}

/** The sales with a floor area, as a base: their median adjusted price at their median floor area. */
export function salesBase(comps: readonly Comp[]): PriceBase | null {
  const usable = measured(comps);
  return usable.length ? { from: "sales", price: compStats(usable).med, gfa: median(usable.map((c) => c.g!)), sales: usable.length, confirmed: usable.length >= MIN_COMPS } : null;
}

export type SimilarMedian = { price: number; median: number; medianGfa: number; count: number };

/** The median of the similar-size sales scaled to `gfa`; null with fewer than 3 of them. */
export function similarMedian(comps: readonly Comp[], gfa: number | null, elasticity: number): SimilarMedian | null {
  if (!gfa || gfa <= 0) return null;
  const near = measured(comps).filter((c) => similarSize(c.g!, gfa));
  if (near.length < MIN_COMPS) return null;
  const base = salesBase(near)!;
  return { price: Math.round(scaledPrice(base, gfa, elasticity)), median: base.price, medianGfa: base.gfa, count: near.length };
}

const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-AU")}`;

/** "$2,650,000 at 154 m²". One or two sales are only counted: the text is kept where Viewers can read it. */
export function baseText(b: PriceBase): string {
  return b.from === "sales" && b.sales < MIN_COMPS ? `${b.sales} ${b.sales === 1 ? "sale" : "sales"} ${b.unsized ? "without" : "with"} a floor area` : `${dollars(b.price)} at ${b.unsized ? "about " : ""}${Math.round(b.gfa)} m²`;
}

export const ASSUMED_PREFIX = "Assumed, from ";
export const assumedText = (b: PriceBase): string => `${ASSUMED_PREFIX}${baseText(b)}`;
