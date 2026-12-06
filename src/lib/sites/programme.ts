/**
 * Programme months (pure, tested). The quick screen takes a total and splits
 * it the way the current tool did: approval 20%, sales 2/15 (at least 1),
 * build the rest (at least 1). 15 months → 3 / 10 / 2.
 */
export type Programme = { approve: number; build: number; sell: number };

export const DEFAULT_PROGRAMME: Programme = { approve: 3, build: 10, sell: 2 };
export const MIN_PROGRAMME_MONTHS = 3;

export function splitProgramme(totalMonths: number): Programme {
  const T = Math.max(MIN_PROGRAMME_MONTHS, Math.round(totalMonths));
  const approve = Math.round(T * 0.2);
  const sell = Math.max(1, Math.round((T * 2) / 15));
  return { approve, sell, build: Math.max(1, T - approve - sell) };
}

export function totalMonths(p: Programme): number {
  return p.approve + p.build + p.sell;
}

/** True when the split is what `splitProgramme` would give for its total. */
export function isStandardSplit(p: Programme): boolean {
  const s = splitProgramme(totalMonths(p));
  return s.approve === p.approve && s.build === p.build && s.sell === p.sell;
}
