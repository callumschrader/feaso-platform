import { DEFAULT_DUTY_TABLE } from "./duty-tables.ts";
import type { CoreInputs } from "./types.ts";

/** Organisation settings that feed scenario defaults (data-model.md, organisations.settings). */
export interface OrgSettings {
  programme?: { approve?: number; build?: number; sell?: number };
  prelimsPct?: number;
  hbcfPct?: number;
  lslPct?: number;
  contingencyPct?: number;
  lvrPct?: number;
  ratePct?: number;
  estabPct?: number;
  targetMarginPct?: number;
  /** Target margin for one development type (Phase 4c: townhouses), falling back to `targetMarginPct`. Duplex uses `targetMarginPct`. */
  targetMarginByType?: { townhouses?: number };
  agentPct?: number;
  marketing?: number;
  saleLegalPerDwelling?: number;
  dutyTable?: string;
}

/**
 * Defaults from calc-spec §1. Inputs with no default (purchase, buildRate,
 * gfaEach, dwellings, sold) must come from the scenario or the product module.
 */
export const SPEC_DEFAULTS = {
  dutyOverride: 0,
  dutyTable: DEFAULT_DUTY_TABLE,
  purchLegal: 3500,
  dd: 6000,
  architect: 60000,
  engineers: 25000,
  surveyor: 6000,
  reports: 15000,
  approval: 25000,
  contrib: 20000,
  services: 30000,
  subdiv: 30000,
  demo: 45000,
  external: 80000,
  extras: 0,
  prelims: 6,
  hbcf: 1.2,
  lsl: 0.25,
  cont: 7.5,
  rates: 4500,
  landTax: 12000,
  insur: 6000,
  mApprove: 3,
  mBuild: 10,
  mSell: 2,
  lvr: 70,
  rate: 8.5,
  estab: 1,
  target: 20,
  priceOverride: 0,
  agentPct: 2,
  marketing: 25000,
  saleLegal: 3500,
  comps: [],
} as const satisfies Partial<CoreInputs>;

/** Org settings mapped to input keys (only the ones that are set). */
export function orgDefaults(org: OrgSettings = {}): Partial<CoreInputs> {
  const map: Partial<CoreInputs> = {
    mApprove: org.programme?.approve,
    mBuild: org.programme?.build,
    mSell: org.programme?.sell,
    prelims: org.prelimsPct,
    hbcf: org.hbcfPct,
    lsl: org.lslPct,
    cont: org.contingencyPct,
    lvr: org.lvrPct,
    rate: org.ratePct,
    estab: org.estabPct,
    target: org.targetMarginPct,
    agentPct: org.agentPct,
    marketing: org.marketing,
    saleLegal: org.saleLegalPerDwelling,
    dutyTable: org.dutyTable,
  };
  return Object.fromEntries(Object.entries(map).filter(([, v]) => v !== undefined)) as Partial<CoreInputs>;
}

/**
 * Fills inputs that are missing (undefined) from the org settings, then from
 * the spec defaults. Values that are present, even invalid ones, are left for
 * `validateCoreInputs` to judge. Extra keys are kept.
 */
export function withDefaults<T extends object>(partial: T, org: OrgSettings = {}): T & Partial<CoreInputs> {
  const out: Record<string, unknown> = { ...SPEC_DEFAULTS, comps: [], ...orgDefaults(org) };
  for (const [k, v] of Object.entries(partial)) if (v !== undefined) out[k] = v;
  return out as T & Partial<CoreInputs>;
}
