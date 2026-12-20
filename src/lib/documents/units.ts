/** Old plan units to metric (Package C1). Pure, tested. */
import type { Unit } from "./prompt.ts";

const AREA: Partial<Record<Unit, number>> = { m2: 1, ha: 10_000, acre: 4046.8564224, rood: 1011.7141056, perch: 25.29285264, sqft: 0.09290304 };
const LENGTH: Partial<Record<Unit, number>> = { m: 1, ft: 0.3048, in: 0.0254, link: 0.201168 };
export type Measure = { value: number; unit: Unit };

const total = (ms: readonly Measure[], table: Partial<Record<Unit, number>>, dp: number): number | null => {
  if (!ms.length) return null;
  let t = 0;
  for (const m of ms) {
    const f = table[m.unit];
    if (f === undefined) return null;
    t += m.value * f;
  }
  return Math.round(t * 10 ** dp) / 10 ** dp;
};

/** m² to 1 decimal place; null when a unit isn't an area. */
export const areaM2 = (ms: readonly Measure[]): number | null => total(ms, AREA, 1);
/** Metres to 2 decimal places; null when a unit isn't a length. */
export const lengthM = (ms: readonly Measure[]): number | null => total(ms, LENGTH, 2);
/** True when the plan's figure was in old units. */
export const converted = (ms: readonly Measure[]): boolean => ms.some((m) => m.unit !== "m2" && m.unit !== "m" && m.unit !== "ratio");
