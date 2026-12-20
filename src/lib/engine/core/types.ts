/**
 * Engine types. Units: AUD, m², months. Money is ex-GST unless stated.
 * Percentages are numbers (2 = 2%). See docs/calc-spec.md.
 */

/** One sale used as evidence. Only `p`, `adj` and `g` affect the numbers. */
export interface Comp {
  /** Sale price. Rows with p ≤ 0 are ignored. */
  p: number;
  /** Adjustment % applied to the price (e.g. −7 = 7% down). */
  adj?: number;
  /** Floor area (m²); 0 or missing means unknown. */
  g?: number;
}

/**
 * Fully resolved inputs for the core engine. Every field is required:
 * fill gaps with `withDefaults` first, then pass through `validateCoreInputs`.
 */
export interface CoreInputs {
  purchase: number;
  /** 0 = calculate duty from the table. */
  dutyOverride: number;
  /** Duty table id, e.g. "NSW-2026-27" (see duty-tables.ts). */
  dutyTable: string;
  purchLegal: number;
  dd: number;

  architect: number;
  engineers: number;
  surveyor: number;
  reports: number;
  approval: number;
  contrib: number;
  services: number;
  subdiv: number;

  demo: number;
  buildRate: number;
  gfaEach: number;
  dwellings: number;
  /** Dwellings sold at the end (the rest are kept at market value). */
  sold: number;
  external: number;
  extras: number;
  prelims: number;
  hbcf: number;
  lsl: number;
  cont: number;

  rates: number;
  landTax: number;
  insur: number;

  mApprove: number;
  mBuild: number;
  mSell: number;

  lvr: number;
  rate: number;
  estab: number;
  target: number;

  /** 0 = use the median of the comps. */
  priceOverride: number;
  agentPct: number;
  marketing: number;
  saleLegal: number;
  comps: Comp[];
  /**
   * When sold dwellings settle (calc-spec §9). Absent or "end": all at month T,
   * as the current tool. "staged": spread over the selling months. Townhouses
   * only; the duplex module never sets it, so duplex results can't change.
   */
  salesTiming?: SalesTiming;
  /** Allowances for checklist issues (risk.ts). Absent without any, so results can't change. */
  risk?: RiskTotals;
}

/** Costs (AUD, ex GST) and whole months, each in the phase it falls in. */
export interface RiskTotals {
  approvalCost: number;
  constructionCost: number;
  approvalMonths: number;
  constructionMonths: number;
}

export const SALES_TIMINGS = ["end", "staged"] as const;
export type SalesTiming = (typeof SALES_TIMINGS)[number];

export type DrawMethod = "average" | "sCurve";

export interface EngineOptions {
  /**
   * How finance is calculated. "average" (default) reproduces the current tool.
   * "sCurve" draws construction on an S-curve and compounds interest monthly.
   */
  drawMethod?: DrawMethod;
}

/** One-off overrides used by the solvers and the sensitivity grid. */
export interface CalcOverrides {
  /** Trial purchase price; duty is recalculated and the override ignored. */
  purchase?: number;
  /** Trial price per dwelling (before `pf`). */
  price?: number;
  /** Sale price factor (1 = unchanged). */
  pf?: number;
  /** Build cost factor (1 = unchanged). */
  cf?: number;
}

export interface CompStats {
  /** Number of comps with a price. */
  n: number;
  /** Median adjusted price. */
  med: number;
  /** Mean adjusted $/m² over comps with a floor area. */
  rate: number;
}
