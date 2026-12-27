import { describe, expect, it } from "vitest";
import { closeCalls, rankOptions, unlocks } from "./rank";
import type { PathwayOption, PathwayTest } from "./types";

const opt = (key: string, rlv: number | null, x: Partial<PathwayOption> = {}): PathwayOption => ({
  key,
  label: key,
  pathway: "semi_torrens",
  route: "DA",
  state: "marginal",
  tests: [],
  binding: [],
  rules: { controls: {}, frontageBasis: null, setbackM: null, permission: null, floorFormula: null },
  variation: false,
  gfa: [100, 100],
  months: { approve: 6, subdivision: 0 },
  contributions: 0,
  money: rlv === null ? null : { price: 1, pricePerM2: 1, rlv, priceConfirmed: false, current: null },
  checks: [],
  rankable: true,
  ...x,
});
const near: PathwayTest = { id: "w", label: "Min width", measure: "width", kind: "code", result: "near", detail: "14.45 / 15 m (−3.7%)", margin: -0.037, clause: "", note: null };

describe("rankOptions", () => {
  it("orders by residual land value, never floor area", () => {
    expect(rankOptions([opt("big", 1, { gfa: [300, 300] }), opt("small", 2)])).toEqual(["small", "big"]);
  });
  it("leaves out No-go, not checked, not available, the baseline, and options with no value", () => {
    expect(rankOptions([opt("a", 9, { state: "no-go" }), opt("b", 9, { state: "not-checked" }), opt("c", 9, { state: "not-available" }), opt("d", 9, { rankable: false }), opt("e", null), opt("f", 1)])).toEqual(["f"]);
  });
  it("a variation goes below any option without one within 10%, but not below a distant one", () => {
    expect(rankOptions([opt("v", 100, { variation: true }), opt("close", 90), opt("closer", 95), opt("far", 80)])).toEqual(["closer", "close", "v", "far"]);
    expect(rankOptions([opt("v", 100, { variation: true }), opt("far", 89)])).toEqual(["v", "far"]);
  });
});

describe("closeCalls", () => {
  it("the best option and any within 2% of its RLV", () => {
    const of = (...rlvs: number[]) => {
      const os = rlvs.map((r, i) => opt(`o${i}`, r));
      return closeCalls(os, rankOptions(os));
    };
    expect(of(100, 98, 97.9)).toEqual(["o0", "o1"]);
    expect(of(100, 97.9)).toEqual([]);
    expect(of(-100, -102, -103)).toEqual(["o0", "o1"]);
    expect(of(100)).toEqual([]);
    expect(of()).toEqual([]);
  });
});

describe("unlocks", () => {
  const best = opt("best", 100);
  it("a near miss or an unchecked area that would beat the best option", () => {
    const u = unlocks([best, opt("cdc", 150, { state: "no-go", binding: [near], gfa: [150, 150] }), opt("lmr", 120, { state: "not-checked" })], best);
    expect(u.map((x) => [x.key, x.addsRlv, x.addsGfa])).toEqual([["cdc", 50, 100], ["lmr", 20, 0]]);
    expect(u[0].why).toContain("min width 14.45 / 15 m");
  });
  it("nothing when it wouldn't add value, fails outright, or nothing is ranked", () => {
    const cdc = opt("cdc", 90, { state: "no-go", binding: [near] });
    expect(unlocks([best, cdc, opt("x", 150, { state: "no-go", binding: [{ ...near, result: "fail" }] })], best)).toEqual([]);
    expect(unlocks([cdc], null)).toEqual([]);
  });
});
