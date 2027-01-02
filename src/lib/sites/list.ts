/**
 * The Sites list as a pipeline (Package A3): rows from what's saved, filters,
 * counts and sorting. Pure, tested. Nothing here calculates a feasibility.
 */
import { adoptedOf } from "./adopted.ts";
import { readArchive, type Archive } from "./archive.ts";
import { devTypeLabel } from "./labels.ts";
import { readListBlock } from "./list-block.ts";
import { verdictFor } from "./results.ts";
import { openHref } from "./routes.ts";
import { SITE_STATUSES, STAGE_LINE, type SiteStatus } from "./stages.ts";
import type { Json, SiteBundle } from "./types.ts";

export type ListSummary = {
  verdict: string | null;
  incomplete: boolean;
  marginOnCost: number | null;
  maxOffer: number | null;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const VERDICTS = ["go", "marginal", "no-go"];

/** A scenario's saved figures, from `results->status` and `results->summary` only. */
export function listSummary(row: { mode?: unknown; status?: unknown; summary?: unknown } | null): ListSummary {
  const incomplete = row?.status === "incomplete";
  const s = row?.summary;
  if (!row || !s || typeof s !== "object" || Array.isArray(s)) return { verdict: null, incomplete, marginOnCost: null, maxOffer: null };
  const x = s as Record<string, unknown>;
  const v = verdictFor({ verdictQuick: x.verdictQuick as never, verdictFull: x.verdictFull as never }, row.mode === "full" ? "full" : "quick");
  return { verdict: typeof v === "string" && VERDICTS.includes(v) ? v : null, incomplete, marginOnCost: num(x.marginOnCost), maxOffer: num(x.residualLandValue) };
}

export type SiteListRow = {
  id: string;
  created_by?: string;
  name: string;
  address: string | null;
  site_area_m2: number | null;
  council: string | null;
  status: string;
  updated_at: string;
  active_scenario_id: string | null;
  pathway_decision: Json;
  not_proceeding: Json;
};

export type ScenarioListRow = {
  id: string;
  dev_type: string;
  dev_pathway: string | null;
  mode: string;
  status: unknown;
  summary: unknown;
  computedAt: unknown;
  list: unknown;
};

export type PathwayCell = { mark: "Adopted" | "Recommended" | "Too close to call" | null; text: string };

export type PipelineRow = ListSummary & {
  id: string;
  name: string;
  address: string | null;
  area: number | null;
  stage: string;
  href: string;
  /** The rule pack covering the site, else the council on the site. */
  council: string | null;
  packed: boolean;
  /** Null: not worked out yet, or not shown to this person. */
  pathway: PathwayCell | null;
  toResolve: number | null;
  updated: string;
  /** The verdict, margin and max offer no longer match the inputs. */
  resultsOld: boolean;
  /** The count and recommendation no longer match, so they aren't shown. "open": this person refreshes them by opening the site; "owner": its owner or an Admin does. */
  listOld: "open" | "owner" | null;
  /** Who created it; null when the members couldn't be read. */
  createdBy: string | null;
  archive: Archive | null;
};

const later = (a: string, b: unknown) => (typeof b === "string" && Date.parse(b) > Date.parse(a) ? b : a);

/**
 * One row. Viewers can't read research, so their own overview lists fewer
 * items: `viewer` leaves the count and a recommendation out (an adopted
 * pathway still shows).
 */
export function pipelineRow(site: SiteListRow, scenario: ScenarioListRow | null, current: { results: boolean; list: boolean } | null, viewer: boolean, mayEdit = true, createdBy: string | null = null): PipelineRow {
  const summary = listSummary(scenario);
  const block = readListBlock(scenario?.list);
  const old = !!scenario && !viewer && (scenario.list ?? null) !== null && (!block || current?.list === false);
  const adopted = adoptedOf({ site, scenario } as unknown as Pick<SiteBundle, "site" | "scenario">);
  const pathway: PathwayCell | null = adopted
    ? { mark: "Adopted", text: adopted.label }
    : scenario && scenario.dev_type !== "duplex"
      ? { mark: null, text: devTypeLabel(scenario.dev_type) }
      : viewer || !block || old
        ? null
        : block.pathway
          ? { mark: block.pathway.close ? "Too close to call" : "Recommended", text: block.pathway.label }
          : { mark: null, text: block.held ? "No recommendation yet" : "None recommended" };
  const saved = summary.verdict !== null || summary.incomplete || summary.marginOnCost !== null;
  return {
    ...summary,
    id: site.id,
    name: site.name,
    address: site.address && site.address !== site.name ? site.address : null,
    area: site.site_area_m2,
    stage: site.status,
    href: openHref(site.id),
    council: block?.pack ?? site.council,
    packed: !!block?.pack,
    pathway,
    toResolve: viewer || old ? null : (block?.toResolve ?? null),
    // Costs and sales live in other rows: saving them recalculates, which is the later date.
    updated: later(site.updated_at, scenario?.computedAt),
    resultsOld: saved && current?.results === false,
    createdBy,
    listOld: old ? (mayEdit ? "open" : "owner") : null,
    archive: site.status === "not_proceeding" ? readArchive(site.not_proceeding) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Filters and sorting                                                  */
/* ------------------------------------------------------------------ */

export const ACTIVE_STAGES: readonly SiteStatus[] = ["screening", "full", "prior_to_offer", "offer"];
export type StageFilter = "active" | SiteStatus;

export const SORT_KEYS = ["site", "council", "stage", "pathway", "verdict", "margin", "offer", "resolve", "updated"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type Dir = "asc" | "desc";
export type ListQuery = { stage: StageFilter; sort: SortKey; dir: Dir };

export const DEFAULT_SORT: { sort: SortKey; dir: Dir } = { sort: "stage", dir: "desc" };
/** A column's first click: text from A, the best verdict first, numbers and dates from the top. */
const FIRST_DIR: Record<SortKey, Dir> = { site: "asc", council: "asc", stage: "desc", pathway: "asc", verdict: "asc", margin: "desc", offer: "desc", resolve: "desc", updated: "desc" };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The URL's filter and sort; anything unknown falls back to active sites in the default order. */
export function parseListQuery(params: Params): ListQuery {
  const stage = one(params.stage);
  const sort = one(params.sort);
  const dir = one(params.dir);
  const key = (SORT_KEYS as readonly string[]).includes(sort ?? "") ? (sort as SortKey) : DEFAULT_SORT.sort;
  return {
    stage: (SITE_STATUSES as readonly string[]).includes(stage ?? "") ? (stage as SiteStatus) : "active",
    sort: key,
    dir: dir === "asc" || dir === "desc" ? dir : FIRST_DIR[key],
  };
}

/** The list's address for a filter and sort; defaults are left out. */
export function listHref(q: ListQuery): string {
  const p = new URLSearchParams();
  if (q.stage !== "active") p.set("stage", q.stage);
  if (q.sort !== DEFAULT_SORT.sort || q.dir !== DEFAULT_SORT.dir) {
    p.set("sort", q.sort);
    if (q.dir !== FIRST_DIR[q.sort]) p.set("dir", q.dir);
  }
  const s = p.toString();
  return s ? `/?${s}` : "/";
}

/** A header's link: its first direction, or the other way when it's already the sort. */
export function sortHref(q: ListQuery, key: SortKey): string {
  return listHref({ ...q, sort: key, dir: q.sort === key ? (q.dir === "asc" ? "desc" : "asc") : FIRST_DIR[key] });
}

export function stageCounts(sites: readonly { status: string }[]): Record<StageFilter, number> {
  const out = Object.fromEntries(["active", ...SITE_STATUSES].map((k) => [k, 0])) as Record<StageFilter, number>;
  for (const { status } of sites) {
    if (status in out) out[status as SiteStatus] += 1;
    if ((ACTIVE_STAGES as readonly string[]).includes(status)) out.active += 1;
  }
  return out;
}

export function inFilter(status: string, filter: StageFilter): boolean {
  return filter === "active" ? (ACTIVE_STAGES as readonly string[]).includes(status) : status === filter;
}

const valueOf: Record<SortKey, (r: PipelineRow) => string | number | null> = {
  site: (r) => r.name,
  council: (r) => r.council,
  stage: (r) => STAGE_LINE.indexOf(r.stage as SiteStatus),
  pathway: (r) => r.pathway?.text ?? null,
  verdict: (r) => (r.verdict ? VERDICTS.indexOf(r.verdict) : null),
  margin: (r) => r.marginOnCost,
  offer: (r) => r.maxOffer,
  resolve: (r) => r.toResolve,
  updated: (r) => Date.parse(r.updated),
};

/** Blanks go last either way; ties go to the most recently updated. */
export function sortRows(rows: readonly PipelineRow[], sort: SortKey, dir: Dir): PipelineRow[] {
  const get = valueOf[sort];
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [get(a), get(b)];
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
    } else {
      const c = typeof x === "string" ? x.localeCompare(y as string, "en-AU", { numeric: true, sensitivity: "base" }) : x - (y as number);
      if (c) return c * sign;
    }
    return Date.parse(b.updated) - Date.parse(a.updated) || a.name.localeCompare(b.name, "en-AU");
  });
}
