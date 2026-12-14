/**
 * What an option's dwelling would sell for (P3; owner's decisions, 12 and
 * 14 Dec 2026): a known price, scaled by floor area to the power e (0.75).
 * Pure, tested.
 *
 * The known price is the median of the comparables that have a floor area, at
 * their median floor area, when there are at least 3. Otherwise it's the
 * site's own price at its modelled floor area, always Unconfirmed.
 */
import { compStats } from "../engine/core/comps.ts";
import type { CoreInputs } from "../engine/core/types.ts";

/** Used unless the organisation's defaults hold `pathways.priceElasticity`. */
export const DEFAULT_ELASTICITY = 0.75;
export const MIN_COMPS = 3;

export type Anchor = { price: number; gfa: number; confirmed: boolean; basis: string };

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function priceAnchor(core: Pick<CoreInputs, "comps" | "priceOverride" | "gfaEach">): Anchor | null {
  const usable = core.comps.filter((c) => c.p > 0 && (c.g ?? 0) > 0);
  if (usable.length >= MIN_COMPS) {
    return { price: compStats(usable).med, gfa: median(usable.map((c) => c.g!)), confirmed: true, basis: `the median of ${usable.length} comparables with a floor area` };
  }
  const price = core.priceOverride > 0 ? core.priceOverride : compStats(core.comps).med;
  if (!(price > 0) || !(core.gfaEach > 0)) return null;
  return {
    price,
    gfa: core.gfaEach,
    confirmed: false,
    basis: `the site's own price for a ${core.gfaEach} m² dwelling (${usable.length} of the ${MIN_COMPS} comparables needed have a floor area)`,
  };
}

export function scaledPrice(a: Anchor, gfa: number, elasticity: number): number {
  return a.price * Math.pow(gfa / a.gfa, elasticity);
}
