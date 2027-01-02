import { describe, expect, it } from "vitest";
import type { PathwayEvaluation, PathwayOption } from "../pathways/types";
import { DOCUMENT_CHECKS, pathwayChecks, PRIOR_ITEMS } from "./prior";

const option = (key: string, checks: string[]): PathwayOption => ({ key, label: key, checks }) as unknown as PathwayOption;
const ev = (ranking: string[]): PathwayEvaluation =>
  ({ state: "evaluated", options: [option("a", ["s10.7"]), option("b", ["Easement"])], ranking, recommended: ranking[0] ?? null, close: [], unlocks: [], unranked: null, priceBasis: "", assumptions: [] }) as PathwayEvaluation;

describe("prior to offer", () => {
  it("lists the due diligence items from the stages decision", () => {
    expect(PRIOR_ITEMS).toEqual(["Pre-DA meeting notes", "Reports the DA is likely to need"]);
    expect(PRIOR_ITEMS.join(" ")).not.toMatch(/Contributions|Quotes|Lender|Street lot|Precedents/);
  });
  it("names the document that answers each constraint the web can't (5c-2.9)", () => {
    expect(DOCUMENT_CHECKS.map((c) => c.answeredBy)).toEqual([expect.stringContaining("88B instrument"), expect.stringMatching(/Site visit.*tree register/), expect.stringMatching(/s10\.7 certificate or a council flood certificate/), expect.stringContaining("vegetation mapping")]);
  });
  it("the best ranked option's checks; none when nothing is ranked", () => {
    expect(pathwayChecks(ev(["b", "a"]))).toEqual({ option: "b", checks: ["Easement"] });
    expect(pathwayChecks(ev([]))).toBeNull();
    expect(pathwayChecks({ state: "no-pack", reason: "x" })).toBeNull();
    expect(pathwayChecks(null)).toBeNull();
  });
});
