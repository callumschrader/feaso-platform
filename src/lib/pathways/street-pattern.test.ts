import { describe, expect, it } from "vitest";
import { atOrBelow, patternStats, quantile, RELIANCE_MAX, reliesOnOutliers } from "./street-pattern.ts";

describe("street lot pattern", () => {
  it("quantiles interpolate between ranks", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([7], 0.25)).toBe(7);
  });

  it("stats ignore blanks and zeros, and sort", () => {
    expect(patternStats([300, 0, 250, NaN, 280, 260])).toEqual({ count: 4, min: 250, lowerQuartile: 257.5, median: 270 });
    expect(patternStats([])).toBeNull();
  });

  it("relies on outliers when only 1 or 2 surveyed lots are as small (owner, 22 Dec 2026)", () => {
    const street = [200, 210, 280, 290, 300];
    expect(RELIANCE_MAX).toBe(2);
    expect(atOrBelow(205, street)).toBe(1);
    expect(reliesOnOutliers(205, street)).toBe(true);
    expect(reliesOnOutliers(210, street)).toBe(true);
    expect(reliesOnOutliers(280, street)).toBe(false);
    // Below every surveyed lot: the test itself misses, not an outlier question.
    expect(reliesOnOutliers(150, street)).toBe(false);
    expect(reliesOnOutliers(null, street)).toBe(false);
    expect(reliesOnOutliers(205, [])).toBe(false);
  });
});
