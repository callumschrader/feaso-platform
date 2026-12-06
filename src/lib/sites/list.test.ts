import { describe, expect, it } from "vitest";
import { listSummary } from "./list";

describe("listSummary", () => {
  const summary = { verdictQuick: "go", verdictFull: "marginal", profit: 808602.4, marginOnCost: 0.199 };

  it("shows the verdict for the scenario's current view", () => {
    expect(listSummary({ mode: "quick", status: "ok", summary })).toEqual({ verdict: "go", incomplete: false, profit: 808602.4, marginOnCost: 0.199 });
    expect(listSummary({ mode: "full", status: "ok", summary }).verdict).toBe("marginal");
  });

  it("shows Not calculated when nothing is saved", () => {
    expect(listSummary(null)).toEqual({ verdict: null, incomplete: false, profit: null, marginOnCost: null });
    expect(listSummary({ mode: "full", status: null, summary: null })).toEqual({ verdict: null, incomplete: false, profit: null, marginOnCost: null });
  });

  it("marks incomplete results, keeping any figures", () => {
    expect(listSummary({ mode: "full", status: "incomplete", summary: null }).incomplete).toBe(true);
    const r = listSummary({ mode: "full", status: "incomplete", summary: { verdictQuick: null, verdictFull: null, profit: 5, marginOnCost: null } });
    expect(r).toEqual({ verdict: null, incomplete: true, profit: 5, marginOnCost: null });
  });

  it("ignores unknown verdicts and non-numbers", () => {
    expect(listSummary({ mode: "full", status: "ok", summary: { verdictFull: "maybe", profit: "1" } })).toEqual({
      verdict: null,
      incomplete: false,
      profit: null,
      marginOnCost: null,
    });
  });
});
