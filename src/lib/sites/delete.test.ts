import { describe, expect, it } from "vitest";
import { deleteList, describeCounts } from "./delete";

const zero = { scenarios: 0, sales: 0, researchRuns: 0, lenderTerms: 0, reports: 0, files: 0 };

describe("describeCounts", () => {
  it("lists only what there is, in plain words", () => {
    expect(describeCounts(zero)).toBe("nothing else");
    expect(describeCounts({ ...zero, scenarios: 1 })).toBe("1 scenario");
    expect(describeCounts({ ...zero, scenarios: 1, sales: 12 })).toBe("1 scenario and 12 sales");
    expect(describeCounts({ scenarios: 2, sales: 1, researchRuns: 3, lenderTerms: 1, reports: 2, files: 0 })).toBe(
      "2 scenarios, 1 sale, 3 research runs, 1 set of lender terms and 2 reports",
    );
  });
});

describe("deleteList", () => {
  it("always lists scenarios, sales and research runs (with counts, zero included); lender terms and reports only when there are any", () => {
    expect(deleteList(zero)).toEqual([
      { label: "Scenarios", count: 0 },
      { label: "Sales", count: 0 },
      { label: "Research runs", count: 0 },
    ]);
    expect(deleteList({ scenarios: 1, sales: 12, researchRuns: 2, lenderTerms: 0, reports: 3, files: 0 })).toEqual([
      { label: "Scenarios", count: 1 },
      { label: "Sales", count: 12 },
      { label: "Research runs", count: 2 },
      { label: "Reports", count: 3 },
    ]);
  });
});
