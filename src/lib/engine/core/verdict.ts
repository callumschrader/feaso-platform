import type { ChecklistSummary } from "./checklist.ts";

/**
 * Verdicts (calc-spec §8). Thresholds on margin on cost (MoC):
 * Go at or above target; Marginal below target but within 5 points;
 * No-go more than 5 points below target.
 */
export type Verdict = "go" | "marginal" | "no-go";

export const VERDICT_LABELS: Readonly<Record<Verdict, string>> = {
  go: "Go",
  marginal: "Marginal",
  "no-go": "No-go",
};

/** No-go once MoC is more than this many percentage points below target. */
export const NO_GO_POINTS_BELOW_TARGET = 5;

/**
 * Comparisons are made in percentage points with a tiny allowance, so a margin
 * exactly on a threshold isn't pushed over it by floating-point error
 * (0.2 − 0.05 is 0.15000000000000002 in floating point).
 */
const EPS_POINTS = 1e-9;

export type TestStatus = "pass" | "fail" | "unresolved";

export interface StandardsTest {
  id: string;
  label: string;
  status: TestStatus;
  detail: string;
  /** Unconfirmed values this test relies on (it is then "unresolved"). */
  unconfirmed?: string[];
  /**
   * "sought": the test fails, but a variation is sought (it is then "unresolved").
   * "not-needed": a variation was recorded, but the test passes.
   */
  variation?: "sought" | "not-needed";
}

export interface VerdictResult {
  verdict: Verdict;
  label: string;
  reasons: string[];
}

function marginReasons(moc: number, targetPct: number): { noGo: string[]; marginal: string[] } {
  if (!Number.isFinite(moc)) return { noGo: ["Margin on cost can't be calculated"], marginal: [] };
  const points = moc * 100;
  if (points < targetPct - NO_GO_POINTS_BELOW_TARGET - EPS_POINTS) {
    return { noGo: [`Margin on cost more than ${NO_GO_POINTS_BELOW_TARGET} points below the ${targetPct}% target`], marginal: [] };
  }
  if (points < targetPct - EPS_POINTS) return { noGo: [], marginal: [`Margin on cost below the ${targetPct}% target`] };
  return { noGo: [], marginal: [] };
}

function unresolvedReason(t: StandardsTest): string {
  if (t.variation === "sought") return `Fails: ${t.label} (variation sought)`;
  return t.unconfirmed?.length ? `Unconfirmed: ${t.label}` : `Unresolved: ${t.label}`;
}

function decide(noGo: string[], marginal: string[]): VerdictResult {
  const verdict: Verdict = noGo.length ? "no-go" : marginal.length ? "marginal" : "go";
  return { verdict, label: VERDICT_LABELS[verdict], reasons: noGo.length ? noGo : marginal };
}

export interface FullVerdictInput {
  marginOnCost: number;
  /** Target margin on cost, % (e.g. 20). */
  targetPct: number;
  tests: readonly StandardsTest[];
  checklist: ChecklistSummary;
}

/**
 * Full feasibility. No-go: any standards test fails, any checklist Issue that
 * is a deal-breaker, or MoC more than 5 points below target. An Issue that's
 * allowed for changes the numbers, not the verdict. Marginal: MoC below target, any test
 * unresolved, or the checklist incomplete.
 */
export function fullVerdict(x: FullVerdictInput): VerdictResult {
  const m = marginReasons(x.marginOnCost, x.targetPct);
  const failed = x.tests.filter((t) => t.status === "fail");
  const unresolved = x.tests.filter((t) => t.status === "unresolved");
  const stops = x.checklist.stops ?? [];
  const unnamed = x.checklist.issues - stops.length;
  const noGo = [
    ...failed.map((t) => `Fails: ${t.label}`),
    ...stops,
    ...(unnamed > 0 ? [`${unnamed} checklist item(s) marked Issue`] : []),
    ...m.noGo,
  ];
  const left = x.checklist.total - x.checklist.done;
  const marginal = [
    ...m.marginal,
    ...unresolved.map(unresolvedReason),
    ...(left > 0 ? [`${left} of ${x.checklist.total} checklist items not yet reviewed`] : []),
  ];
  return decide(noGo, marginal);
}

export interface QuickVerdictInput {
  marginOnCost: number;
  targetPct: number;
  /** Site area, frontage and permissibility: a fail here is No-go. */
  gatingTests: readonly StandardsTest[];
  /** Other quick checks (e.g. sale price evidence): only unresolved matters. */
  otherChecks: readonly StandardsTest[];
}

/**
 * Quick screen. No-go: site area, frontage or permissibility fails, or MoC more
 * than 5 points below target. Marginal: MoC below target or any check unresolved.
 */
export function quickVerdict(x: QuickVerdictInput): VerdictResult {
  const m = marginReasons(x.marginOnCost, x.targetPct);
  const noGo = [...x.gatingTests.filter((t) => t.status === "fail").map((t) => `Fails: ${t.label}`), ...m.noGo];
  const marginal = [
    ...m.marginal,
    ...[...x.gatingTests, ...x.otherChecks].filter((t) => t.status === "unresolved").map(unresolvedReason),
  ];
  return decide(noGo, marginal);
}
