/**
 * Rules every development type applies to its standards tests (calc-spec §12):
 * - Q3-4b: a test relying on an unconfirmed value is "unresolved", listing those values;
 * - V-4b: a failed test with a variation sought is "unresolved" with
 *   `variation: "sought"`; on a test that passes it is `"not-needed"`.
 * Variations are applied first, so a test can show both.
 */
import type { Analysis } from "./analyse.ts";
import type { CoreInputs } from "./types.ts";
import type { StandardsTest } from "./verdict.ts";

export function markVariations(tests: StandardsTest[], variations: ReadonlySet<string>): StandardsTest[] {
  if (!variations.size) return tests;
  return tests.map((t) => {
    if (!variations.has(t.id)) return t;
    return t.status === "fail" ? { ...t, status: "unresolved", variation: "sought" } : { ...t, variation: "not-needed" };
  });
}

export function markUnconfirmed(
  tests: StandardsTest[],
  unconfirmed: ReadonlySet<string>,
  dependsOn: Readonly<Record<string, readonly string[]>>,
): StandardsTest[] {
  if (!unconfirmed.size) return tests;
  return tests.map((t) => {
    const keys = (dependsOn[t.id] ?? []).filter((k) => unconfirmed.has(k));
    return keys.length ? { ...t, status: "unresolved", unconfirmed: keys } : t;
  });
}

/** Tests whose minimum isn't known yet and was accepted to check later (D3). Unresolved, so the verdict is Marginal at best. */
export const UNDETERMINED_TESTS = ["siteArea", "subdivision"] as const;
export type UndeterminedTestId = (typeof UNDETERMINED_TESTS)[number];
export const NOT_KNOWN = "Not known – check later";

/** Runs last: with no minimum there's nothing to compare, vary or confirm. */
export function markUndetermined(tests: StandardsTest[], ids: readonly string[] | undefined): StandardsTest[] {
  if (!ids?.length) return tests;
  return tests.map((t) => (ids.includes(t.id) ? { id: t.id, label: t.label, status: "unresolved", detail: NOT_KNOWN } : t));
}

/** Strict check of an optional list of allowed keys; adds an issue per bad entry. */
export function checkKeyList(value: unknown, allowed: readonly string[], field: string, notAllowed: (k: string) => string, issues: string[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    issues.push(`${field}: must be a list`);
    return;
  }
  for (const k of value) if (!allowed.includes(k)) issues.push(`${field}: ${notAllowed(String(k))}`);
}

/** Quick-screen check: unresolved when there's neither a price override nor a priced comp (calc-spec §8, D6). */
export function saleEvidenceCheck(inputs: CoreInputs, analysis: Analysis): StandardsTest {
  const hasPrice = inputs.priceOverride > 0 || analysis.comps.n > 0;
  return {
    id: "saleEvidence",
    label: "Sale price evidence",
    status: hasPrice ? "pass" : "unresolved",
    detail: inputs.priceOverride > 0 ? "Price override" : `${analysis.comps.n} comparable sale(s)`,
  };
}
