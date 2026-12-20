import { describe, expect, it } from "vitest";
import { areaM2, converted, lengthM } from "./units.ts";

describe("old units", () => {
  it("areas: 1 rood 8 perches, acres, hectares, square feet", () => {
    expect(areaM2([{ value: 1, unit: "rood" }, { value: 8, unit: "perch" }])).toBe(1214.1);
    expect(areaM2([{ value: 24, unit: "perch" }])).toBe(607);
    expect(areaM2([{ value: 1, unit: "acre" }])).toBe(4046.9);
    expect(areaM2([{ value: 0.0607, unit: "ha" }])).toBe(607);
    expect(areaM2([{ value: 6534, unit: "sqft" }])).toBe(607);
    expect(areaM2([{ value: 607.1, unit: "m2" }])).toBe(607.1);
  });
  it("lengths: feet and inches, links", () => {
    expect(lengthM([{ value: 50, unit: "ft" }])).toBe(15.24);
    expect(lengthM([{ value: 40, unit: "ft" }, { value: 6, unit: "in" }])).toBe(12.34);
    expect(lengthM([{ value: 75, unit: "link" }])).toBe(15.09);
  });
  it("the wrong kind of unit, or none, gives nothing", () => {
    expect(areaM2([{ value: 15, unit: "m" }])).toBeNull();
    expect(areaM2([{ value: 600, unit: "m2" }, { value: 1, unit: "ft" }])).toBeNull();
    expect(lengthM([])).toBeNull();
  });
  it("knows when a figure was converted", () => {
    expect(converted([{ value: 1, unit: "perch" }])).toBe(true);
    expect(converted([{ value: 1, unit: "m2" }])).toBe(false);
  });
});
