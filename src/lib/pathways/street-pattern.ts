/**
 * The street's lot pattern (Package C2b): what the surveyed lots look like
 * beside the site's proposed lots. Pure, tested.
 *
 * The limit stays the smallest counted lot (owner, 22 Dec 2026). Shown under
 * the test: the street's median and lower quartile. A proposed lot that meets
 * the smallest but is no bigger than at most RELIANCE_MAX surveyed lots
 * relies on outliers, so the test is held at Unconfirmed (Marginal).
 */

/** "Smaller than all but 1–2 surveyed lots" (owner, 22 Dec 2026). */
export const RELIANCE_MAX = 2;
const EPS = 1e-9;

export type PatternStats = {
  count: number;
  min: number;
  lowerQuartile: number;
  median: number;
};

/** A quantile by linear interpolation between the closest ranks (Excel's QUARTILE.INC). */
export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function patternStats(values: readonly number[]): PatternStats | null {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  return { count: v.length, min: v[0], lowerQuartile: quantile(v, 0.25), median: quantile(v, 0.5) };
}

/** How many surveyed lots are no bigger than the site's lot. */
export const atOrBelow = (site: number, values: readonly number[]): number => values.filter((x) => x <= site + EPS).length;

/**
 * True when the site's lot meets the smallest surveyed lot but only by leaning
 * on 1 or 2 of them: every other surveyed lot is bigger.
 */
export function reliesOnOutliers(site: number | null, values: readonly number[]): boolean {
  if (site === null || !values.length) return false;
  const n = atOrBelow(site, values);
  return n >= 1 && n <= RELIANCE_MAX;
}
