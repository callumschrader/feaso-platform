/**
 * Recalculates and stores scenarios.results for every site in an organisation
 * (used by scripts/recalc-results.mts with a secret-key client; tested against
 * staging). Only results that are missing or out of date are written, and a
 * write is skipped if the scenario changed after it was read.
 *
 * The Sites list's block (A3) is refreshed too. With `listOnly` nothing else
 * is touched: results that are out of date stay exactly as they are, and a
 * site with no saved results is skipped.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sydneyDay } from "../rules/label.ts";
import { listBlock, listBlockCurrent, readListBlock, resultsToStore } from "./list-block.ts";
import { loadSiteBundle } from "./load.ts";
import { canonicalJson, evaluateSite, isCurrent, readStoredResults, verdictFor, type StoredResults } from "./results.ts";

/** "list": the figures are current (or left alone); only the Sites list's block is written. */
export type RecalcAction = "new" | "updated" | "list" | "unchanged" | "skipped";

export type RecalcRow = {
  siteId: string;
  siteName: string;
  scenarioId: string | null;
  action: RecalcAction;
  reason?: string;
  status?: StoredResults["status"];
  verdict?: string | null;
  profit?: number | null;
  marginOnCost?: number | null;
  maxOffer?: number | null;
  toResolve?: number | null;
  recommended?: string | null;
};

export type RecalcPlan = {
  rows: RecalcRow[];
  writes: { scenarioId: string; seenUpdatedAt: string; results: StoredResults }[];
};

/** Every saved value except the list block: equal before and after a list-only backfill. */
export function figuresKey(results: unknown): string {
  const r = results && typeof results === "object" && !Array.isArray(results) ? { ...(results as Record<string, unknown>) } : results;
  if (r && typeof r === "object") delete (r as Record<string, unknown>).list;
  return canonicalJson(r);
}

export async function planRecalc(db: SupabaseClient, orgId: string, now: Date = new Date(), opts: { listOnly?: boolean } = {}): Promise<RecalcPlan> {
  const sites = await db.from("sites").select("id, name").eq("org_id", orgId).order("name");
  if (sites.error) throw new Error(`sites: ${sites.error.message}`);
  const plan: RecalcPlan = { rows: [], writes: [] };
  for (const s of (sites.data ?? []) as { id: string; name: string }[]) {
    const bundle = await loadSiteBundle(db, s.id, { includeResearch: true });
    if (!bundle?.scenario) {
      plan.rows.push({ siteId: s.id, siteName: s.name, scenarioId: null, action: "skipped", reason: "no scenario" });
      continue;
    }
    const sc = bundle.scenario;
    const stored = readStoredResults(sc.results);
    const current = isCurrent(stored, bundle);
    if (opts.listOnly && !stored) {
      plan.rows.push({ siteId: s.id, siteName: s.name, scenarioId: sc.id, action: "skipped", reason: "no saved results" });
      continue;
    }
    const keep = current || opts.listOnly === true;
    const listCurrent = listBlockCurrent(readListBlock(stored?.list), bundle, sydneyDay(now));
    const results: StoredResults = !keep
      ? resultsToStore(bundle, now)
      : listCurrent
        ? stored!
        : { ...stored!, list: listBlock(bundle, current ? stored! : evaluateSite(bundle, now), now) };
    plan.rows.push({
      siteId: s.id,
      siteName: s.name,
      scenarioId: sc.id,
      action: keep ? (listCurrent ? "unchanged" : "list") : stored ? "updated" : "new",
      ...(opts.listOnly && !current ? { reason: "results out of date, left as they are" } : {}),
      status: results.status,
      verdict: verdictFor(results.summary, sc.mode),
      profit: results.summary?.profit ?? null,
      marginOnCost: results.summary?.marginOnCost ?? null,
      maxOffer: results.summary?.residualLandValue ?? null,
      toResolve: results.list?.toResolve ?? null,
      recommended: results.list?.pathway?.label ?? null,
    });
    if (!(keep && listCurrent)) plan.writes.push({ scenarioId: sc.id, seenUpdatedAt: sc.updated_at, results });
  }
  return plan;
}

/** Writes the planned results. Returns how many were written and which were skipped because the scenario changed meanwhile. */
export async function applyRecalc(db: SupabaseClient, plan: RecalcPlan): Promise<{ written: number; changedMeanwhile: string[] }> {
  let written = 0;
  const changedMeanwhile: string[] = [];
  for (const w of plan.writes) {
    const res = await db
      .from("scenarios")
      .update({ results: w.results })
      .eq("id", w.scenarioId)
      .eq("updated_at", w.seenUpdatedAt)
      .select("id");
    if (res.error) throw new Error(`scenario ${w.scenarioId}: ${res.error.message}`);
    if (res.data?.length) written++;
    else changedMeanwhile.push(w.scenarioId);
  }
  return { written, changedMeanwhile };
}
