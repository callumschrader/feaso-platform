/** What the sale price rests on. Pure; tested with the gates and the offer pack. */
import { EVIDENCE_SALES, priceNeedsEvidence, adoptedOf } from "./adopted.ts";
import { appraisalSupports, priceInUse, priceOverrideOf } from "./sale-price.ts";
import type { SiteBundle } from "./types.ts";

/** Sales used in the price and confirmed. */
export function confirmedSalesInPrice(bundle: SiteBundle): number {
  return bundle.sales.filter((s) => s.included && s.accepted !== false).length;
}

/** True when a sale price is typed in (the alternative to 3 confirmed sales). */
export const hasPriceOverride = (bundle: SiteBundle): boolean => priceOverrideOf(bundle.scenario) !== null;

/**
 * What the price still needs, or null when it's supported (D2): 3 confirmed
 * sales (of a similar size, once a pathway is adopted) or an appraisal that
 * covers it. Null too when there's no price at all: that is its own gap.
 */
export function evidenceNeeded(bundle: SiteBundle): string | null {
  if (adoptedOf(bundle)) {
    const gfa = priceNeedsEvidence(bundle);
    return gfa === null ? null : `Price for the adopted product (≈${Math.round(gfa)} m²) needs sales evidence`;
  }
  const n = confirmedSalesInPrice(bundle);
  if (n >= EVIDENCE_SALES || priceInUse(bundle) === null || appraisalSupports(bundle)) return null;
  return `Sale price needs evidence: ${n} of ${EVIDENCE_SALES} confirmed sales, and no appraisal that supports it`;
}
