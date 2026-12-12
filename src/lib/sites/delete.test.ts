import { describe, expect, it } from "vitest";
import { describeCounts, nameMatches } from "./delete";

const zero = { scenarios: 0, sales: 0, researchRuns: 0, lenderTerms: 0, reports: 0 };

describe("describeCounts", () => {
  it("lists only what there is, in plain words", () => {
    expect(describeCounts(zero)).toBe("nothing else");
    expect(describeCounts({ ...zero, scenarios: 1 })).toBe("1 scenario");
    expect(describeCounts({ ...zero, scenarios: 1, sales: 12 })).toBe("1 scenario and 12 sales");
    expect(describeCounts({ scenarios: 2, sales: 1, researchRuns: 3, lenderTerms: 1, reports: 2 })).toBe(
      "2 scenarios, 1 sale, 3 research runs, 1 set of lender terms and 2 reports",
    );
  });
});

describe("nameMatches", () => {
  it("needs the exact name; surrounding spaces don't matter, case does", () => {
    expect(nameMatches("10 Cary Street", "10 Cary Street")).toBe(true);
    expect(nameMatches("  10 Cary Street ", "10 Cary Street")).toBe(true);
    expect(nameMatches("10 cary street", "10 Cary Street")).toBe(false);
    expect(nameMatches("10 Cary", "10 Cary Street")).toBe(false);
    expect(nameMatches("", "")).toBe(false);
  });
});
