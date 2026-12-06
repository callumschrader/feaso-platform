import { calc } from "./calc.ts";
import type { CoreInputs, EngineOptions } from "./types.ts";

export const SENSITIVITY_STEPS = [-0.1, -0.05, 0, 0.05, 0.1] as const;

export interface SensitivityGrid {
  /** Build-cost change for each row. */
  rows_buildCostChange: number[];
  /** Sale-price change for each column. */
  cols_salePriceChange: number[];
  /** Margin on cost: grid[row][col]. */
  grid: number[][];
}

/** 5×5 margin on cost: build-cost change (rows) × sale-price change (columns). */
export function sensitivity(s: CoreInputs, options: EngineOptions = {}): SensitivityGrid {
  const st = [...SENSITIVITY_STEPS];
  return {
    rows_buildCostChange: st,
    cols_salePriceChange: st,
    grid: st.map((cf) => st.map((pf) => calc(s, { pf: 1 + pf, cf: 1 + cf }, options).marginOnCost)),
  };
}
