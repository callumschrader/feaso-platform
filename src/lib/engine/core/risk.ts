/**
 * Checklist issues: "allow for it" (a cost and/or months in the feasibility)
 * or "deal-breaker" (forces No-go). Pure, tested.
 *
 * Stored on the checklist item (sites.checks): {s: "Issue", sev, n, cost,
 * months, phase, firm}. An Issue with no `sev` was marked before the two
 * choices existed and counts as a deal-breaker. So does an allowance that is
 * missing a part or isn't valid: never read as "no cost".
 */
import { CHECKLIST_ITEMS, type ChecklistEntry, type Checks } from "./checklist.ts";
import type { CoreInputs, RiskTotals } from "./types.ts";

export const RISK_PHASES = ["approval", "construction"] as const;
export type RiskPhase = (typeof RISK_PHASES)[number];
export const PHASE_LABELS: Readonly<Record<RiskPhase, string>> = { approval: "Approval", construction: "Construction" };

export type Severity = "allow" | "stop";

/** Longest time allowance for one item. */
export const MAX_RISK_MONTHS = 24;
export const ISSUE_NOTE_MIN = 3;

/** Every other item starts as "allow for it". */
const STOPS: readonly string[] = ["Heritage item or conservation area", "Title search and deposited plan"];
/** Every other item starts in the approval phase. */
const IN_CONSTRUCTION: readonly string[] = ["Acid sulfate soils", "Contamination (previous uses)", "Slope, fill or geotech issues"];

export const defaultSeverity = (item: string): Severity => (STOPS.includes(item) ? "stop" : "allow");
export const defaultPhase = (item: string): RiskPhase => (IN_CONSTRUCTION.includes(item) ? "construction" : "approval");

/** Advice shown where the choice is made. */
export const ISSUE_HINTS: Readonly<Record<string, string>> = {
  "Flood planning area": "Floodway or high hazard → choose deal-breaker.",
};

export interface RiskAllowance {
  item: string;
  note: string;
  /** AUD, ex GST. */
  cost: number;
  months: number;
  phase: RiskPhase;
  /** A quote or report supports it. */
  firm: boolean;
}

const amount = (v: unknown): number | null => (v === undefined || v === null ? 0 : typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** The item's allowance, or null when it isn't a complete, valid "allow for it". */
export function allowanceOf(item: string, e: ChecklistEntry | undefined): RiskAllowance | null {
  if (e?.s !== "Issue" || e.sev !== "allow") return null;
  const note = e.n?.trim() ?? "";
  const cost = amount(e.cost);
  const months = amount(e.months);
  const phase = e.phase === undefined ? defaultPhase(item) : RISK_PHASES.find((p) => p === e.phase);
  if (note.length < ISSUE_NOTE_MIN || cost === null || months === null || !phase) return null;
  if (!Number.isInteger(months) || months > MAX_RISK_MONTHS || (cost === 0 && months === 0)) return null;
  return { item, note, cost, months, phase, firm: e.firm === true };
}

/** Every allowance, in the checklist's order. Unknown items are ignored, as in `summariseChecklist`. */
export function riskAllowances(checks: Checks = {}, items: readonly string[] = CHECKLIST_ITEMS): RiskAllowance[] {
  return items.flatMap((item) => allowanceOf(item, checks[item]) ?? []);
}

/** Totals per phase (time allowances add up), or null when there are none. */
export function riskTotals(allowances: readonly RiskAllowance[]): RiskTotals | null {
  if (!allowances.length) return null;
  const of = (phase: RiskPhase, k: "cost" | "months") => allowances.filter((a) => a.phase === phase).reduce((t, a) => t + a[k], 0);
  return {
    approvalCost: of("approval", "cost"),
    constructionCost: of("construction", "cost"),
    approvalMonths: of("approval", "months"),
    constructionMonths: of("construction", "months"),
  };
}

/** The inputs with the checklist's allowances. The checklist is their only source: anything else in `risk` is dropped. */
export function withRisk(inputs: CoreInputs, checks: Checks | undefined): CoreInputs {
  const { risk: _ignored, ...rest } = inputs;
  void _ignored;
  const risk = riskTotals(riskAllowances(checks));
  return risk ? { ...rest, risk } : rest;
}

/** The inputs as modelled: each phase lengthened by its allowances. The same object when there are none. */
export function withRiskMonths(s: CoreInputs): CoreInputs {
  return s.risk ? { ...s, mApprove: s.mApprove + s.risk.approvalMonths, mBuild: s.mBuild + s.risk.constructionMonths } : s;
}
