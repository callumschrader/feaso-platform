/**
 * Plane geometry in MGA zone 56 (EPSG:28356) metres, for lot boundaries read
 * from the NSW cadastre with outSR=28356 (pathway engine P1). Pure, tested.
 *
 * The cadastre's own Shape__Area is in Web Mercator and overstates a Sydney
 * lot's area by ~45%, so areas are always computed here from the geometry.
 * MGA grid areas differ from ground areas by under 0.01% in Sydney.
 */

export type Pt = readonly [number, number];
export type Ring = readonly Pt[];

/** Signed area of one ring: negative when drawn clockwise (ArcGIS outer rings). */
export function signedArea(ring: Ring): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** Area of a polygon (outer rings clockwise, holes anticlockwise, as ArcGIS draws them). Null for a degenerate shape. */
export function areaM2(rings: readonly Ring[]): number | null {
  const total = Math.abs(rings.reduce((s, r) => s + (r.length >= 3 ? signedArea(r) : 0), 0));
  return Number.isFinite(total) && total > 0 ? total : null;
}

/** The outer ring with the largest area (the lot itself; other rings are holes or detached parts). */
export function mainRing(rings: readonly Ring[]): Ring | null {
  let best: Ring | null = null;
  let bestA = 0;
  for (const r of rings) {
    const a = r.length >= 3 ? Math.abs(signedArea(r)) : 0;
    if (a > bestA) {
      best = r;
      bestA = a;
    }
  }
  return best;
}

/** The ring's vertices without the closing repeat, drawn clockwise. */
export function clockwise(ring: Ring): Pt[] {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : [...ring];
  return signedArea(pts) > 0 ? pts.reverse() : pts;
}

export type Segment = { a: Pt; b: Pt; lengthM: number };

export function segments(ring: Ring): Segment[] {
  const pts = clockwise(ring);
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return { a, b, lengthM: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
}

/** A point `d` metres outside the middle of a clockwise segment (outside is to the left of travel). */
export function outsidePoint(s: Segment, d: number): Pt {
  const dx = (s.b[0] - s.a[0]) / s.lengthM;
  const dy = (s.b[1] - s.a[1]) / s.lengthM;
  return [(s.a[0] + s.b[0]) / 2 - dy * d, (s.a[1] + s.b[1]) / 2 + dx * d];
}

export function pointInRings(p: Pt, rings: readonly Ring[]): boolean {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Straight-line distance from a point to a polygon (0 inside it). */
export function distanceToRings(p: Pt, rings: readonly Ring[]): number {
  if (pointInRings(p, rings)) return 0;
  let d = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) d = Math.min(d, pointToSegment(p, r[i], r[(i + 1) % r.length]));
  return d;
}

/** Straight-line distance between two polygons (0 if they touch or overlap). */
export function distanceBetween(a: readonly Ring[], b: readonly Ring[]): number {
  let d = Infinity;
  for (const r of a) for (const p of r) d = Math.min(d, distanceToRings(p, b));
  for (const r of b) for (const p of r) d = Math.min(d, distanceToRings(p, a));
  return d;
}

/**
 * The lot's width along a line parallel to the front boundary, `setbackM`
 * metres inside it (the width "at the building line"). `front` runs along the
 * front boundary in the ring's clockwise direction, so the lot is to its right.
 * Sums the parts of the line inside the lot; null when the line misses it.
 */
export function widthAtSetback(ring: Ring, front: { a: Pt; b: Pt }, setbackM: number): number | null {
  const len = Math.hypot(front.b[0] - front.a[0], front.b[1] - front.a[1]);
  if (!len) return null;
  const u: Pt = [(front.b[0] - front.a[0]) / len, (front.b[1] - front.a[1]) / len];
  const n: Pt = [u[1], -u[0]]; // right of travel = into the lot for a clockwise ring
  const local = clockwise(ring).map((p): Pt => {
    const rx = p[0] - front.a[0];
    const ry = p[1] - front.a[1];
    return [rx * u[0] + ry * u[1], rx * n[0] + ry * n[1]];
  });
  const xs: number[] = [];
  for (let i = 0; i < local.length; i++) {
    const [s1, h1] = local[i];
    const [s2, h2] = local[(i + 1) % local.length];
    if (h1 > setbackM !== h2 > setbackM) xs.push(s1 + ((setbackM - h1) * (s2 - s1)) / (h2 - h1));
  }
  if (xs.length < 2) return null;
  xs.sort((p, q) => p - q);
  let w = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) w += xs[i + 1] - xs[i];
  return w > 0 ? w : null;
}

/** Rounds coordinates to the centimetre (keeps stored runs and request URLs small and stable). */
export function roundRings(rings: readonly (readonly (readonly number[])[])[]): Pt[][] {
  return rings.map((r) => r.map((p): Pt => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]));
}

/** The bounding box of some rings, grown by `padM` on every side. */
export function envelope(rings: readonly Ring[], padM = 0): { xmin: number; ymin: number; xmax: number; ymax: number } {
  const pts = rings.flat();
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { xmin: Math.min(...xs) - padM, ymin: Math.min(...ys) - padM, xmax: Math.max(...xs) + padM, ymax: Math.max(...ys) + padM };
}
