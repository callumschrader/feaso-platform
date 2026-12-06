import { describe, expect, it } from "vitest";
import { DEFAULT_PROGRAMME, isStandardSplit, splitProgramme, totalMonths } from "./programme";

describe("splitProgramme", () => {
  it("splits 15 months 3 / 10 / 2, as the current tool", () => {
    expect(splitProgramme(15)).toEqual({ approve: 3, build: 10, sell: 2 });
    expect(splitProgramme(15)).toEqual(DEFAULT_PROGRAMME);
  });

  it.each([
    [3, { approve: 1, build: 1, sell: 1 }],
    [12, { approve: 2, build: 8, sell: 2 }],
    [18, { approve: 4, build: 12, sell: 2 }],
    [24, { approve: 5, build: 16, sell: 3 }],
  ])("splits %i months", (t, expected) => {
    expect(splitProgramme(t)).toEqual(expected);
    expect(totalMonths(splitProgramme(t))).toBe(t);
  });

  it("never goes below 3 months and rounds fractions", () => {
    expect(totalMonths(splitProgramme(1))).toBe(3);
    expect(splitProgramme(14.6)).toEqual(splitProgramme(15));
  });
});

describe("isStandardSplit", () => {
  it("recognises the standard split and an override", () => {
    expect(isStandardSplit({ approve: 3, build: 10, sell: 2 })).toBe(true);
    expect(isStandardSplit({ approve: 4, build: 9, sell: 2 })).toBe(false);
  });
});
