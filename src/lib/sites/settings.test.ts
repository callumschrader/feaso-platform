import { describe, expect, it } from "vitest";
import { targetMarginPct } from "./engine-request";
import { parseTargetMargin, TARGET_MAX, TARGET_MIN, withTargetMargin } from "./settings";

describe("parseTargetMargin", () => {
  it("accepts 5 to 50 in steps of 0.5, with or without a % sign", () => {
    expect(parseTargetMargin("20")).toEqual({ ok: true, value: 20 });
    expect(parseTargetMargin(" 18.5% ")).toEqual({ ok: true, value: 18.5 });
    expect(parseTargetMargin(TARGET_MIN)).toEqual({ ok: true, value: 5 });
    expect(parseTargetMargin(String(TARGET_MAX))).toEqual({ ok: true, value: 50 });
  });

  it("refuses values outside the range, off the step, or not numbers", () => {
    expect(parseTargetMargin("4.5")).toEqual({ ok: false, error: "Target margin: must be between 5% and 50%" });
    expect(parseTargetMargin("50.5")).toEqual({ ok: false, error: "Target margin: must be between 5% and 50%" });
    expect(parseTargetMargin("18.25")).toEqual({ ok: false, error: "Target margin: use steps of 0.5%" });
    for (const bad of ["", "abc", null, undefined, Number.NaN, Infinity, {}, "1e400"]) {
      expect(parseTargetMargin(bad).ok).toBe(false);
    }
  });
});

describe("withTargetMargin", () => {
  it("replaces only targetMarginPct and keeps every other default", () => {
    const defaults = { targetMarginPct: 20, buildRate: 3200, dutyTable: "nsw-2025" };
    const next = withTargetMargin(defaults, 18.5);
    expect(next).toEqual({ targetMarginPct: 18.5, buildRate: 3200, dutyTable: "nsw-2025" });
    expect(defaults.targetMarginPct).toBe(20);
    expect(targetMarginPct(next)).toBe(18.5);
  });

  it("starts from empty defaults when none are set", () => {
    expect(withTargetMargin({}, 22)).toEqual({ targetMarginPct: 22 });
    expect(withTargetMargin(null, 22)).toEqual({ targetMarginPct: 22 });
  });
});

describe("withTargetMargin per development type", () => {
  it("sets the townhouse target under targetMarginByType, keeping everything else", () => {
    const d = { targetMarginPct: 20, marketing: 25000, targetMarginByType: { other: 1 } };
    expect(withTargetMargin(d, 22.5, "townhouses")).toEqual({ targetMarginPct: 20, marketing: 25000, targetMarginByType: { other: 1, townhouses: 22.5 } });
    expect(withTargetMargin(null, 18, "townhouses")).toEqual({ targetMarginByType: { townhouses: 18 } });
  });

  it("sets the general (duplex) target as before", () => {
    expect(withTargetMargin({ targetMarginByType: { townhouses: 22 } }, 19)).toEqual({ targetMarginByType: { townhouses: 22 }, targetMarginPct: 19 });
  });
});
