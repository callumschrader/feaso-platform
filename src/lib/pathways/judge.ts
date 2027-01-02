/**
 * One pathway test (P3): the site's measurement against a rule's number.
 * Pure, tested.
 *
 * - Meets it: pass, or unconfirmed when the rule or the measurement is.
 * - Misses a development standard by up to 10%: variation (cl 4.6); by more:
 *   fail. One the LEP says cl 4.6 can't vary (noVariation, D5): any miss fails.
 * - Misses a DCP control: variation (argued on merit), however far.
 * - Misses a complying development or non-refusal standard: no variation is
 *   possible, so fail; but "near" when the miss is 10% or less and the
 *   measurement isn't confirmed (a survey could settle it).
 * - Misses a precedent or street pattern (Inner West lots) by up to 10%:
 *   unconfirmed; by more: fail (owner's decision, 14 Dec 2026).
 */
import type { RuleKind } from "../rules/types.ts";
import type { PathwayTest, TestResult } from "./types.ts";

export const MISS_LIMIT = 0.1;
const EPS = 1e-9;

export type Judge = {
  actual: number | null;
  limit: number;
  /** "min": the measurement must be at least the limit. */
  bound: "min" | "max";
  kind: RuleKind;
  ruleConfirmed: boolean;
  actualConfirmed: boolean;
  /** The limit comes from precedents or the street, not an instrument. */
  pattern?: boolean;
  /** cl 4.6 can't vary it. */
  noVariation?: boolean;
};

export function marginOf(actual: number, limit: number, bound: "min" | "max"): number {
  // A limit of 0 or less (e.g. landscaping on a small lot) asks for nothing.
  if (limit <= 0) return bound === "min" ? 0 : -1;
  return bound === "min" ? (actual - limit) / limit : (limit - actual) / limit;
}

export function judge(x: Judge): { result: TestResult; margin: number | null } {
  if (x.actual === null) return { result: "unconfirmed", margin: null };
  const margin = marginOf(x.actual, x.limit, x.bound);
  if (margin >= -EPS) return { result: x.ruleConfirmed && x.actualConfirmed ? "pass" : "unconfirmed", margin };
  const close = margin >= -MISS_LIMIT - EPS;
  if (x.pattern) return { result: close ? "unconfirmed" : "fail", margin };
  if (x.kind === "dcp") return { result: "variation", margin };
  if (x.kind === "standard") return { result: close && !x.noVariation ? "variation" : "fail", margin };
  return { result: close && !x.actualConfirmed ? "near" : "fail", margin };
}

const ORDER: TestResult[] = ["fail", "near", "certificate", "variation", "warning", "unconfirmed"];

/** The tests that decide the option: all of the worst kind found, the largest miss first. */
export function bindingTests(tests: readonly PathwayTest[]): PathwayTest[] {
  for (const r of ORDER) {
    const hit = tests.filter((t) => t.result === r);
    // Tests with no number come after a miss, and before a clear margin.
    if (hit.length) return hit.sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0));
  }
  return [];
}

/** Planning only: any miss with no way round it is No-go, one the council may allow needs its certificate, anything open is Marginal. */
export function stateOf(tests: readonly PathwayTest[]): "go" | "marginal" | "needs-certificate" | "no-go" {
  if (tests.some((t) => t.result === "fail" || t.result === "near")) return "no-go";
  if (tests.some((t) => t.result === "certificate")) return "needs-certificate";
  return tests.some((t) => t.result !== "pass") ? "marginal" : "go";
}
