/**
 * Which of a lot's boundaries adjoin a road, and what kind of site that makes
 * it (pathway engine P1). Pure, tested on recorded cadastre geometry.
 *
 * Each boundary is tested at a point 1.5 m outside its middle:
 *   - inside a neighbouring lot            → "lot" (a side or rear neighbour)
 *   - inside a cadastre road corridor      → "road" (named by the corridor)
 *   - neither                              → "other" (reserve, rail, water…)
 * So a short step in a rear boundary between two neighbours is a "lot"
 * boundary, never a corner (council-canterbury-bankstown.md, "How to check").
 *
 * Road boundaries are grouped per road. The primary frontage is the road
 * named in the site's address (else the longest road boundary, with a note).
 * Another road boundary of at least MIN_FRONTAGE_M makes the site a corner
 * (roughly at right angles to the primary) or gives it rear access (roughly
 * parallel): a rear lane when the road network classes it as a service lane.
 * Everything here comes from the cadastre, not a survey: the app shows it as
 * unconfirmed until the user confirms which side is the street.
 */
import { outsidePoint, pointInRings, segments, widthAtSetback, type Pt, type Ring } from "./plane.ts";

export const OUTSIDE_TEST_M = 1.5;
/** A road boundary shorter than this isn't counted as a frontage (e.g. a corner splay or a stray segment). */
export const MIN_FRONTAGE_M = 3;
/** Setbacks the width at the building line is measured at (m). */
export const WIDTH_SETBACKS_M = [3, 4.5, 5.5, 6, 7.5, 9] as const;

/** Road network function codes (NSW Transport Theme RoadSegment.functionhierarchy). */
const LANE_HIERARCHY = 7; // UrbanServiceLane
const MAJOR_HIERARCHY_MAX = 3; // Motorway, PrimaryRoad, ArterialRoad

export type NeighbourLot = { id: string; rings: Ring[] };
export type RoadCorridor = { name: string; rings: Ring[] };
export type RoadLine = { name: string | null; hierarchy: number | null; paths: Ring[] };

export type BoundaryKind = "road" | "lot" | "other";
export type Boundary = { kind: BoundaryKind; lengthM: number; road?: string; neighbour?: string; a: Pt; b: Pt };

export type FrontageRole = "primary" | "corner" | "rear" | "minor";
export type Frontage = { road: string; lengthM: number; role: FrontageRole; lane: boolean; majorRoad: boolean; /** The road network's function class (1 motorway … 6 local, 7 lane); null when no line was matched, absent on older lookups. */ hierarchy?: number | null; a: Pt; b: Pt };

export type SiteType = "mid_block" | "corner" | "rear_lane" | "rear_road" | "no_road";

export const SITE_TYPE_TEXT: Record<SiteType, string> = {
  mid_block: "Mid-block (one street frontage)",
  corner: "Corner (two street frontages)",
  rear_lane: "Street frontage plus a rear lane",
  rear_road: "Street frontage plus a road at the rear",
  no_road: "No road frontage found",
};

export type BoundaryAnalysis = {
  boundaries: Boundary[];
  frontages: Frontage[];
  siteType: SiteType;
  /** Width parallel to the primary frontage at each setback (null when it can't be measured). */
  widths: { setbackM: number; widthM: number | null }[];
  notes: string[];
};

const SUFFIX: Record<string, string> = {
  AVE: "AVENUE", AV: "AVENUE", ST: "STREET", RD: "ROAD", LA: "LANE", LN: "LANE", PDE: "PARADE", CRES: "CRESCENT", CR: "CRESCENT",
  PL: "PLACE", DR: "DRIVE", HWY: "HIGHWAY", CL: "CLOSE", CT: "COURT", TCE: "TERRACE", GR: "GROVE", BVD: "BOULEVARD", BLVD: "BOULEVARD",
  CCT: "CIRCUIT", ESP: "ESPLANADE", WY: "WAY", SQ: "SQUARE", PKWY: "PARKWAY", HTS: "HEIGHTS", RDGE: "RIDGE", AL: "ALLEY",
};

/** "Prince Edward Ave" → "PRINCE EDWARD AVENUE". */
export function roadKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIX[w] ?? w)
    .join(" ");
}

const isLaneName = (name: string) => /\b(LANE|ALLEY)$/.test(roadKey(name));

function distToPath(p: Pt, path: Ring): number {
  let d = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    d = Math.min(d, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return d;
}

/** The road centreline for a frontage: the same-named road within 40 m, else any road within 25 m. */
function nearestLine(p: Pt, road: string, lines: readonly RoadLine[]): RoadLine | null {
  const key = roadKey(road);
  const scored = lines.map((l) => ({ l, d: Math.min(...l.paths.map((path) => distToPath(p, path))) }));
  const pick = (xs: typeof scored, max: number) => xs.filter((x) => x.d <= max).sort((a, b) => a.d - b.d)[0]?.l ?? null;
  return pick(scored.filter((x) => x.l.name && roadKey(x.l.name) === key), 40) ?? pick(scored, 25);
}

/** Joins neighbouring boundaries with the same kind and road or neighbour. */
function group(bs: Boundary[]): Boundary[] {
  const same = (x: Boundary, y: Boundary) => x.kind === y.kind && x.road === y.road && x.neighbour === y.neighbour;
  const out: Boundary[] = [];
  for (const b of bs) {
    const last = out[out.length - 1];
    if (last && same(last, b)) out[out.length - 1] = { ...last, lengthM: last.lengthM + b.lengthM, b: b.b };
    else out.push({ ...b });
  }
  if (out.length > 1 && same(out[0], out[out.length - 1])) {
    const last = out.pop()!;
    out[0] = { ...out[0], lengthM: out[0].lengthM + last.lengthM, a: last.a };
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function analyseBoundaries(input: {
  ring: Ring;
  neighbours: readonly NeighbourLot[];
  corridors: readonly RoadCorridor[];
  roads: readonly RoadLine[];
  /** The matched address, e.g. "43 PRINCE EDWARD AVENUE EARLWOOD" (picks the primary street). */
  address: string | null;
}): BoundaryAnalysis {
  const notes: string[] = [];
  const raw: Boundary[] = segments(input.ring)
    .filter((s) => s.lengthM > 0.01)
    .map((s) => {
      const p = outsidePoint(s, OUTSIDE_TEST_M);
      const lot = input.neighbours.find((n) => pointInRings(p, n.rings));
      if (lot) return { kind: "lot", lengthM: s.lengthM, neighbour: lot.id, a: s.a, b: s.b };
      const road = input.corridors.find((c) => pointInRings(p, c.rings));
      if (road) return { kind: "road", lengthM: s.lengthM, road: road.name, a: s.a, b: s.b };
      return { kind: "other", lengthM: s.lengthM, a: s.a, b: s.b };
    });
  const boundaries = group(raw).map((b) => ({ ...b, lengthM: round2(b.lengthM) }));

  // Road frontages, one per road (a road can touch the lot in more than one place: keep the longest).
  const byRoad = new Map<string, Boundary>();
  for (const b of boundaries) if (b.kind === "road" && b.road && (byRoad.get(b.road)?.lengthM ?? 0) < b.lengthM) byRoad.set(b.road, b);
  const roads = [...byRoad.values()];
  const addr = input.address ? ` ${roadKey(input.address)} ` : "";
  const named = roads.filter((r) => addr.includes(` ${roadKey(r.road!)} `));
  const longest = (xs: Boundary[]) => xs.reduce<Boundary | null>((m, x) => (!m || x.lengthM > m.lengthM ? x : m), null);
  let primary = longest(named);
  if (!primary && roads.length) {
    primary = longest(roads);
    notes.push(`The address doesn't name a road the lot adjoins, so ${primary!.road} (the longest road boundary) is taken as the street. Confirm which side is the street.`);
  }

  const dir = (b: Boundary): Pt => {
    const dx = b.b[0] - b.a[0];
    const dy = b.b[1] - b.a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  const frontages: Frontage[] = roads.map((r) => {
    const line = nearestLine(outsidePoint({ a: r.a, b: r.b, lengthM: Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) || 1 }, 6), r.road!, input.roads);
    const lane = isLaneName(r.road!) || line?.hierarchy === LANE_HIERARCHY;
    const majorRoad = line?.hierarchy != null && line.hierarchy <= MAJOR_HIERARCHY_MAX;
    let role: FrontageRole;
    if (r === primary) role = "primary";
    else if (r.lengthM < MIN_FRONTAGE_M || !primary) role = "minor";
    else {
      const [ux, uy] = dir(primary);
      const [vx, vy] = dir(r);
      role = Math.abs(ux * vx + uy * vy) >= Math.SQRT1_2 ? "rear" : "corner";
    }
    return { road: r.road!, lengthM: r.lengthM, role, lane, majorRoad, hierarchy: line?.hierarchy ?? null, a: r.a, b: r.b };
  });
  for (const f of frontages.filter((x) => x.role === "minor")) notes.push(`A ${f.lengthM} m boundary touches ${f.road}: too short to count as a frontage.`);

  const siteType: SiteType = !primary
    ? "no_road"
    : frontages.some((f) => f.role === "corner")
      ? "corner"
      : frontages.some((f) => f.role === "rear" && f.lane)
        ? "rear_lane"
        : frontages.some((f) => f.role === "rear")
          ? "rear_road"
          : "mid_block";
  if (boundaries.some((b) => b.kind === "other")) notes.push("Part of the boundary adjoins land that is neither a lot nor a road (e.g. a reserve or rail corridor). Check the deposited plan.");

  const widths = WIDTH_SETBACKS_M.map((setbackM) => {
    const w = primary ? widthAtSetback(input.ring, { a: primary.a, b: primary.b }, setbackM) : null;
    return { setbackM, widthM: w === null ? null : round2(w) };
  });
  return { boundaries, frontages, siteType, widths, notes };
}
