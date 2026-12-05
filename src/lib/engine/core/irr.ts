/**
 * IRR of monthly cash flows, annualised (calc-spec §7). Bisects the monthly
 * rate between −0.99 and 1 for 100 iterations; NaN when the NPV has no sign
 * change in that range.
 */
export function npv(cf: readonly number[], r: number): number {
  return cf.reduce((a, v, i) => a + v / Math.pow(1 + r, i), 0);
}

export function monthlyIrr(cf: readonly number[]): number {
  let lo = -0.99;
  let hi = 1;
  if (npv(cf, lo) * npv(cf, hi) > 0) return NaN;
  for (let i = 0; i < 100; i++) {
    const m = (lo + hi) / 2;
    if (npv(cf, m) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

export function irr(cf: readonly number[]): number {
  const r = monthlyIrr(cf);
  return Math.pow(1 + r, 12) - 1;
}
