/**
 * Reproduces docs/benchmarks-risk-allowances.json: the checklist risk
 * allowances worked example (docs/worked-examples/risk-allowances), calculated
 * independently of the engine and signed off by the owner on 20 Dec 2026.
 * $1 for money, 0.0001 for ratios.
 */
import { describe, expect, it } from "vitest";
import benchmarks from "../../../docs/benchmarks-risk-allowances.json";
import { analyse } from "./core/analyse.ts";
import type { Checks } from "./core/checklist.ts";
import { withRisk } from "./core/risk.ts";
import { earlwood } from "./core/test-inputs.ts";

describe.each(benchmarks.cases)("risk allowances benchmark: $name", ({ checks, expected }) => {
  const a = analyse(withRisk(earlwood(), checks as Checks));
  const got: Record<string, number> = { ...(a as unknown as Record<string, number>), riskCost: a.risk?.cost ?? 0 };
  it.each(Object.entries(expected))("%s", (key, want) => {
    expect(Math.abs(got[key] - want), `${key}: got ${got[key]}`).toBeLessThanOrEqual(key === "months" ? 0 : key === "marginOnCost" ? benchmarks.tolerance.ratio : benchmarks.tolerance.money);
  });
});
