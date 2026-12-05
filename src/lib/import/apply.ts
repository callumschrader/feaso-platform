/**
 * Writes one planned legacy site with a secret-key client. Used by
 * scripts/import-sites.mts and the staging tests; never by the app.
 *
 * - Never overwrites: if the site's id already exists it is skipped.
 * - Refuses if the organisation already has a different site at that address.
 * - If any step fails, deletes the site it just created (its child rows go
 *   with it), so a failed import leaves nothing behind.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportPlan } from "./legacy-site.ts";

export type ImportOutcome =
  | { status: "created"; counts: Counts }
  | { status: "skipped"; reason: string };

export type Counts = { sites: number; scenarios: number; research: number; sales: number };

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? "no data returned"}`);
}

/** What exists now for this plan: "new", "imported" (same id) or a conflict message. */
export async function checkExisting(db: SupabaseClient, plan: ImportPlan): Promise<"new" | "imported" | { conflict: string }> {
  const byId = await db.from("sites").select("id").eq("id", plan.siteId).maybeSingle();
  if (byId.error) fail("look up site", byId.error);
  if (byId.data) return "imported";

  const byAddress = await db
    .from("sites")
    .select("id")
    .eq("org_id", plan.site.org_id as string)
    .ilike("address", (plan.site.address as string).replace(/[%_\\]/g, "\\$&"));
  if (byAddress.error) fail("look up address", byAddress.error);
  if (byAddress.data?.length) return { conflict: "the organisation already has a different site at this address" };
  return "new";
}

export async function importPlan(db: SupabaseClient, plan: ImportPlan): Promise<ImportOutcome> {
  const existing = await checkExisting(db, plan);
  if (existing === "imported") return { status: "skipped", reason: "already imported" };
  if (typeof existing === "object") throw new Error(existing.conflict);

  const created = await db.from("sites").insert(plan.site).select("id").single();
  if (created.error) fail("insert site", created.error);

  try {
    const scen = await db.from("scenarios").insert(plan.scenario);
    if (scen.error) fail("insert scenario", scen.error);

    if (plan.research) {
      const run = await db.from("research_runs").insert(plan.research);
      if (run.error) fail("insert research", run.error);
    }

    if (plan.sales.length) {
      const sales = await db.from("sales_evidence").insert(plan.sales);
      if (sales.error) fail("insert sales evidence", sales.error);
    }

    const active = await db.from("sites").update({ active_scenario_id: plan.scenarioId }).eq("id", plan.siteId);
    if (active.error) fail("set active scenario", active.error);

    const counts = await countRows(db, plan.siteId);
    const expected: Counts = { sites: 1, scenarios: 1, research: plan.research ? 1 : 0, sales: plan.sales.length };
    if (JSON.stringify(counts) !== JSON.stringify(expected)) {
      throw new Error(`read-back mismatch: expected ${JSON.stringify(expected)}, found ${JSON.stringify(counts)}`);
    }
    return { status: "created", counts };
  } catch (error) {
    const undo = await db.from("sites").delete().eq("id", plan.siteId);
    const note = undo.error ? ` Cleanup ALSO failed (${undo.error.message}); delete site ${plan.siteId} by hand.` : " The partial site was removed.";
    throw new Error(`${(error as Error).message}.${note}`);
  }
}

export async function countRows(db: SupabaseClient, siteId: string): Promise<Counts> {
  const count = async (table: string, column: string) => {
    const res = await db.from(table).select("id", { count: "exact", head: true }).eq(column, siteId);
    if (res.error) fail(`count ${table}`, res.error);
    return res.count ?? 0;
  };
  const sites = await db.from("sites").select("id, active_scenario_id").eq("id", siteId).maybeSingle();
  if (sites.error) fail("read site", sites.error);
  return {
    sites: sites.data?.active_scenario_id ? 1 : 0,
    scenarios: await count("scenarios", "site_id"),
    research: await count("research_runs", "site_id"),
    sales: await count("sales_evidence", "site_id"),
  };
}
