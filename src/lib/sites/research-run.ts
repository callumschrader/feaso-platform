/**
 * Running Claude research on a site (Phase 5c-2). Database-taking, tested
 * against staging with a replayed Claude and replayed NSW services.
 *
 * Two parts, because a run takes minutes:
 *  - startResearch (in the request): checks the user may edit the site, that
 *    no run is already going, records the run, and RESERVES the worst case
 *    (A$12) with the secret-key client. Refused reservation → no call.
 *  - executeResearch (after the response, `after()`): the planning step
 *    (reuses a lookup under 7 days old unless asked to refresh), the Claude
 *    call, then the sales step. The reservation is always settled with the
 *    actual usage, or released if no call was made. Never throws.
 *
 * Site and run writes use the caller's RLS client, so the database
 * permissions stay the final gate; only the spend ledger uses the secret key.
 * Results reach the site under the 5a rules (planFill): empty fields filled
 * unconfirmed, differences pending, nothing confirmed.
 */
import { packsOf } from "../rules/versions.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FetchFn } from "../planning/arcgis.ts";
import type { Interpreted } from "../planning/interpret.ts";
import type { PlanningLookup } from "../planning/lookup.ts";
import { refusedMessage, STALE_RESERVATION_MINUTES } from "../spend/budget.ts";
import { releaseSpend, reserveSpend, settleSpend } from "../spend/ledger.ts";
import { costUsd, NO_USAGE, RESERVE_AUD, type CallUsage } from "../spend/pricing.ts";
import { RESEARCH_MODEL, type CallSettings, type ClaudeFn } from "../research/call.ts";
import { runResearchCalls, type CallResult } from "../research/split.ts";
import { nearbySuburbs } from "../research/suburbs.ts";
import { distanceM, planSales, saleRow, type ExistingSale } from "../research/comps.ts";
import { locateSale, placementSummary, type Located } from "../research/locate.ts";

const EXISTING_COLUMNS = "id, address, address_key, sold_date, sold_date_precision, price, included, source, source_url, source_urls, seen_in, land_m2, gfa_m2, beds, baths, cars, new_build, description, adj_reason, updated_at";
import { PROMPT_VERSION, type DevTypeName } from "../research/prompt.ts";
import { seenForStore, seenSources, toolActivity } from "../research/transcript.ts";
import { validateOutput, type ResearchOutput, type ResearchSale } from "../research/validate.ts";
import { devTypeOf } from "./dev-types.ts";
import { productSpec } from "./near-misses.ts";
import { loadSiteBundle } from "./load.ts";
import { runPlanningLookup } from "./planning-run.ts";
import { planFill, type Proposal } from "./proposals.ts";
import { packForResearch, packValues } from "./pack-proposals.ts";
import { researchProposals, saleDifference, type PortalValues } from "./research-proposals.ts";
import { settleConstraints } from "./lookup-constraints.ts";
import { NOT_FOUND, canEdit, editProblem, guardedUpdate, refreshResults, type Actor } from "./save.ts";
import { readSteps, WAITING, type Steps } from "./research-steps.ts";
import { GOOD_RUN, type Json } from "./types.ts";

export { readSteps, type Steps };

export const LOOKUP_REUSE_DAYS = 7;
export const RUNNING_ALREADY = "Research is already running on this site.";
export const NO_ADDRESS = "Add the site's address first.";
export const STALE_ERROR = "The run stopped without finishing. Run research again.";


export type StartResult = { ok: true; runId: string; usageId: string } | { ok: false; error: string };

const isStaleRun = (r: { status: string; updated_at: string }, now: Date) => r.status === "running" && now.getTime() - Date.parse(r.updated_at) > STALE_RESERVATION_MINUTES * 60_000;

export async function startResearch(
  db: SupabaseClient,
  secret: SupabaseClient,
  actor: Actor,
  siteId: string,
  opts: { refreshLookup?: boolean; now?: Date; settings?: CallSettings } = {},
): Promise<StartResult> {
  const now = opts.now ?? new Date();
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: false });
  if (!bundle || bundle.site.org_id !== actor.orgId) return { ok: false, error: NOT_FOUND };
  const problem = editProblem(actor, bundle);
  if (problem) return { ok: false, error: problem };
  const address = bundle.site.address?.trim();
  if (!address) return { ok: false, error: NO_ADDRESS };

  const going = await db.from("research_runs").select("id, status, updated_at").eq("site_id", siteId).eq("kind", "research").eq("status", "running");
  if (going.error) return { ok: false, error: "Couldn't start research. Try again." };
  if ((going.data ?? []).some((r) => !isStaleRun(r as { status: string; updated_at: string }, now))) return { ok: false, error: RUNNING_ALREADY };

  const devType = (devTypeOf(bundle) ?? "duplex") as DevTypeName;
  const created = await db
    .from("research_runs")
    .insert({
      org_id: bundle.site.org_id,
      site_id: siteId,
      kind: "research",
      started_at: now.toISOString(),
      status: "running",
      model: opts.settings?.model ?? RESEARCH_MODEL,
      inputs: { kind: "research", address, devType, promptVersion: PROMPT_VERSION, model: opts.settings?.model ?? RESEARCH_MODEL, effort: opts.settings?.effort ?? "medium", refreshLookup: !!opts.refreshLookup, product: productSpec(bundle.scenario, devType) },
      steps: WAITING,
    })
    .select("id")
    .single();
  if (created.error || !created.data) {
    console.error("research run create failed:", created.error?.code);
    return { ok: false, error: "Couldn't start research. Try again." };
  }
  const runId = created.data.id as string;

  const r = await reserveSpend(secret, { orgId: actor.orgId, siteId, runId, userId: actor.userId, kind: "research", amountAud: RESERVE_AUD.research });
  if (!r.ok) {
    const error = r.refused ? refusedMessage(actor.role === "admin", r, RESERVE_AUD.research) : r.error;
    await db.from("research_runs").update({ status: "failed", error: r.refused ? "Research budget used." : "Budget check failed.", finished_at: new Date().toISOString() }).eq("id", runId);
    return { ok: false, error };
  }
  await db.from("sites").update({ research_status: "running" }).eq("id", siteId);
  return { ok: true, runId, usageId: r.usageId };
}

/** The planning facts Claude gets as the authority (compact). */
export function planningForPrompt(step: { lookup?: PlanningLookup; found?: Interpreted } | null): unknown {
  if (!step?.lookup || !step.found) return null;
  const { lookup, found } = step;
  const v = <T>(s: { value: T; source: string } | undefined) => (s ? { value: s.value, source: s.source } : null);
  return {
    checkedAt: lookup.checkedAt,
    matchedAddress: lookup.address.matched,
    lotDp: lookup.lot?.lotDp ?? null,
    siteAreaM2FromCadastre: lookup.property?.areaM2 ?? null,
    council: v(found.council),
    zone: v(found.zone),
    maxFSR: v(found.maxFSR),
    maxHt: v(found.maxHt),
    minSub: v(found.minSub),
    notOnMap: found.gaps.map((g) => `${g.field}: ${g.note}`),
    hazardsMapped: found.checklist.filter((c) => c.status === "Needs review").map((c) => c.item),
    hazardsNotMapped: found.checklist.filter((c) => c.status === "").map((c) => c.item),
    lmrIndicative: found.lmr.note,
  };
}

type PlanningStep = { runId: string | null; reused: boolean; step: { lookup?: PlanningLookup; found?: Interpreted } | null };

async function planningStep(db: SupabaseClient, actor: Actor, siteId: string, fetchFn: FetchFn, refresh: boolean, now: Date): Promise<PlanningStep> {
  if (!refresh) {
    const since = new Date(now.getTime() - LOOKUP_REUSE_DAYS * 86_400_000).toISOString();
    const prev = await db
      .from("research_runs")
      .select("id, step_planning")
      .eq("site_id", siteId)
      .in("status", ["ok", "partial"])
      .not("step_planning", "is", null)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // Only a lookup with the current shape (P2: LEP map areas and rule-pack values) is reused.
    const step = prev.data?.step_planning as PlanningStep["step"] | undefined;
    if (prev.data && step?.lookup?.schema === 3) return { runId: prev.data.id as string, reused: true, step };
  }
  const run = await runPlanningLookup(db, actor, siteId, fetchFn);
  if (!run.ok) return { runId: null, reused: false, step: null };
  const row = await db.from("research_runs").select("step_planning").eq("id", run.runId).maybeSingle();
  return { runId: run.runId, reused: false, step: (row.data?.step_planning as PlanningStep["step"]) ?? null };
}

export type ExecuteDeps = { claude: ClaudeFn; fetchFn: FetchFn; settings?: CallSettings; now?: Date };

export type Execution = { status: "ok" | "partial" | "failed"; filled: number; pending: number; salesAdded: number; costUsd: number; error: string | null };

export async function executeResearch(db: SupabaseClient, secret: SupabaseClient, actor: Actor, siteId: string, runId: string, usageId: string, deps: ExecuteDeps): Promise<Execution> {
  const steps: Steps = structuredClone(WAITING);
  const save = async (fields: Record<string, unknown> = {}) => {
    const res = await db.from("research_runs").update({ steps: steps as unknown as Json, ...fields }).eq("id", runId).select("id");
    if (res.error) console.error("research run update failed:", res.error.code);
  };
  let usage: CallUsage = NO_USAGE;
  let model = deps.settings?.model ?? RESEARCH_MODEL;
  let called = false;
  let settled = false;
  const result: Execution = { status: "failed", filled: 0, pending: 0, salesAdded: 0, costUsd: 0, error: null };
  const settle = async () => {
    if (settled) return;
    settled = true;
    if (!called) {
      await releaseSpend(secret, usageId);
      return;
    }
    const rate = await orgRate(secret, actor.orgId);
    const s = await settleSpend(secret, usageId, model, usage, rate);
    result.costUsd = s.ok ? s.costUsd : costUsd(usage).usd;
  };

  try {
    const bundle = await loadSiteBundle(db, siteId, { includeResearch: false });
    if (!bundle || !canEdit(actor, bundle)) throw new Error("site not editable");
    const address = bundle.site.address?.trim() ?? "";
    const devType = (devTypeOf(bundle) ?? "duplex") as DevTypeName;
    const run = await db.from("research_runs").select("inputs").eq("id", runId).maybeSingle();
    const refresh = !!(run.data?.inputs as { refreshLookup?: boolean } | null)?.refreshLookup;
    const today = (deps.now ?? new Date()).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });

    // 1. Planning (free).
    steps.planning.status = "running";
    await save();
    const planning = await planningStep(db, actor, siteId, deps.fetchFn, refresh, deps.now ?? new Date());
    steps.planning = { status: planning.step ? "done" : "failed", ...(planning.runId ? { runId: planning.runId } : {}), reused: planning.reused };

    // 2. Claude (paid; the reservation covers it): planning and sales side by side (part 4).
    steps.claude.status = "running";
    steps.sales_research = { status: "running" };
    await save();
    const rate = await orgRate(secret, actor.orgId);
    const limitUsd = RESERVE_AUD.research / rate;
    const product = productSpec(bundle.scenario, devType);
    const sitePoint = planning.step?.lookup?.address.point ?? (await sitePointOf(db, siteId));
    const suburbs = sitePoint ? await nearbySuburbs(deps.fetchFn, sitePoint, planning.step?.lookup?.address.matched ?? null) : null;
    // A rule pack covering the site sets its LEP standards, so the planning call doesn't research them (5c-2.8).
    const pack = packForResearch(planning.step?.found, { ...bundle, planning: planning.step ? ({ step_planning: planning.step } as unknown as typeof bundle.planning) : null }, planning.step?.lookup?.property?.areaM2 ?? null, today);
    const input = { address, devType, today, planning: planningForPrompt(planning.step), product, suburbs, pack: pack?.brief ?? null };
    called = true;
    const split = await runResearchCalls(deps.claude, input, deps.settings, limitUsd);
    usage = split.usage;
    model = split.model;
    called = split.planning.called || split.sales.called;
    await settle();

    const seen = seenSources(split.messages);
    const found = (planning.step?.found ?? null) as PortalValues;
    const portalFacts = found ? { zone: found.zone?.value ?? null, maxFSR: found.maxFSR?.value ?? null, maxHt: found.maxHt?.value ?? null, minSub: found.minSub?.value ?? null } : null;
    const checked = split.answer ? validateOutput(split.answer, seen, today, portalFacts, product, !!pack) : null;
    // The lookup's maps and road network complete the constraints (5c-2.9).
    if (checked) checked.output.constraints = settleConstraints(checked.output.constraints, planning.step?.lookup, planning.step?.found);
    // What neither the pack nor the map gives, for a person to confirm.
    if (checked && pack) checked.output.gaps = [...pack.gaps, ...checked.output.gaps];
    if (checked) checked.issues.unshift(...split.issues);
    const meta = (c: CallResult) => ({
      model: c.model,
      fallbackModel: c.outcome?.fallbackModel ?? null,
      stopReason: c.outcome?.stopReason ?? null,
      error: c.error,
      ...(c.outcome ? toolActivity(c.outcome.messages) : { queries: [], failedFetches: [] }),
    });
    const calls = { planning: meta(split.planning), sales: meta(split.sales) };
    const stepClaude = {
      schema: 3,
      promptVersion: PROMPT_VERSION,
      model: split.model,
      fallbackModel: calls.planning.fallbackModel ?? calls.sales.fallbackModel,
      stopReason: calls.planning.stopReason,
      error: split.answer ? null : split.issues.join(" "),
      date: today,
      output: checked?.output ?? null,
      issues: checked?.issues ?? split.issues,
      seen: seenForStore(seen.list),
      suburbs,
      /** The rule pack that covered the site (no LEP research), or null. */
      pack: pack?.brief.id ?? null,
      calls,
      // The searches of both calls (planning first) and every page that wouldn't open.
      queries: [...calls.planning.queries, ...calls.sales.queries],
      failedFetches: [...calls.planning.failedFetches, ...calls.sales.failedFetches],
    };
    steps.claude.status = split.planning.error ? "failed" : "done";
    steps.sales_research = { status: split.sales.error ? "failed" : "done" };
    await save({ step_claude: stepClaude as unknown as Json, model: split.model });
    if (!checked) {
      result.error = split.issues.join(" ") || "No usable answer.";
      return await finish(db, actor, siteId, runId, steps, result, []);
    }

    // 3. Sales: locate, de-duplicate against the site's sales, add unconfirmed.
    steps.sales.status = "running";
    await save();
    const out: ResearchOutput = checked.output;
    const fresh = await loadSiteBundle(db, siteId, { includeResearch: false });
    const site = fresh?.site ?? bundle.site;
    const existing = await db.from("sales_evidence").select(EXISTING_COLUMNS).eq("site_id", siteId);
    const onFile = (existing.data ?? []) as unknown as ExistingSale[];
    // The register's official address for each sale found and each row on file without a key (dedupe.ts).
    const points = new Map<ResearchSale, Located>();
    const rowOfficial = new Map<string, string | null>();
    await Promise.all([
      ...out.sales.map(async (s) => points.set(s, await locateSale(deps.fetchFn, s.address, { lotDp: s.lotDp }))),
      ...onFile.filter((e) => !e.address_key).map(async (e) => rowOfficial.set(e.id, (await locateSale(deps.fetchFn, e.address)).placed?.official ?? null)),
    ]);
    const located = placementSummary(out.sales.map((s) => ({ address: s.address, located: points.get(s) ?? { placed: null, why: "error", basis: null } })));
    const origin = site.lat !== null && site.lng !== null ? { lat: site.lat, lng: site.lng } : null;
    const plan = planSales(
      out.sales,
      onFile,
      (s) => {
        const p = points.get(s)?.placed?.point;
        return p && origin ? distanceM(origin, p) : null;
      },
      { sale: (s) => points.get(s)?.placed?.official ?? null, row: (e) => rowOfficial.get(e.id) ?? null, basis: (s) => points.get(s)?.basis ?? null },
    );
    // Links (and gaps, on rows not used in the price) added to sales on file; guarded by updated_at.
    let merged = 0;
    for (const u of plan.update) {
      const res = await db.from("sales_evidence").update(u.patch).eq("id", u.saleId).eq("site_id", siteId).eq("updated_at", u.updatedAt).select("id");
      if (!res.error && res.data?.length) merged++;
    }
    let added = 0;
    if (plan.insert.length) {
      const rows = plan.insert.map((s) => saleRow(s, { orgId: site.org_id, siteId, runId }));
      const ins = await db.from("sales_evidence").insert(rows).select("id");
      if (ins.error) {
        // One row clashing (e.g. a sale added by hand meanwhile) shouldn't lose the rest.
        for (const row of rows) {
          const one = await db.from("sales_evidence").insert(row).select("id");
          if (!one.error) added++;
        }
      } else added = ins.data?.length ?? 0;
    }
    steps.sales = { status: added === plan.insert.length ? "done" : "failed", added, ...(merged ? { merged } : {}) };
    result.salesAdded = added;

    // 4. Proposals into the site (Portal authority; nothing confirmed).
    const at = new Date().toISOString();
    const portal: PortalValues = planning.step?.found ?? null;
    const mapped = planning.step?.found;
    const packs = mapped ? packValues(mapped, { scenario: bundle.scenario, site }, planning.step?.lookup?.property?.areaM2 ?? null, today) : [];
    const proposals = researchProposals(out, portal, bundle, at, packs);
    let planned: { patch: Record<string, unknown> | null; proposals: Proposal[] } = { patch: null, proposals };
    let written = false;
    for (let attempt = 0; attempt < 2 && !written; attempt++) {
      const now = await loadSiteBundle(db, siteId, { includeResearch: false });
      if (!now) break;
      planned = planFill(now.site, proposals, runId, at, packsOf(now));
      written = !planned.patch || (await guardedUpdate(db, "sites", siteId, now.site.updated_at, planned.patch));
    }
    if (!written) planned = { patch: null, proposals: planned.proposals.map((p) => (p.outcome === "filled" ? { ...p, outcome: "pending" as const } : p)) };
    const all = [...planned.proposals, ...plan.differs.map((d) => saleDifference(d, at))];
    const partial = checked.issues.length > 0 || steps.planning.status === "failed" || steps.sales.status === "failed";
    result.status = partial ? "partial" : "ok";
    return await finish(db, actor, siteId, runId, steps, result, all, { skipped: plan.skipped, located, ...(merged ? { merged } : {}) });
  } catch (e) {
    console.error("research run failed:", e instanceof Error ? e.message : "unknown");
    result.error = "The research run failed.";
    for (const k of ["planning", "claude", "sales_research", "sales"] as const) if (steps[k]?.status === "running") steps[k]!.status = "failed";
    return await finish(db, actor, siteId, runId, steps, result, []);
  } finally {
    await settle();
  }

  async function finish(
    db2: SupabaseClient,
    a: Actor,
    sid: string,
    rid: string,
    st: Steps,
    r: Execution,
    proposals: Proposal[],
    extra: Record<string, unknown> = {},
  ): Promise<Execution> {
    for (const k of ["planning", "claude", "sales_research", "sales"] as const) if (st[k]?.status === "waiting") st[k]!.status = "skipped";
    const status = r.error ? "failed" : r.status;
    r.status = status;
    r.filled = proposals.filter((p) => p.outcome === "filled").length;
    r.pending = proposals.filter((p) => p.outcome === "pending").length;
    await settle();
    const res = await db2
      .from("research_runs")
      .update({ steps: st as unknown as Json, status, error: r.error, finished_at: new Date().toISOString(), proposals: proposals as unknown as Json, step_sales: { added: r.salesAdded, ...extra } as unknown as Json })
      .eq("id", rid)
      .select("id");
    if (res.error) console.error("research run finish failed:", res.error.code);
    const researchStatus = status !== "failed" ? "done" : await statusAfterFailure(db2, sid);
    await db2.from("sites").update({ research_status: researchStatus }).eq("id", sid);
    // After the run is recorded: the results and the Sites list's count read it.
    await refreshResults(db2, sid);
    const audit = await db2.rpc("log_event", { p_org_id: a.orgId, p_action: "research", p_entity: "research_runs", p_entity_id: rid, p_detail: { step: "claude", status, model, salesAdded: r.salesAdded } });
    if (audit.error) console.error("research audit failed:", audit.error.code);
    return r;
  }
}

/** After a failed run: "done" when earlier research (this app's, or imported) has results. The site's own status says "running" by then. */
async function statusAfterFailure(db: SupabaseClient, siteId: string): Promise<"done" | "failed"> {
  const r = await db.from("research_runs").select("id").eq("site_id", siteId).in("status", GOOD_RUN).not("step_claude", "is", null).limit(1);
  return !r.error && r.data?.length ? "done" : "failed";
}

/** The site's point (set by the planning lookup), for the suburbs near it. */
async function sitePointOf(db: SupabaseClient, siteId: string): Promise<{ lat: number; lng: number } | null> {
  const r = await db.from("sites").select("lat, lng").eq("id", siteId).maybeSingle();
  const lat = r.data?.lat as number | null | undefined;
  const lng = r.data?.lng as number | null | undefined;
  return typeof lat === "number" && typeof lng === "number" ? { lat, lng } : null;
}

async function orgRate(secret: SupabaseClient, orgId: string): Promise<number> {
  const r = await secret.from("organisations").select("usd_aud_rate").eq("id", orgId).maybeSingle();
  const v = Number(r.data?.usd_aud_rate);
  return Number.isFinite(v) && v >= 1 ? v : 1.55;
}

export type RunStatus = { runId: string; status: string; steps: Steps; error: string | null; finished: boolean };

/**
 * The state of a run for the page's polling (steps only: no costs, no
 * prompts). A run still "running" with no update for 6 minutes is marked
 * failed and its reservation released.
 */
export async function researchStatus(db: SupabaseClient, secret: SupabaseClient, siteId: string, runId: string, now = new Date()): Promise<RunStatus | null> {
  const r = await db.from("research_runs").select("id, status, steps, error, updated_at").eq("id", runId).eq("site_id", siteId).eq("kind", "research").maybeSingle();
  if (r.error || !r.data) return null;
  let { status, error } = r.data as { status: string; error: string | null };
  if (isStaleRun(r.data as { status: string; updated_at: string }, now)) {
    const upd = await db.from("research_runs").update({ status: "failed", error: STALE_ERROR, finished_at: now.toISOString() }).eq("id", runId).eq("status", "running").select("id");
    if (!upd.error && upd.data?.length) {
      await db.from("sites").update({ research_status: await statusAfterFailure(db, siteId) }).eq("id", siteId).eq("research_status", "running");
      const held = await secret.from("api_usage").select("id").eq("run_id", runId).eq("status", "reserved");
      for (const u of held.data ?? []) await releaseSpend(secret, u.id as string);
    }
    status = "failed";
    error = STALE_ERROR;
  }
  return { runId, status, steps: readSteps(r.data.steps as Json), error, finished: status !== "running" };
}
