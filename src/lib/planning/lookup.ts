/**
 * The planning lookup (Phase 5a, research-brief §1): geocode the address,
 * read the lot and property from the NSW cadastre, then query every planning
 * and hazard layer at the address point. Free, public services, no keys.
 *
 * The fetch function is passed in: the app passes the global fetch, tests a
 * replay of recorded responses. A layer that can't be read is recorded as
 * "failed" and the rest carry on, so one bad layer never loses the others.
 */
import { likeClause, readable, searchText } from "./address.ts";
import { pointQueryUrl, queryFeatures, whereQueryUrl, type FetchFn, type Point } from "./arcgis.ts";
import { ringsAreaM2 } from "./geometry.ts";
import { type LayerResult } from "./interpret.ts";
import { ADDRESS_LAYER, ATTRIBUTION, LAYERS, LOT_LAYER, PROPERTY_LAYER } from "./layers.ts";

export type Step<T> = { status: "found" | "not found" | "failed"; url: string; error?: string } & T;

export type PlanningLookup = {
  schema: 1;
  checkedAt: string;
  /** What was searched for. */
  query: string;
  address: Step<{ matched: string | null; point: Point | null; candidates: string[] }>;
  lot: Step<{ lotDp: string | null }> | null;
  property: Step<{ propid: number | null; areaM2: number | null; lotCount: number | null }> | null;
  layers: LayerResult[];
  attribution: string[];
};

export type AddressMatch = { address: string; label: string; point: Point };

export type QueryOpts = { attempts?: number; backoffMs?: number; timeoutMs?: number };

const errorText = (e: unknown) => (e instanceof Error ? e.message : "failed");

function toMatch(f: { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number } }): AddressMatch | null {
  const address = typeof f.attributes.address === "string" ? f.attributes.address : "";
  const x = f.geometry?.x;
  const y = f.geometry?.y;
  if (!address || typeof x !== "number" || typeof y !== "number") return null;
  return { address, label: readable(address), point: { lng: x, lat: y } };
}

/** Address suggestions for New site (address points starting with what was typed). */
export async function searchAddresses(fetchFn: FetchFn, input: string, limit = 8, q: QueryOpts = {}): Promise<AddressMatch[]> {
  const text = searchText(input);
  if (!text) return [];
  const url = whereQueryUrl(ADDRESS_LAYER, likeClause("address", text), "address", { returnGeometry: true, limit, orderBy: "address" });
  const features = await queryFeatures(fetchFn, url, { attempts: 2, ...q });
  const seen = new Set<string>();
  return features.map(toMatch).filter((m): m is AddressMatch => !!m && !seen.has(m.address) && !!seen.add(m.address));
}

/** "Lot 15 DP 13843", "Lot 1 Sec 2 DP 1234", "Lot 3 SP 5678". */
export function lotDpText(a: Record<string, unknown>): string | null {
  const lot = typeof a.lotnumber === "string" || typeof a.lotnumber === "number" ? String(a.lotnumber).trim() : "";
  const sec = typeof a.sectionnumber === "string" || typeof a.sectionnumber === "number" ? String(a.sectionnumber).trim() : "";
  const plan = typeof a.planlabel === "string" ? a.planlabel.trim().replace(/^([A-Z]+)\s*(\d+)$/, "$1 $2") : "";
  if (!lot || !plan) return null;
  return [`Lot ${lot}`, sec ? `Sec ${sec}` : "", plan].filter(Boolean).join(" ");
}

async function geocode(fetchFn: FetchFn, input: string, q: QueryOpts): Promise<PlanningLookup["address"]> {
  const text = searchText(input);
  const url = whereQueryUrl(ADDRESS_LAYER, likeClause("address", text), "address", { returnGeometry: true, limit: 10, orderBy: "address" });
  try {
    const matches = (await queryFeatures(fetchFn, url, q)).map(toMatch).filter((m): m is AddressMatch => !!m);
    const exact = matches.find((m) => m.address === text);
    const unique = [...new Map(matches.map((m) => [m.address, m])).values()];
    const pick = exact ?? (unique.length === 1 ? unique[0] : null);
    if (pick) return { status: "found", url, matched: pick.address, point: pick.point, candidates: [] };
    return {
      status: "not found",
      url,
      matched: null,
      point: null,
      candidates: unique.slice(0, 5).map((m) => m.label),
      error: unique.length ? "More than one address matches. Choose one, with its suburb." : "No NSW address point matches this address.",
    };
  } catch (e) {
    return { status: "failed", url, matched: null, point: null, candidates: [], error: errorText(e) };
  }
}

/** Runs tasks with at most `limit` at a time, keeping their order. */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

export async function lookUpPlanning(fetchFn: FetchFn, address: string, opts: { now?: Date; concurrency?: number } & QueryOpts = {}): Promise<PlanningLookup> {
  const q: QueryOpts = { attempts: opts.attempts, backoffMs: opts.backoffMs, timeoutMs: opts.timeoutMs };
  const result: PlanningLookup = {
    schema: 1,
    checkedAt: (opts.now ?? new Date()).toISOString(),
    query: address,
    address: await geocode(fetchFn, address, q),
    lot: null,
    property: null,
    layers: [],
    attribution: [...ATTRIBUTION],
  };
  const p = result.address.point;
  if (!p) return result;

  const lotTask = async (): Promise<NonNullable<PlanningLookup["lot"]>> => {
    const url = pointQueryUrl(LOT_LAYER, p, "lotnumber,sectionnumber,planlabel");
    try {
      const f = await queryFeatures(fetchFn, url, q);
      const lots = [...new Set(f.map((x) => lotDpText(x.attributes)).filter((s): s is string => !!s))];
      return lots.length ? { status: "found", url, lotDp: lots.join(", ") } : { status: "not found", url, lotDp: null };
    } catch (e) {
      return { status: "failed", url, lotDp: null, error: errorText(e) };
    }
  };
  const propertyTask = async (): Promise<NonNullable<PlanningLookup["property"]>> => {
    const url = pointQueryUrl(PROPERTY_LAYER, p, "propid,valnetlotcount", { returnGeometry: true });
    try {
      const f = await queryFeatures(fetchFn, url, q);
      if (f.length !== 1) return { status: "not found", url, propid: null, areaM2: null, lotCount: null, error: f.length ? "More than one property at this point" : undefined };
      const a = f[0].attributes;
      const rings = f[0].geometry?.rings;
      const area = rings ? ringsAreaM2(rings) : null;
      return {
        status: "found",
        url,
        propid: typeof a.propid === "number" ? a.propid : null,
        lotCount: typeof a.valnetlotcount === "number" ? a.valnetlotcount : null,
        areaM2: area === null ? null : Math.round(area),
      };
    } catch (e) {
      return { status: "failed", url, propid: null, areaM2: null, lotCount: null, error: errorText(e) };
    }
  };
  const layerTasks = LAYERS.map((l) => async (): Promise<LayerResult> => {
    const url = pointQueryUrl(l.url, p, l.outFields, { distanceM: l.distanceM });
    try {
      const f = await queryFeatures(fetchFn, url, q);
      return { key: l.key, label: l.label, status: f.length ? "found" : "not found", features: f.map((x) => x.attributes), url };
    } catch (e) {
      return { key: l.key, label: l.label, status: "failed", features: [], url, error: errorText(e) };
    }
  });

  const [lot, property, ...layers] = await pool<unknown>([lotTask, propertyTask, ...layerTasks], opts.concurrency ?? 4);
  result.lot = lot as PlanningLookup["lot"];
  result.property = property as PlanningLookup["property"];
  result.layers = layers as LayerResult[];
  return result;
}
