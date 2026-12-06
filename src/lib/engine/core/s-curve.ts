/**
 * S-curve construction draw and monthly compounding interest (calc-spec §9,
 * option `drawMethod: "sCurve"`, off by default).
 */

/** Cumulative share of construction drawn at fraction x of the build: (1 − cos πx) / 2. */
export function sCurveCumulative(x: number): number {
  return (1 - Math.cos(Math.PI * x)) / 2;
}

/**
 * Amounts drawn in build months 1..n. The last month takes the remainder, so
 * the draws always add up to `total` exactly.
 */
export function sCurveDraws(total: number, n: number): number[] {
  if (n < 1) return [];
  const draws: number[] = [];
  let sum = 0;
  for (let k = 1; k < n; k++) {
    const d = total * (sCurveCumulative(k / n) - sCurveCumulative((k - 1) / n));
    draws.push(d);
    sum += d;
  }
  draws.push(total - sum);
  return draws;
}

export interface CompoundingResult {
  interest: number;
  /** Debt drawn in each month 0..T (costs not met by equity). */
  debtDraws: number[];
  /** Debt balance at T, including capitalised interest (before fees). */
  balanceAtT: number;
}

/**
 * Monthly draw-down. Equity pays costs first, in time order, until it runs out;
 * debt pays the rest. Each month's interest is charged on the opening balance
 * (including interest already capitalised) and added to the balance.
 */
export function compoundingFinance(outflows: readonly number[], equity: number, r: number): CompoundingResult {
  let left = equity;
  let balance = 0;
  let interest = 0;
  const debtDraws = outflows.map((cost, m) => {
    if (m > 0) {
      const i = balance * r;
      interest += i;
      balance += i;
    }
    const e = Math.min(left, Math.max(0, cost));
    left -= e;
    const d = cost - e;
    balance += d;
    return d;
  });
  return { interest, debtDraws, balanceAtT: balance };
}
