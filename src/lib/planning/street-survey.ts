/**
 * Street lot survey (Package C2b): the properties along the site's own street,
 * both sides, within ALONG_M of the site, with each one's area and its
 * frontage to that street, read from the NSW cadastre. Council compares
 * proposed lots with a table like this (Inner West, MDCP 2011 Pt 3).
 *
 * `surveyStreet` is pure and tested on recorded geometry; `fetchStreetSurvey`
 * makes the queries (free public services) and is tested with replayFetch.
 *
 * A property counts unless it is a strata or community scheme's parent lot,
 * a battle-axe lot, land that isn't rated (a reserve), or addressed on
 * another street (a corner lot whose side runs along this one): those are listed
 * with the reason, and a person can tick any lot in or out. Areas come from
 * the geometry in MGA 56, never the layer's Shape__Area.
 */
import { envelopeQueryUrl, lineQueryUrl, queryFeatures, type Feature, type FetchFn } from "./arcgis.ts";
import { readable } from "./address.ts";
import { roadKey } from "./boundaries.ts";
import { LOT_LAYER, PROPERTY_LAYER, ROAD_CORRIDOR_LAYER, ROAD_LINE_LAYER } from "./layers.ts";
import { lotIdText } from "./lookup.ts";
import { areaM2, clockwise, envelope, mainRing, outsidePoint, pointInRings, roundRings, segments, widthAtSetback, type Pt, type Ring } from "./plane.ts";

/** How far along the street, each way from the site (owner, 22 Dec 2026). */
export const ALONG_M = 250;
/** At most this many properties, the nearest first (owner, 22 Dec 2026). */
export const MAX_PROPERTIES = 80;
/** Properties are fetched within this distance of the street's centreline. */
export const QUERY_DISTANCE_M = 40;
/** A boundary shorter than this on the street is a corner splay, not a frontage: the property is on another street. */
export const MIN_STREET_FRONTAGE_M = 2;
/** A frontage under this, on a lot that widens to over twice it further back, is a battle-axe handle. */
export const BATTLE_AXE_MAX_FRONTAGE_M = 6;
const OUTSIDE_TEST_M = 1.5;

export type SurveyOrigin = "cadastre" | "user" | "precedent";

export type SurveyLot = {
  /** The Valuer General property id for cadastre rows; a made-up id for added rows. */
  id: string;
  address: string | null;
  lotDp: string | null;
  area: number | null;
  frontage: number | null;
  counts: boolean;
  /** Why it doesn't count, or a note (e.g. "Corner lot"). */
  why: string | null;
  origin: SurveyOrigin;
  /** Straight-line distance from the site's frontage (m); null for added rows. */
  distanceM: number | null;
};

export type SurveyProperty = { id: string; address: string | null; type: number | null; rings: Ring[] };
export type SurveyCorridor = { name: string; rings: Ring[] };
export type SurveyLotParcel = { id: string; lotNumber: string | null; rings: Ring[] };

export type StreetSurvey = { street: string; alongM: number; lots: SurveyLot[]; notes: string[] };

/** Valuer General property types (valnetpropertytype). */
const NONVAL = 1;
const STRATA = 3;
const UNDER_STRATA = 4;

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const average = (ring: Ring): Pt => {
  const pts = clockwise(ring);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
};

/** The longest run of boundary along the named street: its length and ends (clockwise), or null. */
export function streetRun(ring: Ring, street: readonly SurveyCorridor[]): { lengthM: number; a: Pt; b: Pt } | null {
  const segs = segments(ring).filter((s) => s.lengthM > 0.01);
  const on = segs.map((s) => street.some((c) => pointInRings(outsidePoint(s, OUTSIDE_TEST_M), c.rings)));
  if (!on.some(Boolean)) return null;
  // Start just after a boundary that isn't on the street, so a run isn't split at the ring's start.
  const start = on.every(Boolean) ? 0 : (on.findIndex((x) => !x) + 1) % segs.length;
  let best: { lengthM: number; a: Pt; b: Pt } | null = null;
  let run: { lengthM: number; a: Pt; b: Pt } | null = null;
  for (let k = 0; k < segs.length; k++) {
    const i = (start + k) % segs.length;
    if (on[i]) run = run ? { lengthM: run.lengthM + segs[i].lengthM, a: run.a, b: segs[i].b } : { lengthM: segs[i].lengthM, a: segs[i].a, b: segs[i].b };
    else run = null;
    if (run && (!best || run.lengthM > best.lengthM)) best = run;
  }
  return best;
}

/** A battle-axe lot: a narrow handle on the street that widens to more than twice it further back. */
export function isBattleAxe(ring: Ring, front: { lengthM: number; a: Pt; b: Pt }): boolean {
  if (front.lengthM >= BATTLE_AXE_MAX_FRONTAGE_M) return false;
  for (let s = 10; s <= 60; s += 5) {
    const w = widthAtSetback(ring, front, s);
    if (w !== null && w > 2 * front.lengthM) return true;
  }
  return false;
}

/** The parts of the street's centreline near the site, for the property query. */
export function streetPaths(lines: readonly { name: string | null; paths: Ring[] }[], street: string, centre: Pt, alongM = ALONG_M): Pt[][] {
  const key = roadKey(street);
  const reach = alongM + QUERY_DISTANCE_M;
  const near = (p: Pt) => Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= reach;
  const out: Pt[][] = [];
  for (const l of lines) {
    if (!l.name || roadKey(l.name) !== key) continue;
    for (const path of l.paths) {
      let cur: Pt[] = [];
      path.forEach((p, i) => {
        // Keep a vertex that is near, or the neighbour of one that is (so the line reaches the edge of the strip).
        const keep = near(p) || (i > 0 && near(path[i - 1])) || (i + 1 < path.length && near(path[i + 1]));
        if (keep) cur.push(p);
        else if (cur.length) {
          if (cur.length > 1) out.push(cur);
          cur = [];
        }
      });
      if (cur.length > 1) out.push(cur);
    }
  }
  return out.map((p) => simplify(p, 1));
}

/** Douglas–Peucker, to keep the query URL short. */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / len;
    if (d > far) [far, at] = [d, i];
  }
  return far <= tol ? [a, b] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

/**
 * The survey from the fetched features. `site.front` is the site's primary
 * frontage (from the planning lookup); the site's own property isn't listed.
 */
export function surveyStreet(input: {
  street: string;
  site: { rings: Ring[]; front: { a: Pt; b: Pt } };
  properties: readonly SurveyProperty[];
  corridors: readonly SurveyCorridor[];
  parcels: readonly SurveyLotParcel[];
  alongM?: number;
  max?: number;
}): StreetSurvey {
  const alongM = input.alongM ?? ALONG_M;
  const key = roadKey(input.street);
  const street = input.corridors.filter((c) => roadKey(c.name) === key);
  const others = input.corridors.filter((c) => roadKey(c.name) !== key);
  const notes: string[] = [];
  if (!street.length) return { street: input.street, alongM, lots: [], notes: [`The cadastre has no road corridor named ${input.street} here, so the street couldn't be surveyed.`] };
  const siteRing = mainRing(input.site.rings);
  const siteMid = mid(input.site.front.a, input.site.front.b);
  const sitePoint = siteRing ? average(siteRing) : siteMid;

  const seen = new Set<string>();
  const rows: SurveyLot[] = [];
  let strataUnits = 0;
  for (const p of input.properties) {
    const ring = mainRing(p.rings);
    if (!ring) continue;
    if (pointInRings(sitePoint, p.rings) || (siteRing && pointInRings(average(ring), input.site.rings))) continue;
    const area = areaM2(p.rings);
    // Strata units share their scheme's outline: one row per outline.
    const shape = `${Math.round(average(ring)[0])},${Math.round(average(ring)[1])},${Math.round(area ?? 0)}`;
    if (seen.has(shape)) {
      if (p.type === STRATA) strataUnits++;
      continue;
    }
    seen.add(shape);
    const run = streetRun(ring, street);
    if (!run || run.lengthM < MIN_STREET_FRONTAGE_M) continue;
    const distanceM = Math.round(Math.hypot(mid(run.a, run.b)[0] - siteMid[0], mid(run.a, run.b)[1] - siteMid[1]));
    if (distanceM > alongM) continue;
    const inside = input.parcels.filter((l) => pointInRings(average(mainRing(l.rings) ?? l.rings[0] ?? []), p.rings));
    const common = inside.some((l) => l.lotNumber?.toUpperCase() === "CP");
    let why: string | null = null;
    let counts = true;
    if (p.type === STRATA || p.type === UNDER_STRATA) [counts, why] = [false, "Strata scheme (parent lot)"];
    else if (common) [counts, why] = [false, "Community or strata scheme (common property)"];
    else if (p.type === NONVAL) [counts, why] = [false, "Not rated (public land or a reserve)"];
    else if (p.address && !` ${roadKey(p.address)} `.includes(` ${key} `)) [counts, why] = [false, "Addressed on another street"];
    else if (isBattleAxe(ring, run)) [counts, why] = [false, "Battle-axe lot"];
    else if (others.some((c) => (streetRun(ring, [c])?.lengthM ?? 0) >= 3)) why = "Corner lot";
    rows.push({
      id: p.id,
      address: p.address ? readable(p.address) : null,
      lotDp: inside.length === 1 ? inside[0].id : inside.length > 1 ? `${inside.length} lots` : null,
      area: area === null ? null : round(area, 1),
      frontage: round(run.lengthM, 2),
      counts,
      why,
      origin: "cadastre",
      distanceM,
    });
  }
  rows.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0) || (a.address ?? "").localeCompare(b.address ?? ""));
  const max = input.max ?? MAX_PROPERTIES;
  if (rows.length > max) notes.push(`${rows.length} properties found; the nearest ${max} are kept.`);
  if (strataUnits) notes.push(`${strataUnits} strata units share their scheme's outline: listed once.`);
  return { street: input.street, alongM, lots: rows.slice(0, max), notes };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const ringsOf = (f: Feature): Ring[] => roundRings(f.geometry?.rings ?? []);

export type SurveyFetch = { status: "found" | "not found" | "failed"; survey: StreetSurvey | null; urls: string[]; error?: string };

/** Runs the queries, then `surveyStreet`. Free public services; never throws. */
export async function fetchStreetSurvey(
  fetchFn: FetchFn,
  input: { street: string; site: { rings: Ring[]; front: { a: Pt; b: Pt } }; alongM?: number },
  q: { attempts?: number; timeoutMs?: number; backoffMs?: number } = {},
): Promise<SurveyFetch> {
  const alongM = input.alongM ?? ALONG_M;
  const centre = mid(input.site.front.a, input.site.front.b);
  const box = envelope([[centre]], alongM + QUERY_DISTANCE_M);
  const linesUrl = envelopeQueryUrl(ROAD_LINE_LAYER, box, "roadnamebase,roadnametype");
  const urls = [linesUrl];
  try {
    const lines = await queryFeatures(fetchFn, linesUrl, q);
    const paths = streetPaths(
      lines.map((f) => ({ name: [text(f.attributes.roadnamebase), text(f.attributes.roadnametype)].filter(Boolean).join(" ") || null, paths: roundRings(f.geometry?.paths ?? []) })),
      input.street,
      centre,
      alongM,
    );
    if (!paths.length) return { status: "not found", survey: null, urls, error: `The road network has no line named ${input.street} near the site.` };
    const propsUrl = lineQueryUrl(PROPERTY_LAYER, paths, QUERY_DISTANCE_M, "propid,address,valnetpropertytype");
    const corridorsUrl = lineQueryUrl(ROAD_CORRIDOR_LAYER, paths, QUERY_DISTANCE_M, "roadnamelabel");
    const lotsUrl = lineQueryUrl(LOT_LAYER, paths, QUERY_DISTANCE_M, "lotidstring,lotnumber");
    urls.push(propsUrl, corridorsUrl, lotsUrl);
    const [props, corridors, parcels] = await Promise.all([queryFeatures(fetchFn, propsUrl, q), queryFeatures(fetchFn, corridorsUrl, q), queryFeatures(fetchFn, lotsUrl, q)]);
    const survey = surveyStreet({
      street: input.street,
      site: input.site,
      alongM,
      properties: props.map((f) => ({ id: text(f.attributes.propid), address: text(f.attributes.address) || null, type: typeof f.attributes.valnetpropertytype === "number" ? f.attributes.valnetpropertytype : null, rings: ringsOf(f) })),
      corridors: corridors.map((f) => ({ name: text(f.attributes.roadnamelabel), rings: ringsOf(f) })),
      parcels: parcels.map((f) => ({ id: lotIdText(f.attributes.lotidstring), lotNumber: text(f.attributes.lotnumber) || null, rings: ringsOf(f) })),
    });
    return { status: survey.lots.length ? "found" : "not found", survey, urls };
  } catch (e) {
    return { status: "failed", survey: null, urls, error: e instanceof Error ? e.message : "failed" };
  }
}
