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
import { envelopeQueryUrl, MGA56, pointQueryUrl, queryFeatures, whereQueryUrl, type Feature, type FetchFn, type Point } from "./arcgis.ts";
import { analyseBoundaries, type BoundaryAnalysis, type RoadLine } from "./boundaries.ts";
import { type LayerResult } from "./interpret.ts";
import { ADDRESS_LAYER, ATTRIBUTION, LAYERS, LOT_LAYER, PROPERTY_LAYER, ROAD_CORRIDOR_LAYER, ROAD_LINE_LAYER, STATION_LAYER, TOWN_CENTRES_LAYER } from "./layers.ts";
import { screenLmr, STATION_REACH_M, WALK_M, type LmrScreen } from "./lmr.ts";
import { suburbAt } from "../research/suburbs.ts";
import { areaM2, envelope, mainRing, roundRings, type Pt, type Ring } from "./plane.ts";

export type Step<T> = { status: "found" | "not found" | "failed"; url: string; error?: string } & T;

/** The lot's boundaries in MGA metres and what adjoins each (pathway engine P1). */
export type SiteStep = Step<{ analysis: BoundaryAnalysis | null; urls: string[] }>;
/** The low and mid-rise housing straight-line screen (pathway engine P1). */
export type LmrStep = Step<{ screen: LmrScreen | null; urls: string[] }>;

export type PlanningLookup = {
  /** 1: Phase 5a. 2: pathway engine P1 (MGA boundary, site step, LMR step, Local Provisions layer). 3: LEP map areas and rule-pack values (P2). */
  schema: 3;
  checkedAt: string;
  /** What was searched for. */
  query: string;
  address: Step<{ matched: string | null; point: Point | null; candidates: string[] }>;
  lot: Step<{ lotDp: string | null }> | null;
  /** The property boundary (all its lots), area computed from MGA geometry. */
  property: Step<{ propid: number | null; areaM2: number | null; lotCount: number | null; rings?: Pt[][] }> | null;
  site: SiteStep | null;
  lmr: LmrStep | null;
  /** From the NSW suburb boundaries (D5d): contributions plans go by suburb. Absent before D5d, or when it couldn't be read. */
  suburb?: string;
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
    schema: 3,
    checkedAt: (opts.now ?? new Date()).toISOString(),
    query: address,
    address: await geocode(fetchFn, address, q),
    lot: null,
    property: null,
    site: null,
    lmr: null,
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
    // MGA geometry: the area is computed here, never taken from the layer's Shape__Area (Web Mercator, ~45% high in Sydney).
    const url = pointQueryUrl(PROPERTY_LAYER, p, "propid,valnetlotcount", { returnGeometry: true, outSR: MGA56 });
    try {
      // The layer can return the same property more than once (same id and boundary): one property, not several.
      const all = await queryFeatures(fetchFn, url, q);
      const f = [...new Map(all.map((x, i) => [typeof x.attributes.propid === "number" ? x.attributes.propid : `#${i}`, x])).values()];
      if (f.length !== 1) return { status: "not found", url, propid: null, areaM2: null, lotCount: null, error: f.length ? "More than one property at this point" : undefined };
      const a = f[0].attributes;
      const rings = f[0].geometry?.rings ? roundRings(f[0].geometry.rings) : null;
      const area = rings ? areaM2(rings) : null;
      return {
        status: "found",
        url,
        propid: typeof a.propid === "number" ? a.propid : null,
        lotCount: typeof a.valnetlotcount === "number" ? a.valnetlotcount : null,
        areaM2: area === null ? null : Math.round(area),
        ...(rings ? { rings } : {}),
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

  const [lot, property, suburb, ...layers] = await pool<unknown>([lotTask, propertyTask, () => suburbAt(fetchFn, p, q), ...layerTasks], opts.concurrency ?? 4);
  if (typeof suburb === "string") result.suburb = suburb;
  result.lot = lot as PlanningLookup["lot"];
  result.property = property as PlanningLookup["property"];
  result.layers = layers as LayerResult[];

  const rings = result.property?.rings;
  const ring = rings ? mainRing(rings) : null;
  if (rings && ring) {
    const excluded = result.layers.find((l) => l.key === "lmrExclusion");
    const [site, lmr] = await pool<unknown>(
      [
        () => siteStep(fetchFn, rings, ring, result.address.matched, q, opts.concurrency ?? 4),
        () => lmrStep(fetchFn, rings, !excluded || excluded.status === "failed" ? null : excluded.status === "found", q),
      ],
      2,
    );
    result.site = site as SiteStep;
    result.lmr = lmr as LmrStep;
  }
  return result;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const ringsOf = (f: Feature): Ring[] => roundRings(f.geometry?.rings ?? []);

/** "14//DP13843" → "Lot 14 DP 13843". */
export function lotIdText(id: unknown): string {
  const [lot = "", sec = "", plan = ""] = text(id).split("/");
  const p = plan.replace(/^([A-Z]+)\s*(\d+)$/, "$1 $2");
  return [lot && `Lot ${lot}`, sec && `Sec ${sec}`, p].filter(Boolean).join(" ") || "a neighbouring lot";
}

async function siteStep(fetchFn: FetchFn, rings: Pt[][], ring: Ring, address: string | null, q: QueryOpts, concurrency: number): Promise<SiteStep> {
  const near = envelope(rings, 3);
  const lotsUrl = envelopeQueryUrl(LOT_LAYER, near, "lotidstring");
  const corridorsUrl = envelopeQueryUrl(ROAD_CORRIDOR_LAYER, near, "roadnamelabel");
  const roadsUrl = envelopeQueryUrl(ROAD_LINE_LAYER, envelope(rings, 40), "roadnamebase,roadnametype,functionhierarchy");
  const urls = [lotsUrl, corridorsUrl, roadsUrl];
  const get = (url: string) => async () => {
    try {
      return await queryFeatures(fetchFn, url, q);
    } catch (e) {
      return e instanceof Error ? e : new Error("failed");
    }
  };
  const [lots, corridors, roads] = await pool([get(lotsUrl), get(corridorsUrl), get(roadsUrl)], concurrency);
  const failed = [lots, corridors].find((x): x is Error => x instanceof Error);
  if (failed) return { status: "failed", url: lotsUrl, urls, analysis: null, error: failed.message };
  const roadLines: RoadLine[] =
    roads instanceof Error
      ? []
      : roads.map((f) => ({
          name: [text(f.attributes.roadnamebase), text(f.attributes.roadnametype)].filter(Boolean).join(" ") || null,
          hierarchy: typeof f.attributes.functionhierarchy === "number" ? f.attributes.functionhierarchy : null,
          paths: roundRings(f.geometry?.paths ?? []),
        }));
  const analysis = analyseBoundaries({
    ring,
    neighbours: (lots as Feature[]).map((f) => ({ id: lotIdText(f.attributes.lotidstring), rings: ringsOf(f) })),
    corridors: (corridors as Feature[]).map((f) => ({ name: text(f.attributes.roadnamelabel) || "an unnamed road", rings: ringsOf(f) })),
    roads: roadLines,
    address,
  });
  if (roads instanceof Error) analysis.notes.push("The road network didn't load, so rear lanes and major roads weren't checked. Look up again.");
  return { status: analysis.frontages.length ? "found" : "not found", url: lotsUrl, urls, analysis };
}

async function lmrStep(fetchFn: FetchFn, rings: Pt[][], excluded: boolean | null, q: QueryOpts): Promise<LmrStep> {
  const stationsUrl = envelopeQueryUrl(STATION_LAYER, envelope(rings, STATION_REACH_M), "generalname");
  const centresUrl = envelopeQueryUrl(TOWN_CENTRES_LAYER, envelope(rings, WALK_M), "LABEL", { maxAllowableOffset: 1 });
  const read = async (url: string) => {
    try {
      return await queryFeatures(fetchFn, url, q);
    } catch {
      return null;
    }
  };
  const [stations, centres] = await Promise.all([read(stationsUrl), read(centresUrl)]);
  const screen = screenLmr({
    site: rings,
    stations: stations?.flatMap((f) => (typeof f.geometry?.x === "number" && typeof f.geometry?.y === "number" ? [{ name: text(f.attributes.generalname), point: [f.geometry.x, f.geometry.y] as Pt }] : [])) ?? null,
    townCentres: centres?.map((f) => ({ label: text(f.attributes.LABEL), rings: ringsOf(f) })) ?? null,
    excluded,
  });
  return { status: screen.state === "unread" ? "failed" : "found", url: centresUrl, urls: [stationsUrl, centresUrl], screen };
}
