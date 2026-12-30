/**
 * Running the planning lookup on a site, and deciding its differences
 * (Phase 5a). Takes the caller's database client: in the app the signed-in
 * user's RLS client, so the database permissions are the final gate; tests
 * run it with each role's client against staging and a replayed fetch.
 *
 * A run:
 *  1. loads the site as this user and checks they may edit it;
 *  2. records a research run ("running") with what it was asked;
 *  3. runs the lookup (public NSW services; a failed layer doesn't stop the rest);
 *  4. compares the proposals with the site as it is now: fills empty fields
 *     (unconfirmed, with sources), leaves equal ones, and keeps differences
 *     pending (planFill). The site write is guarded by updated_at and retried
 *     once on a clash; if it clashes again nothing is filled and every
 *     proposal waits as a difference;
 *  5. stores the run's result, proposals and status, recalculates the stored
 *     results, and records a "research" audit event.
 */
import { packsOf } from "../rules/versions.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FetchFn } from "../planning/arcgis.ts";
import { interpret } from "../planning/interpret.ts";
import { lookUpPlanning, type QueryOpts } from "../planning/lookup.ts";
import { loadSiteBundle } from "./load.ts";
import { acceptPatch, planFill, planningProposals, readProposals, type Proposal } from "./proposals.ts";
import { CONFLICT, NOT_FOUND, editProblem, guardedUpdate, loadForEdit, refreshResults, runSave, type Actor, type SaveResult } from "./save.ts";
import { devTypeOf } from "./dev-types.ts";
import type { Json } from "./types.ts";

export type LookupResult =
  | { ok: true; runId: string; status: "ok" | "partial" | "failed"; filled: number; pending: number; message?: string }
  | { ok: false; error: string };

export const NO_ADDRESS = "Add the site's address first.";

const count = (ps: Proposal[], o: Proposal["outcome"]) => ps.filter((p) => p.outcome === o).length;

export async function runPlanningLookup(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  fetchFn: FetchFn,
  opts: { now?: Date } & QueryOpts = {},
): Promise<LookupResult> {
  const now = opts.now ?? new Date();
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: false });
  if (!bundle || bundle.site.org_id !== actor.orgId) return { ok: false, error: NOT_FOUND };
  const problem = editProblem(actor, bundle);
  if (problem) return { ok: false, error: problem };
  const address = bundle.site.address?.trim();
  if (!address) return { ok: false, error: NO_ADDRESS };

  const startedAt = now.toISOString();
  const created = await db
    .from("research_runs")
    .insert({
      org_id: bundle.site.org_id,
      site_id: siteId,
      started_at: startedAt,
      status: "running",
      inputs: { kind: "planning", address, devType: devTypeOf(bundle) ?? "duplex" },
      steps: { planning: { status: "running", startedAt } },
    })
    .select("id, updated_at")
    .single();
  if (created.error || !created.data) {
    console.error("planning run create failed:", created.error?.code);
    return { ok: false, error: "Couldn't start the lookup. Try again." };
  }
  const runId = created.data.id as string;

  const finish = async (fields: Record<string, unknown>) => {
    const res = await db.from("research_runs").update(fields).eq("id", runId).select("id");
    if (res.error) console.error("planning run update failed:", res.error.code);
  };

  try {
    const lookup = await lookUpPlanning(fetchFn, address, opts);
    const found = interpret(lookup.layers, lookup.checkedAt.slice(0, 10), lookup.lmr?.screen ?? null);
    const proposals = planningProposals(lookup, found, bundle);
    const at = new Date().toISOString();

    // Compare with the site as it is now (it may have changed during the lookup).
    let planned: { patch: Record<string, unknown> | null; proposals: Proposal[] } = { patch: null, proposals };
    let written = false;
    for (let attempt = 0; attempt < 2 && !written; attempt++) {
      const fresh = await loadSiteBundle(db, siteId, { includeResearch: false });
      if (!fresh) break;
      planned = planFill(fresh.site, proposals, runId, at, packsOf(fresh));
      written = !planned.patch || (await guardedUpdate(db, "sites", siteId, fresh.site.updated_at, planned.patch));
    }
    if (!written) {
      // Clashed twice with someone's edit: fill nothing, everything waits as a difference.
      planned = { patch: null, proposals: planned.proposals.map((p) => (p.outcome === "filled" ? { ...p, outcome: "pending" as const } : p)) };
    }

    const addressOk = lookup.address.status === "found";
    const anyFailed = lookup.layers.some((l) => l.status === "failed") || lookup.lot?.status === "failed" || lookup.property?.status === "failed";
    const status = !addressOk ? "failed" : anyFailed ? "partial" : "ok";
    const error = !addressOk ? (lookup.address.error ?? "The address couldn't be found.") : null;
    const finishedAt = new Date().toISOString();
    await finish({
      step_planning: { lookup, found } as unknown as Json,
      proposals: planned.proposals as unknown as Json,
      steps: { planning: { status, startedAt, finishedAt, error } },
      status,
      error,
      finished_at: finishedAt,
    });
    // Always: the count on the Sites list reads the lookup, even when it filled nothing.
    await refreshResults(db, siteId, now);
    const audit = await db.rpc("log_event", { p_org_id: bundle.site.org_id, p_action: "research", p_entity: "research_runs", p_entity_id: runId, p_detail: { step: "planning", status } });
    if (audit.error) console.error("planning run audit failed:", audit.error.code);
    return {
      ok: true,
      runId,
      status,
      filled: count(planned.proposals, "filled"),
      pending: count(planned.proposals, "pending"),
      message: error ?? (!written ? "Someone was editing this site, so nothing was filled in. Review the differences below." : undefined),
    };
  } catch (e) {
    console.error("planning lookup failed:", e instanceof Error ? e.message : "unknown");
    const finishedAt = new Date().toISOString();
    await finish({ status: "failed", error: "The lookup failed.", finished_at: finishedAt, steps: { planning: { status: "failed", startedAt, finishedAt, error: "The lookup failed." } } });
    return { ok: false, error: "The lookup failed. Try again." };
  }
}

/** Accept (write the researched value, unconfirmed) or reject one pending difference. */
export function decideProposal(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  runId: string,
  field: string,
  decision: "accept" | "reject",
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    if (decision !== "accept" && decision !== "reject") return { ok: false, error: "Unknown decision." };
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    const run = await db.from("research_runs").select("id, proposals, updated_at").eq("id", runId).eq("site_id", siteId).maybeSingle();
    if (run.error) return { ok: false, error: "Couldn't save. Try again." };
    if (!run.data) return { ok: false, error: "That lookup no longer exists." };
    const proposals = readProposals(run.data.proposals as Json);
    const i = proposals.findIndex((p) => p.field === field);
    if (i < 0 || proposals[i].outcome !== "pending") return { ok: false, error: "This difference has already been decided." };
    const at = now.toISOString();

    if (decision === "accept" && field.startsWith("sale:")) {
      // A research sale that differs from one already on file (5c-2): take its price and date.
      const sale = bundle.sales.find((s) => s.id === field.slice(5));
      if (!sale) return { ok: false, error: "That sale is no longer on the site." };
      const v = proposals[i].value as { s: string; n: string };
      const price = Number(v.s);
      if (!Number.isFinite(price) || !/^\d{4}-\d{2}-\d{2}$/.test(v.n)) return { ok: false, error: "This difference can't be applied." };
      if (!(await guardedUpdate(db, "sales_evidence", sale.id, sale.updated_at, { price, sold_date: v.n }))) return { ok: false, error: CONFLICT };
    } else if (decision === "accept") {
      if (!(await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, acceptPatch(bundle.site, proposals[i], runId, at)))) return { ok: false, error: CONFLICT };
    }
    const next = proposals.map((p, j) => (j === i ? { ...p, outcome: decision === "accept" ? "accepted" : "rejected", decidedBy: actor.userId, decidedAt: at } : p));
    if (!(await guardedUpdate(db, "research_runs", runId, run.data.updated_at as string, { proposals: next as unknown as Json }))) return { ok: false, error: CONFLICT };
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}
