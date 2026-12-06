/**
 * Feasibility engine: pure TypeScript, no React, Supabase or I/O.
 * Core (src/lib/engine/core) does the money; each development type is a module.
 */
import { analyse, type Analysis } from "./core/analyse.ts";
import { summariseChecklist, type Checks } from "./core/checklist.ts";
import type { DevType, DevTypeModule } from "./core/module.ts";
import type { EngineOptions } from "./core/types.ts";
import { fullVerdict, quickVerdict, type StandardsTest, type VerdictResult } from "./core/verdict.ts";
import { duplexModule } from "./duplex/index.ts";

/**
 * Bump when a change could alter results, so stored results are recalculated.
 * 1.0.0 Phase 4; 1.1.0 unconfirmed site values (Phase 4b-1);
 * 1.2.0 variation sought on a failed standard (Phase 4b-2).
 */
export const ENGINE_VERSION = "1.2.0";

/**
 * Development types the engine can run. Townhouses will be added here as a
 * module in a later package; until then it is listed but not available.
 */
export const MODULES: Readonly<Record<DevType, DevTypeModule | undefined>> = {
  duplex: duplexModule as DevTypeModule,
  townhouses: undefined,
};

export function getModule(devType: DevType): DevTypeModule {
  const m = MODULES[devType];
  if (!m) throw new Error(`Development type "${devType}" isn't available yet`);
  return m;
}

export interface FeasibilityRequest {
  /** scenario.inputs (strict: fill gaps with the module's withDefaults first). */
  inputs: unknown;
  /** Site and planning inputs for the standards tests. */
  site: unknown;
  /** sites.checks */
  checks?: Checks;
}

export interface FeasibilityResult {
  devType: DevType;
  analysis: Analysis;
  standards: StandardsTest[];
  /** Quick-screen checks: the gating tests, then the others (e.g. sale price evidence). */
  quickChecks: StandardsTest[];
  quick: VerdictResult;
  full: VerdictResult;
}

/** Runs the model, derived measures, standards tests and both verdicts. */
export function runFeasibility(devType: DevType, req: FeasibilityRequest, options: EngineOptions = {}): FeasibilityResult {
  const mod = getModule(devType);
  const inputs = mod.toCoreInputs(req.inputs);
  const site = mod.validateSite(req.site);
  const analysis = analyse(inputs, options);
  const standards = mod.standards(site, inputs);
  const qc = mod.quickChecks(site, inputs, analysis);
  return {
    devType,
    analysis,
    standards,
    quickChecks: [...qc.gating, ...qc.other],
    quick: quickVerdict({ marginOnCost: analysis.marginOnCost, targetPct: inputs.target, gatingTests: qc.gating, otherChecks: qc.other }),
    full: fullVerdict({
      marginOnCost: analysis.marginOnCost,
      targetPct: inputs.target,
      tests: standards,
      checklist: summariseChecklist(req.checks),
    }),
  };
}

export { analyse, type Analysis } from "./core/analyse.ts";
export { calc, type CalcResult } from "./core/calc.ts";
export { CHECKLIST, CHECKLIST_ITEMS, type Checks } from "./core/checklist.ts";
export { SPEC_DEFAULTS, withDefaults, type OrgSettings } from "./core/defaults.ts";
export { DUTY_TABLES, DEFAULT_DUTY_TABLE } from "./core/duty-tables.ts";
export { duty } from "./core/duty.ts";
export { DEV_TYPES, type DevType, type DevTypeModule } from "./core/module.ts";
export type { CoreInputs, DrawMethod, EngineOptions } from "./core/types.ts";
export { EngineInputError } from "./core/validate.ts";
export { VERDICT_LABELS, type Verdict, type VerdictResult, type StandardsTest } from "./core/verdict.ts";
export { DUPLEX_EXITS, duplexWithDefaults, type DuplexInputs } from "./duplex/index.ts";
export { applyDuplexProduct, DEFAULT_DUPLEX_RATES, type DuplexProduct, type DuplexRates } from "./duplex/product.ts";
export {
  duplexSiteWithDefaults,
  DEFAULT_PROPOSED_HEIGHT,
  UNCONFIRMABLE_KEYS,
  VARIABLE_TESTS,
  type DuplexSite,
  type UnconfirmableKey,
  type VariableTestId,
} from "./duplex/standards.ts";
export { DUPLEX_TYPES, DUPLEX_TITLES, QUALITIES, POOLS } from "./duplex/product.ts";
export type { SensitivityGrid } from "./core/sensitivity.ts";
