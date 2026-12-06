import { calc, type CalcResult } from "./calc.ts";
import { sensitivity, type SensitivityGrid } from "./sensitivity.ts";
import { breakEvenPrice, residualLandValue } from "./solvers.ts";
import type { CoreInputs, EngineOptions } from "./types.ts";
import { validateCoreInputs } from "./validate.ts";

export interface Analysis extends CalcResult {
  residualLandValueAtTarget: number;
  /** Residual land value less the purchase price (negative = paying too much). */
  landHeadroom: number;
  breakEvenPricePerDwelling: number;
  sensitivityMarginOnCost: SensitivityGrid;
}

/** Validates the inputs, runs the model and every derived measure. */
export function analyse(input: CoreInputs, options: EngineOptions = {}): Analysis {
  const s = validateCoreInputs(input);
  const base = calc(s, {}, options);
  const rlv = residualLandValue(s, base, options);
  return {
    ...base,
    residualLandValueAtTarget: rlv,
    landHeadroom: rlv - base.purchase,
    breakEvenPricePerDwelling: breakEvenPrice(s, base, options),
    sensitivityMarginOnCost: sensitivity(s, options),
  };
}
