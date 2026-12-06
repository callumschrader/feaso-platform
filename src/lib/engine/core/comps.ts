import type { Comp, CompStats } from "./types.ts";

/**
 * Sales evidence statistics (calc-spec §3): median of the adjusted prices and
 * the mean adjusted $/m² over comps with a floor area.
 */
export function compStats(comps: readonly Comp[]): CompStats {
  const rows = comps
    .filter((c) => c.p > 0)
    .map((c) => {
      const ap = c.p * (1 + (c.adj || 0) / 100);
      const g = c.g || 0;
      return { ap, rate: g > 0 ? ap / g : 0 };
    });
  if (!rows.length) return { n: 0, med: 0, rate: 0 };
  const ps = rows.map((r) => r.ap).sort((a, b) => a - b);
  const m = ps.length;
  const med = m % 2 ? ps[(m - 1) / 2] : (ps[m / 2 - 1] + ps[m / 2]) / 2;
  const rs = rows.filter((r) => r.rate > 0);
  return { n: m, med, rate: rs.length ? rs.reduce((a, r) => a + r.rate, 0) / rs.length : 0 };
}
