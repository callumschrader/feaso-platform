/**
 * Whether the site's width can be relied on (owner, 2 Jan 2027): an area and
 * frontage that give an unlikely depth, or a frontage more than 20% from what
 * the map measures. Two dwellings side by side aren't ranked until it's
 * settled: corrected, or confirmed from a deposited plan or survey. Pure, tested.
 */
import { AUTHORITY_RANK, columnAuthority, readFacts } from "./facts.ts";
import type { SiteBundle, SiteRow } from "./types.ts";

/** The To resolve item. Shown on the Quick screen, and blocks the full feasibility gate, where it can be settled. */
export const WIDTH_ITEM = "flags:width";
export const WIDTH_GAP = 0.2;
/** Metres. An ordinary lot is between these; a townhouse site can be deeper. */
export const DEPTH = { min: 20, max: 80, maxTownhouses: 150 } as const;
/** Where the map's width is compared: the building line. */
const AT_M = 4.5;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const n = (v: number) => v.toLocaleString("en-AU", { maximumFractionDigits: 2 });

type Site = Pick<SiteRow, "facts" | "site_area_m2" | "site_area_source" | "site_area_accepted" | "frontage_m" | "frontage_source" | "frontage_accepted">;

/** What the map measures: the main street frontage, and the width at the building line. */
function mapped(site: Site): { what: string; m: number }[] {
  const f = readFacts(site.facts);
  const roads = Array.isArray(f.frontages?.value) ? f.frontages.value : [];
  const primary = num(roads.find((r) => isObj(r) && r.role === "primary") && (roads.find((r) => isObj(r) && r.role === "primary") as Record<string, unknown>).lengthM);
  const line = (Array.isArray(f.widthAtBuildingLine?.value) ? f.widthAtBuildingLine.value : [])
    .flatMap((w) => (isObj(w) && num(w.widthM) && typeof w.setbackM === "number" ? [{ at: w.setbackM, m: num(w.widthM)! }] : []))
    .sort((a, b) => Math.abs(a.at - AT_M) - Math.abs(b.at - AT_M))[0];
  return [...(primary ? [{ what: "street frontage", m: primary }] : []), ...(line ? [{ what: "width at the building line", m: line.m }] : [])];
}

/** What's wrong with the width, in words, or null. */
export function widthProblem(bundle: Pick<SiteBundle, "site" | "scenario">): string | null {
  const s: Site = bundle.site;
  const frontage = num(s.frontage_m);
  if (!frontage) return null;
  const surveyed = (key: "siteArea" | "frontage", accepted: boolean | null) => accepted !== false && AUTHORITY_RANK[columnAuthority(s, key) ?? "map"] >= AUTHORITY_RANK.plan;
  const widthKnown = surveyed("frontage", s.frontage_accepted);
  const out: string[] = [];
  const area = num(s.site_area_m2);
  const depth = area && area / frontage;
  const max = bundle.scenario?.dev_type === "townhouses" ? DEPTH.maxTownhouses : DEPTH.max;
  if (depth && (depth < DEPTH.min || depth > max) && !(widthKnown && surveyed("siteArea", s.site_area_accepted))) out.push(`${n(area!)} m² over a ${n(frontage)} m frontage makes the site only ${n(Math.round(depth * 10) / 10)} m deep`.replace("only ", depth < DEPTH.min ? "only " : ""));
  const far = widthKnown ? [] : mapped(s).filter((m) => Math.abs(frontage - m.m) / m.m > WIDTH_GAP + 1e-9);
  if (far.length) out.push(`the site has ${n(frontage)} m, and the map measures ${far.map((m) => `${n(m.m)} m (${m.what})`).join(" and ")}`);
  return out.length ? `the site's width looks wrong: ${out.join("; ")}` : null;
}
