import { describe, expect, it } from "vitest";
import { analyse } from "./analyse.ts";
import { checkKeyList, markUnconfirmed, markVariations, saleEvidenceCheck } from "./standards-marks.ts";
import { earlwood } from "./test-inputs.ts";
import type { StandardsTest } from "./verdict.ts";

const tests: StandardsTest[] = [
  { id: "a", label: "A", status: "pass", detail: "" },
  { id: "b", label: "B", status: "fail", detail: "" },
];

describe("markVariations", () => {
  it("turns a failed test with a variation into unresolved, and marks a passing one not needed", () => {
    expect(markVariations(tests, new Set(["a", "b"]))).toEqual([
      { ...tests[0], variation: "not-needed" },
      { ...tests[1], status: "unresolved", variation: "sought" },
    ]);
  });

  it("returns the same list when there are no variations", () => {
    expect(markVariations(tests, new Set())).toBe(tests);
  });
});

describe("markUnconfirmed", () => {
  it("makes tests relying on an unconfirmed value unresolved, listing those values", () => {
    expect(markUnconfirmed(tests, new Set(["x"]), { a: ["x", "y"], b: ["y"] })).toEqual([{ ...tests[0], status: "unresolved", unconfirmed: ["x"] }, tests[1]]);
  });

  it("returns the same list when nothing is unconfirmed", () => {
    expect(markUnconfirmed(tests, new Set(), {})).toBe(tests);
  });
});

describe("checkKeyList", () => {
  it("allows absent lists and known keys, and reports the rest", () => {
    const issues: string[] = [];
    checkKeyList(undefined, ["a"], "f", (k) => k, issues);
    checkKeyList(["a"], ["a"], "f", (k) => k, issues);
    checkKeyList("a", ["a"], "f", (k) => k, issues);
    checkKeyList(["a", "z"], ["a"], "f", (k) => `bad ${k}`, issues);
    expect(issues).toEqual(["f: must be a list", "f: bad z"]);
  });
});

describe("saleEvidenceCheck", () => {
  it("passes with an override or a priced comp, and is unresolved with neither", () => {
    const s = earlwood();
    expect(saleEvidenceCheck(s, analyse(s))).toMatchObject({ status: "pass", detail: "Price override" });
    const comps = earlwood({ priceOverride: 0 });
    expect(saleEvidenceCheck(comps, analyse(comps))).toMatchObject({ status: "pass", detail: "5 comparable sale(s)" });
    const none = earlwood({ priceOverride: 0, comps: [] });
    expect(saleEvidenceCheck(none, analyse(none))).toMatchObject({ status: "unresolved", detail: "0 comparable sale(s)" });
  });
});
