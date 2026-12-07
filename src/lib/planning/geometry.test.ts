import { describe, expect, it } from "vitest";
import { ringsAreaM2 } from "./geometry";

// Metres per degree near Sydney (lat −33.9) on WGS84.
const LAT = -33.9;
const mPerDegLat = 110_934;
const mPerDegLng = 92_428;

function square(sideM: number, lng = 151.1, lat = LAT): number[][] {
  const dx = sideM / mPerDegLng;
  const dy = sideM / mPerDegLat;
  // Clockwise, as ArcGIS draws outer rings.
  return [[lng, lat], [lng, lat + dy], [lng + dx, lat + dy], [lng + dx, lat], [lng, lat]];
}

describe("ringsAreaM2", () => {
  it("measures a 25 m square to within 0.5%", () => {
    const a = ringsAreaM2([square(25)])!;
    expect(Math.abs(a - 625) / 625).toBeLessThan(0.005);
  });
  it("subtracts a hole drawn the other way", () => {
    const hole = square(5, 151.10001, LAT + 0.00001).reverse();
    const a = ringsAreaM2([square(25), hole])!;
    expect(Math.abs(a - 600) / 600).toBeLessThan(0.005);
  });
  it("is null for a degenerate shape", () => {
    expect(ringsAreaM2([])).toBeNull();
    expect(ringsAreaM2([[[151, -33], [151, -33]]])).toBeNull();
  });
});
