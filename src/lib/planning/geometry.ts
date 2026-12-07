/**
 * Area of a lot or property boundary from its longitude/latitude rings. Pure,
 * tested.
 *
 * Coordinates are projected onto a plane tangent to the WGS84 ellipsoid at
 * the polygon's mean latitude (meridional and prime-vertical radii), then the
 * shoelace formula is applied. For lot-sized polygons the error is far below
 * a square metre. ArcGIS draws outer rings clockwise and holes anticlockwise,
 * so adding the signed ring areas subtracts the holes.
 *
 * This is a calculated area, not a surveyed one: the app shows it as such.
 */

const A = 6378137;
const E2 = 0.00669437999014;
const RAD = Math.PI / 180;

export function ringsAreaM2(rings: readonly (readonly (readonly number[])[])[]): number | null {
  const pts = rings.flat();
  if (pts.length < 3) return null;
  const lat0 = (pts.reduce((s, p) => s + p[1], 0) / pts.length) * RAD;
  const lng0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat0d = lat0 / RAD;
  const sin = Math.sin(lat0);
  const w = 1 - E2 * sin * sin;
  const m = (A * (1 - E2)) / Math.pow(w, 1.5);
  const n = A / Math.sqrt(w);
  const kx = n * Math.cos(lat0) * RAD;
  const ky = m * RAD;
  let total = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let s = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      const ax = (x1 - lng0) * kx;
      const ay = (y1 - lat0d) * ky;
      const bx = (x2 - lng0) * kx;
      const by = (y2 - lat0d) * ky;
      s += ax * by - bx * ay;
    }
    total += s / 2;
  }
  const area = Math.abs(total);
  return Number.isFinite(area) && area > 0 ? area : null;
}
