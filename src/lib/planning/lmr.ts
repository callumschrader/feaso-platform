/**
 * Low and mid-rise housing (Housing SEPP Ch 6) straight-line screen
 * (pathway engine P1; state-rules-cdc-and-lmr.md §2). Pure, tested.
 *
 * An LMR area is land within 800 m WALKING distance of a mapped Town Centre or
 * of a public entrance to a Schedule 11 station. A straight line is never
 * longer than the walk, so:
 *   - nothing within reach in a straight line → "outside" (safe to rely on);
 *   - anything within reach → "check": walking distance is needed, so the
 *     user checks the department's LMR viewer and records the result.
 *
 * Stations: only the 59 in Schedule 11 (data/lmr-stations.json, checked
 * against the SEPP on 2 Jan 2027). The department's "station and town centre"
 * entries aren't in it: the Town Centres Map covers them. Located by name in the NSW Features of Interest station layer. That
 * layer has one point per station, not its entrances, so a station counts as
 * within reach up to STATION_REACH_M (800 m plus an allowance for entrances
 * away from the point). Other stations (e.g. Hurlstone Park) don't count.
 */
import LMR_STATIONS from "./data/lmr-stations.json" with { type: "json" };
import { distanceBetween, distanceToRings, type Pt, type Ring } from "./plane.ts";

/** Station layer names (generalname) of the LMR stations. */
export const LMR_STATION_NAMES: ReadonlySet<string> = new Set(LMR_STATIONS.stations.map((s) => s.layerName));
export const LMR_STATION_LIST = { source: LMR_STATIONS.source, retrieved: LMR_STATIONS.retrieved, status: LMR_STATIONS.status } as const;

export const WALK_M = 800;
/** Allowance for a station entrance being away from the station's mapped point. */
export const ENTRANCE_ALLOWANCE_M = 300;
export const STATION_REACH_M = WALK_M + ENTRANCE_ALLOWANCE_M;

export type LmrState = "outside" | "check" | "unread";

export type Station = { name: string; point: Pt };
export type TownCentre = { label: string; rings: Ring[] };

export type LmrScreen = {
  state: LmrState;
  nearestStation: { name: string; distanceM: number } | null;
  townCentre: { label: string; distanceM: number } | null;
  /** In the LMR Exclusion Map (null = not read). */
  excluded: boolean | null;
  note: string;
};

const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

export function screenLmr(input: {
  site: readonly Ring[];
  /** Stations found near the site (any; only LMR stations count); null when the query failed. */
  stations: readonly Station[] | null;
  /** Town Centres found near the site; null when the query failed. */
  townCentres: readonly TownCentre[] | null;
  excluded: boolean | null;
}): LmrScreen {
  const st = input.stations
    ?.filter((s) => LMR_STATION_NAMES.has(s.name))
    .map((s) => ({ name: title(s.name.replace(/\s+(RAILWAY STATION|STATION|LIGHT RAIL STOP|SLR STOP)$/i, "")), distanceM: Math.round(distanceToRings(s.point, input.site)) }))
    .sort((a, b) => a.distanceM - b.distanceM)[0] ?? null;
  const tc = input.townCentres
    ?.map((c) => ({ label: c.label || "Town Centre", distanceM: Math.round(distanceBetween(input.site, c.rings)) }))
    .sort((a, b) => a.distanceM - b.distanceM)[0] ?? null;
  const base = { nearestStation: st, townCentre: tc, excluded: input.excluded };

  if (input.stations === null || input.townCentres === null) {
    return { ...base, state: "unread", note: "The station or Town Centre map didn't load, so the low and mid-rise housing screen couldn't run. Look up again." };
  }
  const stationNear = st && st.distanceM <= STATION_REACH_M;
  const centreNear = tc && tc.distanceM <= WALK_M;
  if (!stationNear && !centreNear) {
    return {
      ...base,
      state: "outside",
      note: `Outside any low and mid-rise housing area: no LMR station within ${STATION_REACH_M.toLocaleString("en-AU")} m and no Town Centre within ${WALK_M} m in a straight line, so none can be within an 800 m walk. (Stations: Schedule 11, checked ${LMR_STATIONS.retrieved}.)`,
    };
  }
  const near = [
    stationNear ? `${st!.name} station (an LMR station) is ${st!.distanceM} m away in a straight line` : "",
    centreNear ? `the ${tc!.label} Town Centre is ${tc!.distanceM} m away` : "",
  ].filter(Boolean);
  return {
    ...base,
    state: "check",
    note: `Couldn't check: walking distance needed. ${near.join(" and ").replace(/^./, (c) => c.toUpperCase())}. Check the department's low and mid-rise housing viewer and record the result.${input.excluded ? " The site is also in the LMR Exclusion Map." : ""}`,
  };
}
