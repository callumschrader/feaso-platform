/**
 * Suburbs near a site, nearest first (research improvements part 4): the
 * sales research searches the site's suburb, then these. From the NSW suburb
 * boundaries (public, CC BY 4.0), measured from the site to each suburb's
 * centre. Pure apart from the FetchFn passed in; a failed lookup gives none
 * (the research then works out the neighbours itself).
 */
import { queryFeatures, type FetchFn, type Point } from "../planning/arcgis.ts";
import { COUNCIL_LAYER, SUBURB_LAYER } from "../planning/layers.ts";
import { distanceM } from "./comps.ts";

export const SUBURB_RADIUS_M = 2500;
export const MAX_SUBURBS = 6;

/** Suburbs within the radius of the point, with their centres (WGS84). */
export function suburbQueryUrl(p: Point, radiusM = SUBURB_RADIUS_M): string {
  const u = new URL(`${SUBURB_LAYER}/query`);
  u.searchParams.set("geometry", `${p.lng},${p.lat}`);
  u.searchParams.set("geometryType", "esriGeometryPoint");
  u.searchParams.set("inSR", "4326");
  u.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  u.searchParams.set("distance", String(radiusM));
  u.searchParams.set("units", "esriSRUnit_Meter");
  u.searchParams.set("outFields", "suburbname");
  u.searchParams.set("returnGeometry", "false");
  u.searchParams.set("returnCentroid", "true");
  u.searchParams.set("outSR", "4326");
  u.searchParams.set("f", "json");
  return u.toString();
}

/** "HURLSTONE PARK" → "Hurlstone Park". */
export const suburbName = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * The site's suburb (the one its matched address ends with, else the nearest
 * centre) and up to six others, nearest first.
 */
export function rankSuburbs(features: { attributes: Record<string, unknown>; centroid?: { x?: number; y?: number } }[], site: Point, matchedAddress: string | null): { own: string | null; nearby: string[] } {
  const seen = new Set<string>();
  const list = features
    .flatMap((f) => {
      const name = typeof f.attributes.suburbname === "string" ? f.attributes.suburbname.trim().toUpperCase() : "";
      const x = f.centroid?.x;
      const y = f.centroid?.y;
      if (!name || typeof x !== "number" || typeof y !== "number" || seen.has(name)) return [];
      seen.add(name);
      return [{ name, d: distanceM(site, { lng: x, lat: y }) }];
    })
    .sort((a, b) => a.d - b.d);
  const addr = (matchedAddress ?? "").toUpperCase().trim();
  const own = list.filter((s) => addr.endsWith(` ${s.name}`)).sort((a, b) => b.name.length - a.name.length)[0] ?? list[0] ?? null;
  return { own: own ? suburbName(own.name) : null, nearby: list.filter((s) => s !== own).slice(0, MAX_SUBURBS).map((s) => suburbName(s.name)) };
}

export async function nearbySuburbs(fetchFn: FetchFn, site: Point, matchedAddress: string | null): Promise<{ own: string | null; nearby: string[] }> {
  try {
    const features = (await queryFeatures(fetchFn, suburbQueryUrl(site), { attempts: 2, timeoutMs: 8000, backoffMs: 500 })) as unknown as { attributes: Record<string, unknown>; centroid?: { x?: number; y?: number } }[];
    return rankSuburbs(features, site, matchedAddress);
  } catch {
    return { own: null, nearby: [] };
  }
}

/** The suburb a point is inside, from the same boundaries; null if they couldn't be read. Two short tries, so it never holds up a lookup. */
export async function suburbAt(fetchFn: FetchFn, p: Point, q?: Parameters<typeof queryFeatures>[2]): Promise<string | null> {
  const u = new URL(suburbQueryUrl(p));
  for (const k of ["distance", "units", "returnCentroid", "outSR"]) u.searchParams.delete(k);
  try {
    const name = (await queryFeatures(fetchFn, u.toString(), { attempts: q?.attempts ?? 2, timeoutMs: q?.timeoutMs ?? 8000, backoffMs: q?.backoffMs ?? 500 }))[0]?.attributes.suburbname;
    return typeof name === "string" && name.trim() ? suburbName(name.trim()) : null;
  } catch {
    return null;
  }
}

/** "Randwick City Council", "Canterbury-Bankstown, Area 2" → "RANDWICK", "CANTERBURY-BANKSTOWN". */
const lgaKey = (council: string) => council.split(",")[0].replace(/\b(?:city|council|municipal|municipality|shire|of|the|lep|\d{4})\b/gi, " ").replace(/[^A-Za-z\s-]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();

type Ring = number[][];
/** Even-odd over every ring, so a hole is outside. */
export function inRings(p: Point, rings: readonly Ring[]): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [[x, y], [u, v]] = [ring[i], ring[j]];
      if (y > p.lat !== v > p.lat && p.lng < ((u - x) * (p.lat - y)) / (v - y) + x) inside = !inside;
    }
  return inside;
}

/** A council's suburbs (centre inside its boundary), and those beside it; null if the council or its suburbs couldn't be read. */
export async function councilSuburbs(fetchFn: FetchFn, council: string): Promise<{ inside: string[]; near: string[] } | null> {
  const key = lgaKey(council);
  if (key.length < 3) return null;
  const query = (layer: string, params: Record<string, string>) => {
    const u = new URL(`${layer}/query`);
    for (const [k, v] of Object.entries({ outSR: "4326", f: "json", ...params })) u.searchParams.set(k, v);
    return queryFeatures(fetchFn, u.toString(), { attempts: 2, timeoutMs: 15000, backoffMs: 500 });
  };
  try {
    const found = await query(COUNCIL_LAYER, { where: `lganame LIKE '%${key}%'`, outFields: "lganame", returnGeometry: "true", maxAllowableOffset: "0.0005", geometryPrecision: "5" });
    const lga = found.find((f) => f.attributes.lganame === key) ?? (found.length === 1 ? found[0] : null);
    const rings = (lga?.geometry as { rings?: Ring[] } | undefined)?.rings ?? [];
    const points = rings.flat();
    if (!points.length) return null;
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    const rows = (await query(SUBURB_LAYER, { geometry: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].join(","), geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects", outFields: "suburbname", returnGeometry: "false", returnCentroid: "true" })) as unknown as { attributes: Record<string, unknown>; centroid?: { x?: number; y?: number } }[];
    const out = { inside: new Set<string>(), near: new Set<string>() };
    for (const r of rows) {
      const { x, y } = r.centroid ?? {};
      if (typeof r.attributes.suburbname !== "string" || typeof x !== "number" || typeof y !== "number") continue;
      out[inRings({ lng: x, lat: y }, rings) ? "inside" : "near"].add(suburbName(r.attributes.suburbname.trim()));
    }
    return out.inside.size ? { inside: [...out.inside].sort(), near: [...out.near].filter((s) => !out.inside.has(s)).sort() } : null;
  } catch {
    return null;
  }
}
