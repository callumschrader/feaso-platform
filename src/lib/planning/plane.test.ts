import { describe, expect, it } from "vitest";
import { areaM2, clockwise, distanceBetween, distanceToRings, envelope, mainRing, outsidePoint, pointInRings, roundRings, segments, widthAtSetback, type Pt } from "./plane";

// A 15 × 40 m lot, front boundary along y = 0, drawn clockwise (as ArcGIS).
const LOT: Pt[] = [[0, 0], [0, 40], [15, 40], [15, 0], [0, 0]];

describe("areaM2", () => {
  it("measures a rectangle", () => expect(areaM2([LOT])).toBeCloseTo(600, 6));
  it("subtracts a hole drawn the other way", () => {
    const hole: Pt[] = [[5, 5], [10, 5], [10, 10], [5, 10], [5, 5]];
    expect(areaM2([LOT, hole])).toBeCloseTo(575, 6);
  });
  it("is null for a degenerate shape", () => {
    expect(areaM2([])).toBeNull();
    expect(areaM2([[[0, 0], [1, 1]]])).toBeNull();
  });
});

describe("segments and outsidePoint", () => {
  it("lists the sides clockwise with lengths", () => {
    expect(segments(LOT).map((s) => s.lengthM)).toEqual([40, 15, 40, 15]);
  });
  it("puts the outside point beyond the boundary", () => {
    const front = segments(LOT)[3]; // (15,0) → (0,0)
    const p = outsidePoint(front, 1.5);
    expect(p[0]).toBeCloseTo(7.5, 6);
    expect(p[1]).toBeCloseTo(-1.5, 6);
    expect(pointInRings(p, [LOT])).toBe(false);
  });
  it("treats an anticlockwise ring the same", () => {
    const acw = [...LOT].reverse();
    expect(clockwise(acw)).toHaveLength(4);
    expect(segments(acw).map((s) => s.lengthM).sort()).toEqual([15, 15, 40, 40]);
  });
});

describe("widthAtSetback", () => {
  const front = { a: [15, 0] as Pt, b: [0, 0] as Pt };
  it("is the lot width on a rectangle", () => expect(widthAtSetback(LOT, front, 6)).toBeCloseTo(15, 6));
  it("follows a tapering lot", () => {
    // Front 14 m, rear 20 m over 40 m: 14.9 m at 6 m in.
    const taper: Pt[] = [[0, 0], [-3, 40], [17, 40], [14, 0], [0, 0]];
    expect(widthAtSetback(taper, { a: [14, 0], b: [0, 0] }, 6)).toBeCloseTo(14.9, 6);
  });
  it("is null beyond the lot", () => expect(widthAtSetback(LOT, front, 50)).toBeNull());
});

describe("distances", () => {
  it("is 0 inside and the gap outside", () => {
    expect(distanceToRings([5, 5], [LOT])).toBe(0);
    expect(distanceToRings([5, -10], [LOT])).toBeCloseTo(10, 6);
    expect(distanceToRings([20, 20], [LOT])).toBeCloseTo(5, 6);
  });
  it("measures between polygons", () => {
    const other: Pt[] = [[20, 0], [20, 10], [30, 10], [30, 0], [20, 0]];
    expect(distanceBetween([LOT], [other])).toBeCloseTo(5, 6);
  });
});

describe("helpers", () => {
  it("picks the biggest ring", () => expect(mainRing([[[0, 0], [0, 1], [1, 1], [1, 0]], LOT])).toBe(LOT));
  it("rounds to the centimetre", () => expect(roundRings([[[1.23456, 2.34567]]])).toEqual([[[1.23, 2.35]]]));
  it("grows the envelope", () => expect(envelope([LOT], 2)).toEqual({ xmin: -2, ymin: -2, xmax: 17, ymax: 42 }));
});
