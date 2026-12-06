/**
 * Recalculates and stores scenarios.results for every site in an organisation
 * (used by scripts/recalc-results.mts with a secret-key client; tested against
 * staging). Only results that are missing or out of date are written, and a
 * write is skipped if the scenario changed after it was read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSiteBundle } from "./load.ts";
import { evaluateSite, isCurrent, readStoredResults, verdictFor, type StoredResults } from "./results.ts";

export type RecalcAction = "new" | "updated" | "unchanged" | "skipped";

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
};

export type RecalcPlan = {
  rows: RecalcRow[];
  writes: { scenarioId: string; seenUpdatedAt: string; results: StoredResults }[];
};

export async function planRecalc(db: SupabaseClient, orgId: string, now: Date = new Date()): Promise<RecalcPlan> {
  const sites = await db.from("sites").select("id, name").eq("org_id", orgId).order("name");
  if (sites.error) throw new Error(`sites: ${sites.error.message}`);
  const plan: RecalcPlan = { rows: [], writes: [] };
  for (const s of (sites.data ?? []) as { id: string; name: string }[]) {
    const bundle = await loadSiteBundle(db, s.id, { includeResearch: false });
    if (!bundle?.scenario) {
      plan.rows.push({ siteId: s.id, siteName: s.name, scenarioId: null, action: "skipped", reason: "no scenario" });
      continue;
    }
    const sc = bundle.scenario;
    const stored = readStoredResults(sc.results);
    const current = isCurrent(stored, bundle);
    const results = current ? stored! : evaluateSite(bundle, now);
    plan.rows.push({
      siteId: s.id,
      siteName: s.name,
      scenarioId: sc.id,
      action: current ? "unchanged" : stored ? "updated" : "new",
      status: results.status,
      verdict: verdictFor(results.summary, sc.mode),
      profit: results.summary?.profit ?? null,
      marginOnCost: results.summary?.marginOnCost ?? null,
    });
    if (!current) plan.writes.push({ scenarioId: sc.id, seenUpdatedAt: sc.updated_at, results });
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
