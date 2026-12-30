/**
 * Loads the Sites list (Package A3). Reads the sites and their saved results
 * as the user (RLS decides which), then asks whether those results are still
 * current (staleness.ts: yes or no only). Never runs the engine or the
 * pathway evaluator. Tested against staging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { inFilter, pipelineRow, sortRows, stageCounts, type ListQuery, type PipelineRow, type ScenarioListRow, type SiteListRow, type StageFilter } from "./list.ts";
import { creatorName, loadMembers } from "./shares.ts";
import { batches, currencyOf, type Currency } from "./staleness.ts";

/** The most sites the list shows, newest first. */
export const LIST_LIMIT = 500;

export type Pipeline = { rows: PipelineRow[]; counts: Record<StageFilter, number>; total: number };

export async function loadPipeline(
  userDb: SupabaseClient,
  privilegedDb: SupabaseClient,
  user: { orgId: string; role: "admin" | "analyst" | "viewer"; userId?: string },
  query: ListQuery,
): Promise<Pipeline> {
  const res = await userDb
    .from("sites")
    .select("id, created_by, name, address, site_area_m2, council, status, updated_at, active_scenario_id, pathway_decision, not_proceeding")
    .eq("org_id", user.orgId)
    .order("updated_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (res.error) throw new Error(`sites: ${res.error.code}`);
  const all = (res.data ?? []) as unknown as SiteListRow[];
  const sites = all.filter((s) => inFilter(s.status, query.stage));

  const scenarios = new Map<string, ScenarioListRow>();
  const loadScenarios = Promise.all(
    batches(sites.flatMap((s) => s.active_scenario_id ?? [])).map(async (ids) => {
      const r = await userDb
        .from("scenarios")
        .select("id, dev_type, dev_pathway, mode, status:results->status, summary:results->summary, computedAt:results->computedAt, list:results->list")
        .in("id", ids);
      if (r.error) throw new Error(`scenarios: ${r.error.code}`);
      for (const row of (r.data ?? []) as unknown as ScenarioListRow[]) scenarios.set(row.id, row);
    }),
  );
  // The ids came from the user's own query, so they may know whether each is current.
  const checkCurrent = currencyOf(privilegedDb, sites.map((s) => s.id)).catch((e): Map<string, Currency> => {
    console.error("results check failed:", e instanceof Error ? e.message : "unknown");
    return new Map();
  });
  const mine = userDb.from("site_shares").select("site_id, access").eq("user_id", user.userId ?? "").eq("access", "edit");
  const [current, , members, shares] = await Promise.all([checkCurrent, loadScenarios, loadMembers(userDb, privilegedDb, user.orgId), user.role === "analyst" && user.userId ? mine : null]);
  if (shares?.error) throw new Error(`shares: ${shares.error.code}`);
  const editing = new Set((shares?.data ?? []).map((s) => s.site_id as string));

  const rows = sites.map((s) => pipelineRow(s, scenarios.get(s.active_scenario_id ?? "") ?? null, current.get(s.id) ?? null, user.role === "viewer", user.role === "admin" || s.created_by === user.userId || editing.has(s.id), creatorName(members, s.created_by)));
  return { rows: sortRows(rows, query.sort, query.dir), counts: stageCounts(all), total: all.length };
}
