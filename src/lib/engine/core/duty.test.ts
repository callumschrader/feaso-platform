import { describe, expect, it } from "vitest";
import { duty } from "./duty.ts";
import { DUTY_TABLES } from "./duty-tables.ts";

const T = "NSW-2026-27";

describe("duty (NSW 2026-27)", () => {
  it.each([
    [18000, 225],
    [38000, 525],
    // Exactly on the threshold the lower bracket applies: 525 + 65,000 × 1.75%.
    [103000, 1662.5],
    [387000, 11602],
    [1290000, 52237],
    [3870000, 194137],
  ])("at the %i threshold", (v, expected) => {
    expect(duty(v, T)).toBeCloseTo(expected, 6);
  });

  it.each([
    [18001, 225 + 0.015],
    [38001, 525 + 0.0175],
    [103001, 1662 + 0.035],
    [387001, 11602 + 0.045],
    [1290001, 52237 + 0.055],
    [3870001, 194137 + 0.07],
  ])("one dollar over the %i threshold uses the higher bracket", (v, expected) => {
    expect(duty(v, T)).toBeCloseTo(expected, 6);
  });

  it("matches the benchmark purchase prices", () => {
    expect(duty(2100000, T)).toBeCloseTo(96787, 6);
    expect(duty(2350000, T)).toBeCloseTo(110537, 6);
  });

  it("applies the premium rate above $3.87m", () => {
    expect(duty(5000000, T)).toBeCloseTo(194137 + 1130000 * 0.07, 6);
  });

  it("never charges less than the $20 minimum", () => {
    expect(duty(0, T)).toBe(20);
    expect(duty(1000, T)).toBe(20);
    expect(duty(1600, T)).toBe(20);
    expect(duty(1601, T)).toBeCloseTo(20.0125, 6);
  });

  it("refuses an unknown table", () => {
    expect(() => duty(100000, "NSW-1999-00")).toThrow(/Unknown duty table/);
  });

  it("has ascending brackets starting at 0 in every table", () => {
    for (const t of Object.values(DUTY_TABLES)) {
      expect(t.brackets[0].over).toBe(0);
      for (let i = 1; i < t.brackets.length; i++) expect(t.brackets[i].over).toBeGreaterThan(t.brackets[i - 1].over);
    }
  });
});
