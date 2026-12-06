import type { Costs } from "./costs.ts";
import type { CoreInputs } from "./types.ts";

/**
 * Hard cost drawn in build month k (1..mBuild). The average method spreads it
 * evenly; the S-curve option uses `sCurveDraws`.
 */
export type HardDraw = (k: number) => number;

export const evenHardDraw =
  (hard: number, mBuild: number): HardDraw =>
  () =>
    hard / Math.max(1, mBuild);

/**
 * Costs paid in each month 0..T, as positive amounts (calc-spec §7):
 * land at month 0; holding every month; soft spread over approval (at month 0
 * if there is no approval period); hard over the build months.
 */
export function monthlyOutflows(s: CoreInputs, c: Costs, hardDraw: HardDraw): number[] {
  const T = c.T;
  const mA = s.mApprove;
  const mB = s.mBuild;
  const out: number[] = Array(T + 1).fill(0);
  out[0] += c.land;
  for (let m = 1; m <= T; m++) {
    out[m] += c.holdingPerYear / 12;
    if (m <= mA) out[m] += c.soft / Math.max(1, mA);
    else if (m <= mA + mB) out[m] += hardDraw(m - mA);
  }
  if (mA === 0) out[0] += c.soft;
  return out;
}

/** Unlevered project cash flow: costs out each month, net revenue in at T. */
export function projectCashFlow(outflows: readonly number[], netRevenue: number): number[] {
  const cf = outflows.map((v) => -v);
  cf[cf.length - 1] += netRevenue;
  return cf;
}

/**
 * Equity cash flow. Equity pays each month's costs until it runs out; debt pays
 * the rest. At T the sales repay debt + finance and the remainder comes back.
 */
export function equityCashFlow(
  cf: readonly number[],
  equity: number,
  netRevenue: number,
  repayment: number,
): number[] {
  const T = cf.length - 1;
  let left = equity;
  const ecf = cf.map((v, i) => {
    if (i === T) return 0;
    const u = Math.min(left, Math.max(0, -v));
    left -= u;
    return -u;
  });
  ecf[T] = ecf[T] + netRevenue - repayment - Math.min(left, Math.max(0, -(cf[T] - netRevenue)));
  return ecf;
}
