import { describe, expect, it } from "vitest";
import { fullVerdict, quickVerdict, type StandardsTest, type TestStatus } from "./verdict.ts";

const t = (id: string, status: TestStatus): StandardsTest => ({ id, label: id, status, detail: "" });
const complete = { total: 25, done: 25, issues: 0 };
const passing = [t("a", "pass"), t("b", "pass")];

describe("margin thresholds (target 20%)", () => {
  const v = (moc: number) => fullVerdict({ marginOnCost: moc, targetPct: 20, tests: passing, checklist: complete }).verdict;

  it("is Go at or above target", () => {
    expect(v(0.2)).toBe("go");
    expect(v(0.35)).toBe("go");
  });

  it("is Marginal below target but within 5 points", () => {
    expect(v(0.1999)).toBe("marginal");
    expect(v(0.15)).toBe("marginal");
  });

  it("is No-go more than 5 points below target", () => {
    expect(v(0.1499)).toBe("no-go");
    expect(v(-0.1)).toBe("no-go");
  });

  it("is No-go when the margin can't be calculated", () => {
    expect(v(NaN)).toBe("no-go");
  });

  it("follows a different target", () => {
    const at = (moc: number) => fullVerdict({ marginOnCost: moc, targetPct: 15, tests: passing, checklist: complete }).verdict;
    expect(at(0.15)).toBe("go");
    expect(at(0.12)).toBe("marginal");
    expect(at(0.09)).toBe("no-go");
  });
});

describe("fullVerdict", () => {
  it("is No-go when a standards test fails, whatever the margin", () => {
    const r = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [t("Frontage", "fail")], checklist: complete });
    expect(r).toEqual({ verdict: "no-go", label: "No-go", reasons: ["Fails: Frontage"] });
  });

  it("is No-go with a checklist Issue", () => {
    const r = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: passing, checklist: { total: 25, done: 25, issues: 2 } });
    expect(r.verdict).toBe("no-go");
    expect(r.reasons).toEqual(["2 checklist item(s) marked Issue"]);
  });

  it("is Marginal with an unresolved test", () => {
    const r = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [t("Permissibility", "unresolved")], checklist: complete });
    expect(r).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Unresolved: Permissibility"] });
  });

  it("is Marginal with an incomplete checklist", () => {
    const r = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: passing, checklist: { total: 25, done: 20, issues: 0 } });
    expect(r.verdict).toBe("marginal");
    expect(r.reasons).toEqual(["5 of 25 checklist items not yet reviewed"]);
  });

  it("is Go when everything passes", () => {
    expect(fullVerdict({ marginOnCost: 0.25, targetPct: 20, tests: passing, checklist: complete })).toEqual({
      verdict: "go",
      label: "Go",
      reasons: [],
    });
  });
});

describe("quickVerdict", () => {
  const gating = [t("Site area", "pass"), t("Frontage", "pass"), t("Permissibility", "pass")];

  it("is No-go when a gating test fails", () => {
    const r = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: [t("Frontage", "fail")], otherChecks: [] });
    expect(r.verdict).toBe("no-go");
  });

  it("is Marginal when permissibility is unresolved", () => {
    const r = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: [t("Permissibility", "unresolved")], otherChecks: [] });
    expect(r.verdict).toBe("marginal");
  });

  it("is Marginal when sale price evidence is unresolved", () => {
    const r = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: gating, otherChecks: [t("Evidence", "unresolved")] });
    expect(r).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Unresolved: Evidence"] });
  });

  it("ignores a failed non-gating check", () => {
    const r = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: gating, otherChecks: [t("Evidence", "fail")] });
    expect(r.verdict).toBe("go");
  });

  it("uses the margin thresholds", () => {
    const q = (moc: number) => quickVerdict({ marginOnCost: moc, targetPct: 20, gatingTests: gating, otherChecks: [] }).verdict;
    expect(q(0.2)).toBe("go");
    expect(q(0.17)).toBe("marginal");
    expect(q(0.14)).toBe("no-go");
  });
});

describe("unconfirmed tests", () => {
  it("are reported as Unconfirmed and make the verdict at best Marginal", () => {
    const u: StandardsTest = { id: "frontage", label: "Frontage ≥ min", status: "unresolved", detail: "", unconfirmed: ["frontage"] };
    const full = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [u], checklist: complete });
    expect(full).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Unconfirmed: Frontage ≥ min"] });
    const quick = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: [u], otherChecks: [] });
    expect(quick.reasons).toEqual(["Unconfirmed: Frontage ≥ min"]);
  });
});

describe("variation sought", () => {
  it("is Marginal at best, with its own reason, on both screens", () => {
    const v: StandardsTest = { id: "frontage", label: "Frontage ≥ min", status: "unresolved", detail: "", variation: "sought" };
    const full = fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [v], checklist: complete });
    expect(full).toEqual({ verdict: "marginal", label: "Marginal", reasons: ["Fails: Frontage ≥ min (variation sought)"] });
    const quick = quickVerdict({ marginOnCost: 0.4, targetPct: 20, gatingTests: [v], otherChecks: [] });
    expect(quick).toMatchObject({ verdict: "marginal", reasons: ["Fails: Frontage ≥ min (variation sought)"] });
  });

  it("a variation that isn't needed doesn't affect the verdict", () => {
    const p: StandardsTest = { id: "height", label: "Height within limit", status: "pass", detail: "", variation: "not-needed" };
    expect(fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [p], checklist: complete }).verdict).toBe("go");
  });
});
