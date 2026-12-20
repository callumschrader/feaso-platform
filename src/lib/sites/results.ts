/**
 * What is stored in scenarios.results, and how it's read back (pure, tested).
 *
 * Results are calculated on the server and stored on save (and by the
 * recalc:results script). Viewers always see the stored results: RLS hides
 * licensed sales from them, so a fresh calculation could differ.
 */
import { ENGINE_VERSION, getModule, runFeasibility, type Analysis, type StandardsTest, type VerdictResult } from "../engine/index.ts";
import { EngineInputError } from "../engine/core/validate.ts";
import { analyse } from "../engine/core/analyse.ts";
import { withRisk } from "../engine/core/risk.ts";
import { devTypeOf } from "./dev-types.ts";
import { buildEngineRequest, type EngineRequest } from "./engine-request.ts";
import type { ListBlock } from "./list-block.ts";
import type { SiteBundle } from "./types.ts";

export const RESULTS_SCHEMA = 1;

/** JSON turns NaN/Infinity into null, so stored numbers may be null (e.g. an IRR with no answer). */
export type Num = number | null;

export type ResultsSummary = {
  verdictQuick: VerdictResult["verdict"] | null;
  verdictFull: VerdictResult["verdict"] | null;
  profit: Num;
  marginOnCost: Num;
  marginOnRevenue: Num;
  projectIRR: Num;
  equityIRR: Num;
  residualLandValue: Num;
  landHeadroom: Num;
  breakEvenPrice: Num;
  equity: Num;
  totalDevelopmentCost: Num;
  grossRevenue: Num;
  targetPct: number;
};

/** Every number may be null after the JSON round trip. */
export type NullNumbers<T> = T extends number
  ? Num
  : T extends (infer U)[]
    ? NullNumbers<U>[]
    : T extends object
      ? { [K in keyof T]: NullNumbers<T[K]> }
      : T;

export type StoredAnalysis = NullNumbers<Analysis>;

export type StoredResults = {
  schema: typeof RESULTS_SCHEMA;
  engineVersion: string;
  computedAt: string;
  requestHash: string;
  /** "incomplete" when inputs or site values are missing or invalid. */
  status: "ok" | "incomplete";
  issues: string[];
  unconfirmed: string[];
  summary: ResultsSummary | null;
  quick: VerdictResult | null;
  full: VerdictResult | null;
  standards: StandardsTest[] | null;
  quickChecks: StandardsTest[] | null;
  analysis: StoredAnalysis | null;
  /** For the Sites list (A3); see list-block.ts. Missing until the site is next saved or backfilled. */
  list?: ListBlock;
};

const FRIENDLY: Record<string, string> = {
  purchase: "Purchase price",
  buildRate: "Build rate",
  gfaEach: "GFA per dwelling",
  scenario: "Exit strategy",
  "site.siteArea": "Site area",
  "site.frontage": "Frontage",
  "site.minLot": "Min lot size",
  "site.minFront": "Min frontage",
  "site.maxFSR": "Max FSR",
  "site.maxHt": "Max height",
  "site.minSub": "Min subdivision lot",
  "site.permit": "Permissibility",
  "site.proposedHeight": "Proposed height",
  "site.sitePerDwelling": "Min site area per dwelling",
  "site.title": "Title (choose it on the Product tab)",
  dwellings: "Dwellings",
  keep: "Dwellings kept",
  salesTiming: "Sales timing",
};

/** "site.maxHt: missing" → "Max height: missing". */
export function friendlyIssue(issue: string): string {
  const i = issue.indexOf(":");
  if (i < 0) return issue;
  const key = issue.slice(0, i);
  return FRIENDLY[key] ? `${FRIENDLY[key]}${issue.slice(i)}` : issue;
}

/** Stable JSON (sorted keys) so equal requests hash equally. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** cyrb53: small, fast, non-cryptographic hash. Only used to spot stale results. */
export function hash53(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function requestHash(req: EngineRequest): string {
  return hash53(canonicalJson({ engineVersion: ENGINE_VERSION, req }));
}

/** Replaces NaN/Infinity with null (what JSON would do), keeping the shape. */
export function jsonSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "number" && !Number.isFinite(x) ? null : x))) as T;
}

const fin = (x: number): Num => (Number.isFinite(x) ? x : null);

function summarise(a: Analysis, targetPct: number, quick: VerdictResult | null, full: VerdictResult | null): ResultsSummary {
  return {
    verdictQuick: quick?.verdict ?? null,
    verdictFull: full?.verdict ?? null,
    profit: fin(a.profit),
    marginOnCost: fin(a.marginOnCost),
    marginOnRevenue: fin(a.marginOnRevenue),
    projectIRR: fin(a.projectIRR),
    equityIRR: fin(a.equityIRR),
    residualLandValue: fin(a.residualLandValueAtTarget),
    landHeadroom: fin(a.landHeadroom),
    breakEvenPrice: fin(a.breakEvenPricePerDwelling),
    equity: fin(a.equity),
    totalDevelopmentCost: fin(a.totalDevelopmentCost),
    grossRevenue: fin(a.grossRevenue),
    targetPct,
  };
}

/**
 * Runs the engine for a site. Never throws for bad data: missing or invalid
 * values give status "incomplete" with the reasons, plus the money figures if
 * the scenario inputs alone are complete.
 */
export function evaluateSite(bundle: SiteBundle, now: Date = new Date()): StoredResults {
  const req = buildEngineRequest(bundle);
  const base: Pick<StoredResults, "schema" | "engineVersion" | "computedAt" | "requestHash" | "unconfirmed"> = {
    schema: RESULTS_SCHEMA,
    engineVersion: ENGINE_VERSION,
    computedAt: now.toISOString(),
    requestHash: requestHash(req),
    unconfirmed: Array.isArray(req.site.unconfirmed) ? (req.site.unconfirmed as string[]) : [],
  };
  const targetPct = req.inputs.target as number;

  const devType = devTypeOf(bundle);
  if (!devType) {
    return { ...base, status: "incomplete", issues: [`Development type "${bundle.scenario?.dev_type}" isn't available yet`], summary: null, quick: null, full: null, standards: null, quickChecks: null, analysis: null };
  }

  try {
    const r = runFeasibility(devType, req);
    return jsonSafe({
      ...base,
      status: "ok" as const,
      issues: [],
      summary: summarise(r.analysis, targetPct, r.quick, r.full),
      quick: r.quick,
      full: r.full,
      standards: r.standards,
      quickChecks: r.quickChecks,
      analysis: r.analysis as unknown as StoredAnalysis,
    });
  } catch (e) {
    if (!(e instanceof EngineInputError)) throw e;
    const issues = e.issues.map(friendlyIssue);
    // The site part failed but the money may still work: show it without a verdict.
    let analysis: Analysis | null = null;
    try {
      analysis = analyse(withRisk(getModule(devType).toCoreInputs(req.inputs), req.checks));
    } catch (inner) {
      if (!(inner instanceof EngineInputError)) throw inner;
    }
    return jsonSafe({
      ...base,
      status: "incomplete" as const,
      issues,
      summary: analysis ? summarise(analysis, targetPct, null, null) : null,
      quick: null,
      full: null,
      standards: null,
      quickChecks: null,
      analysis: analysis as unknown as StoredAnalysis,
    });
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads stored results; null if missing or from an unknown schema. */
export function readStoredResults(results: unknown): StoredResults | null {
  if (!isObj(results) || results.schema !== RESULTS_SCHEMA) return null;
  if (results.status !== "ok" && results.status !== "incomplete") return null;
  if (typeof results.requestHash !== "string" || typeof results.engineVersion !== "string") return null;
  return results as unknown as StoredResults;
}

/** True when the stored results were made by this engine version from this exact request. */
export function isCurrent(stored: StoredResults | null, bundle: SiteBundle): boolean {
  return !!stored && stored.engineVersion === ENGINE_VERSION && stored.requestHash === requestHash(buildEngineRequest(bundle));
}

/** The verdict for the scenario's current view (quick or full). */
export function verdictFor(summary: Pick<ResultsSummary, "verdictQuick" | "verdictFull"> | null, mode: string) {
  if (!summary) return null;
  return mode === "full" ? summary.verdictFull : summary.verdictQuick;
}
