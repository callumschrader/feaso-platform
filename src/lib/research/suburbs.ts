/**
 * Suburbs near a site, nearest first (research improvements part 4): the
 * sales research searches the site's suburb, then these. From the NSW suburb
 * boundaries (public, CC BY 4.0), measured from the site to each suburb's
 * centre. Pure apart from the FetchFn passed in; a failed lookup gives none
 * (the research then works out the neighbours itself).
 */
import { queryFeatures, type FetchFn, type Point } from "../planning/arcgis.ts";
import { SUBURB_LAYER } from "../planning/layers.ts";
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

/** The suburb a point is inside, from the same boundaries; null if they couldn't be read. */
export async function suburbAt(fetchFn: FetchFn, p: Point): Promise<string | null> {
  const u = new URL(suburbQueryUrl(p));
  for (const k of ["distance", "units", "returnCentroid", "outSR"]) u.searchParams.delete(k);
  try {
    const name = (await queryFeatures(fetchFn, u.toString()))[0]?.attributes.suburbname;
    return typeof name === "string" && name.trim() ? suburbName(name.trim()) : null;
  } catch {
    return null;
  }
}
