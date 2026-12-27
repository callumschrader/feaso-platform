import { describe, expect, it } from "vitest";
import { bindingTests, judge, marginOf, stateOf, type Judge } from "./judge";
import type { PathwayTest, TestResult } from "./types";

const j = (x: Partial<Judge>) => judge({ actual: 100, limit: 100, bound: "min", kind: "standard", ruleConfirmed: true, actualConfirmed: true, ...x }).result;

describe("judge", () => {
  it("meets the rule: pass, or unconfirmed if the rule or the measurement is", () => {
    expect([j({}), j({ ruleConfirmed: false }), j({ actualConfirmed: false }), j({ actual: null })]).toEqual(["pass", "unconfirmed", "unconfirmed", "unconfirmed"]);
  });
  it("a development standard: variation up to 10%, then fail", () => {
    expect([j({ actual: 90 }), j({ actual: 89.9 })]).toEqual(["variation", "fail"]);
  });
  it("a DCP control is argued on merit, however far", () => {
    expect([j({ kind: "dcp", actual: 99 }), j({ kind: "dcp", actual: 50 })]).toEqual(["variation", "variation"]);
  });
  it.each(["code", "non_refusal"] as const)("%s: no variation; near only within 10% on an unconfirmed measurement", (kind) => {
    expect([j({ kind, actual: 95 }), j({ kind, actual: 95, actualConfirmed: false }), j({ kind, actual: 89, actualConfirmed: false })]).toEqual(["fail", "near", "fail"]);
    // It's the measurement a survey can settle, not the rule.
    expect(j({ kind, actual: 95, ruleConfirmed: false })).toBe("fail");
  });
  it("a standard cl 4.6 can't vary: any miss fails", () => {
    expect([j({ noVariation: true, actual: 99 }), j({ noVariation: true, actual: 100 }), j({ actual: 99 })]).toEqual(["fail", "pass", "variation"]);
  });
  it("a precedent or street pattern: unconfirmed within 10%, then fail", () => {
    expect([j({ kind: "dcp", pattern: true, actual: 90 }), j({ kind: "dcp", pattern: true, actual: 89 })]).toEqual(["unconfirmed", "fail"]);
  });
  it("maximums run the other way, and a limit of nothing always passes", () => {
    expect(marginOf(8.5, 9.5, "max")).toBeCloseTo(0.105, 3);
    expect(j({ bound: "max", actual: 10, limit: 9.5 })).toBe("variation");
    expect(marginOf(50, -4, "min")).toBe(0);
  });
});

describe("bindingTests and stateOf", () => {
  const t = (id: string, result: TestResult, margin: number | null = null): PathwayTest => ({ id, label: id, measure: "lot", kind: null, result, detail: "", margin, clause: "", note: null });
  it("only the worst kind binds, the largest miss first", () => {
    expect(bindingTests([t("a", "unconfirmed"), t("b", "fail", -0.2), t("c", "near", -0.05), t("d", "fail", -0.5)]).map((x) => x.id)).toEqual(["d", "b"]);
    expect(bindingTests([t("a", "pass")])).toEqual([]);
  });
  it("any miss with no way round is No-go, anything open Marginal", () => {
    expect([stateOf([t("a", "pass")]), stateOf([t("a", "pass"), t("b", "unconfirmed")]), stateOf([t("b", "variation")]), stateOf([t("b", "near")]), stateOf([t("b", "fail")])]).toEqual(["go", "marginal", "marginal", "no-go", "no-go"]);
  });
});
