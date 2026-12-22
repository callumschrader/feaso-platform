/**
 * ArcGIS REST queries against the public NSW map services (Phase 5a). Pure
 * apart from the fetch function, which is passed in so tests can replay
 * recorded responses. No keys: these services are public.
 *
 * The Planning Portal's gateway returns intermittent 502s and the odd 500, so
 * each request is retried a few times before the layer counts as failed.
 */

export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export type Point = { lng: number; lat: number };

export type Feature = { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number; rings?: number[][][]; paths?: number[][][] } };

/** MGA zone 56 (GDA94), metres: lot geometry is read in this so lengths and areas can be measured directly. */
export const MGA56 = 28356;

export class ServiceError extends Error {}

/** A point-in-polygon query on one layer (WGS84 in; WGS84 out unless `outSR` is given). */
export function pointQueryUrl(layerUrl: string, p: Point, outFields: string, opts: { returnGeometry?: boolean; distanceM?: number; outSR?: number } = {}): string {
  const returnGeometry = opts.returnGeometry ?? false;
  const u = new URL(`${layerUrl}/query`);
  u.searchParams.set("geometry", JSON.stringify({ x: p.lng, y: p.lat, spatialReference: { wkid: 4326 } }));
  u.searchParams.set("geometryType", "esriGeometryPoint");
  u.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  if (opts.distanceM) {
    u.searchParams.set("distance", String(opts.distanceM));
    u.searchParams.set("units", "esriSRUnit_Meter");
  }
  u.searchParams.set("inSR", "4326");
  u.searchParams.set("outSR", String(opts.outSR ?? 4326));
  u.searchParams.set("outFields", outFields);
  u.searchParams.set("returnGeometry", String(returnGeometry));
  u.searchParams.set("f", "json");
  return u.toString();
}

export type Envelope = { xmin: number; ymin: number; xmax: number; ymax: number };

/**
 * Everything on a layer that touches a box in MGA metres, with geometry in
 * MGA. Used around a lot (neighbours, roads, stations, Town Centres): the
 * exact tests are then made locally. Coordinates are rounded to the
 * centimetre so the same lot always gives the same URL (recorded fixtures).
 */
export function envelopeQueryUrl(layerUrl: string, box: Envelope, outFields: string, opts: { maxAllowableOffset?: number } = {}): string {
  const r = (n: number) => Math.round(n * 100) / 100;
  const u = new URL(`${layerUrl}/query`);
  u.searchParams.set("geometry", JSON.stringify({ xmin: r(box.xmin), ymin: r(box.ymin), xmax: r(box.xmax), ymax: r(box.ymax), spatialReference: { wkid: MGA56 } }));
  u.searchParams.set("geometryType", "esriGeometryEnvelope");
  u.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  u.searchParams.set("inSR", String(MGA56));
  u.searchParams.set("outSR", String(MGA56));
  u.searchParams.set("outFields", outFields);
  u.searchParams.set("returnGeometry", "true");
  if (opts.maxAllowableOffset) u.searchParams.set("maxAllowableOffset", String(opts.maxAllowableOffset));
  u.searchParams.set("f", "json");
  return u.toString();
}

/**
 * Everything on a layer within `distanceM` of a line in MGA metres, with
 * geometry in MGA (the street lot survey, C2b). Coordinates are rounded to the
 * centimetre so the same street always gives the same URL (recorded fixtures).
 */
export function lineQueryUrl(layerUrl: string, paths: readonly (readonly (readonly number[])[])[], distanceM: number, outFields: string): string {
  const r = (n: number) => Math.round(n * 100) / 100;
  const u = new URL(`${layerUrl}/query`);
  u.searchParams.set("geometry", JSON.stringify({ paths: paths.map((p) => p.map((q) => [r(q[0]), r(q[1])])), spatialReference: { wkid: MGA56 } }));
  u.searchParams.set("geometryType", "esriGeometryPolyline");
  u.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  u.searchParams.set("distance", String(distanceM));
  u.searchParams.set("units", "esriSRUnit_Meter");
  u.searchParams.set("inSR", String(MGA56));
  u.searchParams.set("outSR", String(MGA56));
  u.searchParams.set("outFields", outFields);
  u.searchParams.set("returnGeometry", "true");
  u.searchParams.set("f", "json");
  return u.toString();
}

/** An attribute query (e.g. address LIKE '…%'). */
export function whereQueryUrl(layerUrl: string, where: string, outFields: string, opts: { returnGeometry?: boolean; limit?: number; orderBy?: string } = {}): string {
  const u = new URL(`${layerUrl}/query`);
  u.searchParams.set("where", where);
  u.searchParams.set("outFields", outFields);
  u.searchParams.set("returnGeometry", String(opts.returnGeometry ?? false));
  u.searchParams.set("outSR", "4326");
  if (opts.limit) u.searchParams.set("resultRecordCount", String(opts.limit));
  if (opts.orderBy) u.searchParams.set("orderByFields", opts.orderBy);
  u.searchParams.set("f", "json");
  return u.toString();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetches a query and returns its features. Retries on network errors, HTTP
 * errors, non-JSON bodies (the gateway's HTML 502 page) and ArcGIS error
 * objects; throws ServiceError after the last attempt.
 */
export async function queryFeatures(
  fetchFn: FetchFn,
  url: string,
  opts: { attempts?: number; timeoutMs?: number; backoffMs?: number } = {},
): Promise<Feature[]> {
  const attempts = opts.attempts ?? 4;
  let last = "no response";
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep((opts.backoffMs ?? 800) * i);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 15000);
    try {
      const res = await fetchFn(url, { signal: ctl.signal });
      const body = await res.text();
      if (!res.ok) {
        last = `HTTP ${res.status}`;
        continue;
      }
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        last = "not JSON";
        continue;
      }
      if (!json || typeof json !== "object") {
        last = "unexpected response";
        continue;
      }
      const j = json as { error?: { code?: number; message?: string }; features?: unknown };
      if (j.error) {
        last = `service error ${j.error.code ?? ""}`.trim();
        continue;
      }
      if (!Array.isArray(j.features)) {
        last = "no features list";
        continue;
      }
      return j.features.filter((f): f is Feature => !!f && typeof f === "object" && typeof (f as Feature).attributes === "object");
    } catch (e) {
      last = e instanceof Error && e.name === "AbortError" ? "timed out" : "network error";
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ServiceError(last);
}
