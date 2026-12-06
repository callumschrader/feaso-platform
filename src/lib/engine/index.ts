/**
 * Feasibility engine: pure TypeScript, no React, Supabase or I/O.
 * Core (src/lib/engine/core) does the money; each development type is a module.
 */
import { analyse, type Analysis } from "./core/analyse";
import { summariseChecklist, type Checks } from "./core/checklist";
import type { DevType, DevTypeModule } from "./core/module";
import type { EngineOptions } from "./core/types";
import { fullVerdict, quickVerdict, type StandardsTest, type VerdictResult } from "./core/verdict";
import { duplexModule } from "./duplex";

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
    quick: quickVerdict({ marginOnCost: analysis.marginOnCost, targetPct: inputs.target, gatingTests: qc.gating, otherChecks: qc.other }),
    full: fullVerdict({
      marginOnCost: analysis.marginOnCost,
      targetPct: inputs.target,
      tests: standards,
      checklist: summariseChecklist(req.checks),
    }),
  };
}

export { analyse, type Analysis } from "./core/analyse";
export { calc, type CalcResult } from "./core/calc";
export { CHECKLIST, CHECKLIST_ITEMS, type Checks } from "./core/checklist";
export { SPEC_DEFAULTS, withDefaults, type OrgSettings } from "./core/defaults";
export { DUTY_TABLES, DEFAULT_DUTY_TABLE } from "./core/duty-tables";
export { duty } from "./core/duty";
export { DEV_TYPES, type DevType, type DevTypeModule } from "./core/module";
export type { CoreInputs, DrawMethod, EngineOptions } from "./core/types";
export { EngineInputError } from "./core/validate";
export { VERDICT_LABELS, type Verdict, type VerdictResult, type StandardsTest } from "./core/verdict";
export { DUPLEX_EXITS, duplexWithDefaults, type DuplexInputs } from "./duplex";
export { applyDuplexProduct, DEFAULT_DUPLEX_RATES, type DuplexProduct, type DuplexRates } from "./duplex/product";
export { duplexSiteWithDefaults, type DuplexSite } from "./duplex/standards";
