import { describe, expect, it } from "vitest";
import { stillToResolve } from "./flags";
import { buildEngineRequest } from "./engine-request";
import { evaluateSite } from "./results";
import { benchmarkBundle } from "./test-bundle";

describe("stillToResolve", () => {
  it("lists research, missing sales evidence and land over the residual value", () => {
    const b = benchmarkBundle(1, { site: { research_status: "none" }, sales: [], inputs: { priceOverride: 0, purchase: 9000000 } });
    const r = evaluateSite(b);
    const flags = stillToResolve("none", r, buildEngineRequest(b).inputs);
    expect(flags[0]).toBe("Address not yet researched");
    expect(flags).toContain("No sales evidence entered");
    expect(flags.some((f) => f.startsWith("Purchase price is $"))).toBe(true);
  });

  it("is empty for a researched, priced, viable site", () => {
    const b = benchmarkBundle(1);
    expect(stillToResolve("done", evaluateSite(b), buildEngineRequest(b).inputs)).toEqual([]);
  });

  it("mentions the cost left in a retained dwelling", () => {
    const b = benchmarkBundle(1, { inputs: { scenario: "Sell one, keep one" } });
    const flags = stillToResolve("done", evaluateSite(b), buildEngineRequest(b).inputs);
    expect(flags.some((f) => f.startsWith("Retained dwelling: $"))).toBe(true);
  });
});
