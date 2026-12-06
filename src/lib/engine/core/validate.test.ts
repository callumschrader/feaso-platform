import { describe, expect, it } from "vitest";
import { earlwood } from "./test-inputs.ts";
import { EngineInputError, validateCoreInputs } from "./validate.ts";

const issuesOf = (input: unknown): string[] => {
  try {
    validateCoreInputs(input);
    return [];
  } catch (e) {
    if (e instanceof EngineInputError) return e.issues;
    throw e;
  }
};

describe("validateCoreInputs", () => {
  it("accepts complete inputs and returns only core keys", () => {
    const s = validateCoreInputs({ ...earlwood(), name: "x", product: { beds: 4 } });
    expect(s).toEqual(earlwood());
    expect("name" in s).toBe(false);
  });

  it("refuses a non-object", () => {
    expect(issuesOf(null)).toEqual(["inputs must be an object"]);
    expect(issuesOf([])).toEqual(["inputs must be an object"]);
  });

  it("lists every missing input", () => {
    const rest: Partial<ReturnType<typeof earlwood>> = earlwood();
    delete rest.purchase;
    delete rest.cont;
    expect(issuesOf(rest)).toEqual(["purchase: missing", "cont: missing"]);
  });

  it("refuses strings, NaN and Infinity instead of coercing them", () => {
    expect(issuesOf(earlwood({ rate: "8.5" as unknown as number }))).toEqual(["rate: must be a number"]);
    expect(issuesOf(earlwood({ rate: NaN }))).toEqual(["rate: must be a number"]);
    expect(issuesOf(earlwood({ purchase: Infinity }))).toEqual(["purchase: must be a number"]);
  });

  it("refuses negative numbers", () => {
    expect(issuesOf(earlwood({ demo: -1 }))).toEqual(["demo: must not be negative"]);
  });

  it("needs whole months and dwellings", () => {
    expect(issuesOf(earlwood({ mSell: 1.5, dwellings: 2.5 }))).toEqual([
      "dwellings: must be a whole number",
      "mSell: must be a whole number",
    ]);
  });

  it("needs at least one build month (otherwise hard costs drop out of the cash flow)", () => {
    expect(issuesOf(earlwood({ mBuild: 0 }))).toEqual(["mBuild: must be at least 1 month"]);
  });

  it("allows no approval or selling period", () => {
    expect(issuesOf(earlwood({ mApprove: 0, mSell: 0 }))).toEqual([]);
  });

  it("checks dwellings, sold and LVR ranges", () => {
    expect(issuesOf(earlwood({ dwellings: 0, sold: 0 }))).toEqual(["dwellings: must be at least 1"]);
    expect(issuesOf(earlwood({ sold: 3 }))).toEqual(["sold: can't exceed dwellings"]);
    expect(issuesOf(earlwood({ lvr: 101 }))).toEqual(["lvr: can't exceed 100%"]);
  });

  it("needs a known duty table", () => {
    expect(issuesOf(earlwood({ dutyTable: "NSW-2030-31" }))).toEqual(['dutyTable: unknown table "NSW-2030-31"']);
    expect(issuesOf({ ...earlwood(), dutyTable: undefined })).toEqual(["dutyTable: missing"]);
  });

  it("checks comps and keeps only p, adj and g", () => {
    expect(issuesOf(earlwood({ comps: "none" as unknown as [] }))).toEqual(["comps: must be a list"]);
    expect(
      issuesOf(earlwood({ comps: [{ p: "1" as unknown as number }, 5 as unknown as { p: number }, { p: 1, adj: "2" as unknown as number, g: -1 }] })),
    ).toEqual(["comps[0].p: must be a number", "comps[1]: must be an object", "comps[2].adj: must be a number", "comps[2].g: must not be negative"]);
    const s = validateCoreInputs(earlwood({ comps: [{ p: 1, adj: -3, a: "1 Main St", d: "2026-01" } as never] }));
    expect(s.comps).toEqual([{ p: 1, adj: -3 }]);
  });

  it("collects every problem in one error", () => {
    expect(() => validateCoreInputs(earlwood({ rate: -1, lvr: 200 }))).toThrow(/rate: must not be negative; lvr/);
  });
});

describe("validateCoreInputs: salesTiming", () => {
  it("is optional and only copied when given", () => {
    expect("salesTiming" in validateCoreInputs(earlwood())).toBe(false);
    expect(validateCoreInputs({ ...earlwood(), salesTiming: "staged" }).salesTiming).toBe("staged");
    expect(validateCoreInputs({ ...earlwood(), salesTiming: "end" }).salesTiming).toBe("end");
  });

  it("refuses anything else", () => {
    expect(issuesOf({ ...earlwood(), salesTiming: "monthly" })).toEqual(["salesTiming: must be one of end, staged"]);
    expect(issuesOf({ ...earlwood(), salesTiming: null })).toEqual(["salesTiming: must be one of end, staged"]);
  });
});
