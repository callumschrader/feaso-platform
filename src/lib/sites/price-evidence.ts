/** What the sale price rests on. Pure; tested with the gates and the offer pack. */
import type { SiteBundle } from "./types.ts";

/** Sales used in the price and confirmed. */
export function confirmedSalesInPrice(bundle: SiteBundle): number {
  return bundle.sales.filter((s) => s.included && s.accepted !== false).length;
}

/** True when a sale price override is set (the alternative to 3 confirmed sales). */
export function hasPriceOverride(bundle: SiteBundle): boolean {
  const i = bundle.scenario?.inputs;
  const v = i && typeof i === "object" && !Array.isArray(i) ? (i as Record<string, unknown>).priceOverride : null;
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}
