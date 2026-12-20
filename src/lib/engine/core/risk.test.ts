import { describe, expect, it } from "vitest";
import { runFeasibility } from "../index.ts";
import { analyse } from "./analyse.ts";
import { calc } from "./calc.ts";
import { CHECKLIST_ITEMS, summariseChecklist, type ChecklistEntry, type Checks } from "./checklist.ts";
import { allowanceOf, defaultPhase, defaultSeverity, ISSUE_HINTS, riskAllowances, riskTotals, withRisk, withRiskMonths } from "./risk.ts";
import { earlwood } from "./test-inputs.ts";
import { EngineInputError } from "./validate.ts";
import { fullVerdict } from "./verdict.ts";

const ACID = "Acid sulfate soils";
const FLOOD = "Flood planning area";
const allow = (x: Partial<ChecklistEntry> = {}): ChecklistEntry => ({ s: "Issue", n: "Management plan", sev: "allow", cost: 40000, months: 2, phase: "construction", ...x });
const TWO: Checks = { [ACID]: allow(), [FLOOD]: allow({ n: "Raised floor", cost: 15000, months: 1, phase: "approval" }) };
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe("defaults", () => {
  it("heritage and title start as deal-breaker, the other 23 as allow for it", () => {
    expect(CHECKLIST_ITEMS.filter((i) => defaultSeverity(i) === "stop")).toEqual(["Heritage item or conservation area", "Title search and deposited plan"]);
  });
  it("acid sulfate, contamination and geotech start in construction, the rest in approval", () => {
    expect(CHECKLIST_ITEMS.filter((i) => defaultPhase(i) === "construction")).toEqual([ACID, "Contamination (previous uses)", "Slope, fill or geotech issues"]);
  });
  it("every hint is for a real item", () => {
    for (const i of Object.keys(ISSUE_HINTS)) expect(CHECKLIST_ITEMS).toContain(i);
  });
});

describe("allowanceOf", () => {
  it("reads a complete allowance; cost or months alone is enough", () => {
    expect(allowanceOf(ACID, allow())).toEqual({ item: ACID, note: "Management plan", cost: 40000, months: 2, phase: "construction", firm: false });
    expect(allowanceOf(ACID, allow({ cost: null, firm: true }))).toMatchObject({ cost: 0, months: 2, firm: true });
    expect(allowanceOf(ACID, allow({ months: undefined, phase: undefined }))).toMatchObject({ cost: 40000, months: 0, phase: "construction" });
  });
  it.each([
    ["no choice (an older Issue)", { sev: undefined }],
    ["a deal-breaker", { sev: "stop" }],
    ["another status", { s: "Needs review" }],
    ["no note", { n: " " }],
    ["neither cost nor months", { cost: 0, months: 0 }],
    ["a negative cost", { cost: -1 }],
    ["a cost that isn't a number", { cost: "40000" as never }],
    ["part months", { months: 1.5 }],
    ["too many months", { months: 25 }],
    ["an unknown phase", { phase: "sales" }],
  ])("isn't one with %s", (_n, x) => expect(allowanceOf(ACID, allow(x))).toBeNull());
});

describe("the checklist's verdict", () => {
  const verdict = (checks: Checks) => {
    const all = Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i, { s: "Clear / complies" }]));
    return fullVerdict({ marginOnCost: 0.4, targetPct: 20, tests: [], checklist: summariseChecklist({ ...all, ...checks }) });
  };
  it("an allowance never forces No-go or holds the verdict down", () => expect(verdict(TWO)).toMatchObject({ verdict: "go", reasons: [] }));
  it("a deal-breaker forces No-go and gives its reason", () => {
    expect(verdict({ [FLOOD]: { s: "Issue", sev: "stop", n: "Floodway" } })).toMatchObject({ verdict: "no-go", reasons: ["Deal-breaker: Flood planning area (Floodway)"] });
  });
  it("an Issue from before the two choices reads exactly as it did", () => {
    expect(summariseChecklist({ [FLOOD]: { s: "Issue", n: "x" } })).toEqual({ total: 25, done: 1, issues: 1 });
    expect(verdict({ [FLOOD]: { s: "Issue", n: "x" } })).toMatchObject({ verdict: "no-go", reasons: ["1 checklist item(s) marked Issue"] });
  });
  it("an incomplete allowance counts as a deal-breaker, never as no cost", () => {
    expect(verdict({ [ACID]: allow({ cost: 0, months: 0 }) })).toMatchObject({ verdict: "no-go", reasons: ["Allowance not complete: Acid sulfate soils"] });
  });
});

describe("allowances in the model", () => {
  const base = analyse(earlwood());
  const a = analyse(withRisk(earlwood(), TWO));

  it("matches the independent worked example (docs/worked-examples/risk-allowances.mjs)", () => {
    expect(a.months).toBe(18);
    const want = { holding: 33750, preFinanceCost: 3892403.96, debt: 2724682.77, financeTotal: 269929.76, totalDevelopmentCost: 4162333.72, profit: 708757.19, residualLandValueAtTarget: 2004614.53 };
    for (const [k, v] of Object.entries(want)) expect(Math.abs((a as unknown as Record<string, number>)[k] - v), k).toBeLessThan(0.01);
    expect(a.marginOnCost).toBeCloseTo(0.170279, 6);
  });
  it("is a line of its own: construction, contingency and levies don't move", () => {
    expect(a.risk).toEqual({ cost: 55000, approvalCost: 15000, constructionCost: 40000, approvalMonths: 1, constructionMonths: 2 });
    for (const k of ["hardCosts", "softCosts", "contingency", "hbcf", "lsl", "buildNet"] as const) expect(a[k]).toBe(base[k]);
  });
  it("several allowances add up, per phase", () => {
    expect(riskTotals(riskAllowances({ ...TWO, "Contamination (previous uses)": allow({ cost: 5000, months: 3 }) }))).toEqual({ approvalCost: 15000, constructionCost: 45000, approvalMonths: 1, constructionMonths: 5 });
  });
  it("months lengthen their own phase, and each cost falls in it", () => {
    expect(withRiskMonths(withRisk(earlwood(), TWO))).toMatchObject({ mApprove: 4, mBuild: 12, mSell: 2 });
    const land = a.landCost, hold = 22500 / 12;
    expect(a.projectCashFlow).toHaveLength(19);
    expect(a.projectCashFlow[0]).toBeCloseTo(-land, 6);
    expect(a.projectCashFlow[1]).toBeCloseTo(-((a.softCosts + 15000) / 4 + hold), 6);
    expect(a.projectCashFlow[5]).toBeCloseTo(-((a.hardCosts + 40000) / 12 + hold), 6);
    expect(sum(a.projectCashFlow)).toBeCloseTo(a.netRevenue - a.preFinanceCost, 4);
  });
  it("the phase matters: the same allowance costs more finance in approval, when the money is out longer", () => {
    const of = (phase: string) => calc(withRisk(earlwood(), { [ACID]: allow({ phase, months: 0 }) }));
    expect(of("approval").financeTotal).toBeGreaterThan(of("construction").financeTotal);
    expect(of("approval").preFinanceCost).toBe(of("construction").preFinanceCost);
  });
  it("works with the S-curve and staged sales", () => {
    const s = calc(withRisk(earlwood({ salesTiming: "staged" }), TWO), {}, { drawMethod: "sCurve" });
    expect(s.projectCashFlow).toHaveLength(19);
    expect(sum(s.projectCashFlow)).toBeCloseTo(s.netRevenue - s.preFinanceCost, 4);
  });
  it("the build-cost sensitivity doesn't scale it", () => {
    expect(calc(withRisk(earlwood(), TWO), { cf: 1.1 }).risk!.cost).toBe(55000);
  });
  it("without one, nothing changes, not even the keys", () => {
    expect(analyse(withRisk(earlwood(), { [ACID]: { s: "Issue", n: "x" }, [FLOOD]: { s: "Needs review" } }))).toEqual(base);
    expect(base).not.toHaveProperty("risk");
  });
  it("only the checklist can set it, and bad totals are refused", () => {
    const risk = { approvalCost: 1, constructionCost: 0, approvalMonths: 0, constructionMonths: 0 };
    expect(withRisk(earlwood({ risk }), {})).not.toHaveProperty("risk");
    expect(() => analyse(earlwood({ risk: { ...risk, approvalMonths: 1.5 } }))).toThrow(EngineInputError);
    expect(() => analyse(earlwood({ risk: { ...risk, approvalCost: -1 } }))).toThrow(/risk.approvalCost/);
  });
  it("reaches both verdicts' figures through runFeasibility", () => {
    const { dwellings, sold, ...inputs } = earlwood();
    expect([dwellings, sold]).toEqual([2, 2]);
    const site = { siteArea: 619, frontage: 15.24, minLot: 500, minFront: 15, maxFSR: 0.5, maxHt: 8.5, minSub: 250, permit: "Permitted", proposedHeight: 8.5 };
    const r = runFeasibility("duplex", { inputs: { ...inputs, scenario: "Sell both" }, site, checks: TWO });
    expect(r.analysis.profit).toBeCloseTo(a.profit, 6);
    expect(r.quick.reasons).toContain("Margin on cost below the 20% target");
  });
});
