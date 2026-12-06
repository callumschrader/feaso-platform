import { calc, type CalcResult } from "./calc.ts";
import type { CoreInputs, EngineOptions } from "./types.ts";

/**
 * Bisection for a decreasing function: returns x in [lo, hi] where fn(x) ≈ 0
 * after 60 halvings (calc-spec §8).
 */
export function bisect(fn: (x: number) => number, lo: number, hi: number, iterations = 60): number {
  for (let i = 0; i < iterations; i++) {
    const m = (lo + hi) / 2;
    if (fn(m) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/**
 * Residual land value: the purchase price at which profit equals the target
 * margin on cost. Duty is recalculated at each trial price (the override is
 * ignored). Searches 0 to 1.5 × GRV.
 */
export function residualLandValue(s: CoreInputs, base: CalcResult, options: EngineOptions = {}): number {
  const tg = s.target / 100;
  return bisect(
    (p) => {
      const x = calc(s, { purchase: p }, options);
      return x.profit - tg * x.totalDevelopmentCost;
    },
    0,
    Math.max(1, base.grossRevenue * 1.5),
  );
}

/**
 * Break-even sale price per dwelling (profit = 0). Searches 0 to 3 × the
 * current price, or to $5m when there is no price.
 */
export function breakEvenPrice(s: CoreInputs, base: CalcResult, options: EngineOptions = {}): number {
  return bisect((p) => -calc(s, { price: p }, options).profit, 0, Math.max(1, base.pricePerDwelling * 3 || 5e6));
}
