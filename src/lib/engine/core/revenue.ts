import type { CoreInputs } from "./types.ts";

export interface Revenue {
  /** Gross realisation: price × all dwellings. */
  grv: number;
  soldGRV: number;
  salesCost: number;
  /** GST payable under the margin scheme. */
  gst: number;
  /** Kept dwellings at market value. */
  retained: number;
  /** Sales proceeds after selling costs and GST. */
  saleNet: number;
  netRevenue: number;
}

/**
 * Revenue and GST (calc-spec §6). Margin scheme: GST is 1/11 of the sale price
 * less the land cost, with the land apportioned by dwelling count.
 */
export function revenue(s: CoreInputs, price: number, purchase: number): Revenue {
  const sold = s.sold;
  const grv = price * s.dwellings;
  const soldGRV = price * sold;
  const salesCost = (soldGRV * s.agentPct) / 100 + s.marketing + s.saleLegal * sold;
  const gst = Math.max(0, soldGRV - (purchase * sold) / s.dwellings) / 11;
  const retained = (s.dwellings - sold) * price;
  const saleNet = soldGRV - salesCost - gst;
  const netRevenue = saleNet + retained;
  return { grv, soldGRV, salesCost, gst, retained, saleNet, netRevenue };
}
