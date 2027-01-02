"use server";

import { after } from "next/server";
import { requireUser, type Member } from "@/lib/auth/session";
import { claudeConfigured, NO_KEY, serverClaude } from "@/lib/research/client.server";
import { serverFetch } from "@/lib/planning/server-fetch";
import { decideProposal, runPlanningLookup, type LookupResult } from "@/lib/sites/planning-run";
import { executeResearch, researchStatus, startResearch, type RunStatus } from "@/lib/sites/research-run";
import { previewApproval, saveApproval } from "@/lib/sites/approvals-run";
import type { EvidencePreview } from "@/lib/sites/evidence-run";
import { addNearMissSale, adoptPathway, keepBothSales, mergeSales, moveStage, saveEdit, setCheckLater, setNearMissIgnored, setVariation, setWaiver, undoPathway, type Actor, type MoveResult, type SaveResult } from "@/lib/sites/save";
import { setShare } from "@/lib/sites/shares";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Site editing actions. Each checks the signed-in user (requireUser) and then
 * runs the tested save logic with the user's own RLS client, so the database
 * permissions are the final gate. The browser refreshes the page on success.
 */

function actorOf(user: Member): Actor {
  return { userId: user.id, orgId: user.membership.orgId, role: user.membership.role };
}

async function context() {
  const user = await requireUser();
  return { actor: actorOf(user), db: await createSupabaseServerClient() };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function saveTabAction(siteId: string, token: string, tab: string, edit: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveEdit(db, actor, str(siteId), str(token), str(tab), edit);
}

/** Shares the site with one person, changes their access, or (null) removes it. */
export async function shareSiteAction(siteId: string, userId: string, access: "view" | "edit" | null): Promise<SaveResult> {
  const { actor, db } = await context();
  return setShare(db, actor, str(siteId), str(userId), access);
}

export async function setVariationAction(siteId: string, token: string, testId: string, entry: unknown | null): Promise<SaveResult> {
  const { actor, db } = await context();
  return setVariation(db, actor, str(siteId), str(token), str(testId), entry ?? null);
}

/** "Same sale – merge" on a Possible duplicate pair (A2b). */
export async function mergeSalesAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return mergeSales(db, actor, str(siteId), str(token), request);
}

/** "Not a duplicate – keep both" on a Possible duplicate pair (A2b). */
export async function keepBothSalesAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return keepBothSales(db, actor, str(siteId), str(token), request);
}

/** "Add as sale…" on a research near miss (research improvements part 2): placed on the NSW address register (free). */
export async function addNearMissSaleAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return addNearMissSale(db, actor, str(siteId), str(token), request, serverFetch);
}

/** Ignore or restore a research near miss (D1). */
export async function ignoreNearMissAction(siteId: string, token: string, nearMiss: unknown, ignored: boolean): Promise<SaveResult> {
  const { actor, db } = await context();
  return setNearMissIgnored(db, actor, str(siteId), str(token), nearMiss, ignored === true);
}

/** "Accept, check later" on an unconfirmed value (D1), or taking it off the list. */
export async function checkLaterAction(siteId: string, token: string, item: string, on: boolean): Promise<SaveResult> {
  const { actor, db } = await context();
  return setCheckLater(db, actor, str(siteId), str(token), str(item), on === true);
}

/** Moves the site to a stage (A2): forward moves pass the gates; the mode follows the stage. Not proceeding needs `reason` (A3). */
export async function moveStageAction(siteId: string, token: string, stage: string, reason: string | null = null): Promise<MoveResult> {
  const { actor, db } = await context();
  return moveStage(db, actor, str(siteId), str(token), str(stage), new Date(), reason === null ? null : str(reason));
}

/** Waives a gate item with a reason, or withdraws the waiver (reason null). */
export async function setWaiverAction(siteId: string, token: string, item: string, reason: string | null): Promise<SaveResult> {
  const { actor, db } = await context();
  return setWaiver(db, actor, str(siteId), str(token), str(item), reason === null ? null : str(reason));
}

/** Adopts a pathway option (P4). `reason`: null for the recommended one or one too close to call; required for any other. The price stays unless `useAssumed` (D2). */
export async function adoptPathwayAction(siteId: string, token: string, key: string, reason: string | null, useAssumed = false, mayRefuse = false): Promise<SaveResult> {
  const { actor, db } = await context();
  return adoptPathway(db, actor, str(siteId), str(token), str(key), reason === null ? null : str(reason), new Date(), useAssumed === true, mayRefuse === true);
}

/** When the application is lodged, the council's answer to a variation certificate, or the flood certification. */
export async function previewApprovalAction(siteId: string, token: string, request: { key: string; value: unknown }): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewApproval(db, actor, str(siteId), str(token), request?.key, request?.value);
}

/** `value` null takes the answer off. */
export async function saveApprovalAction(siteId: string, token: string, request: { key: string; value: unknown }): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveApproval(db, actor, str(siteId), str(token), request?.key, request?.value);
}

/** Takes the adopted pathway back. */
export async function undoPathwayAction(siteId: string, token: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return undoPathway(db, actor, str(siteId), str(token));
}

/** Planning lookup (5a): free public NSW services; fills empty fields unconfirmed and lists differences. */
export async function lookUpPlanningAction(siteId: string): Promise<LookupResult> {
  const { actor, db } = await context();
  return runPlanningLookup(db, actor, str(siteId), serverFetch);
}

/**
 * Claude research (5c-2): reserves the worst case (A$12) and returns at once;
 * the run carries on after the response (after(), up to the page's
 * maxDuration) and the page polls researchStatusAction. The spend ledger is
 * written with the secret key; everything else with the user's RLS client.
 */
export async function startResearchAction(siteId: string, refreshLookup: boolean): Promise<{ ok: true; runId: string } | { ok: false; error: string }> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return { ok: false, error: NO_KEY };
  const secret = createSupabaseAdminClient();
  const started = await startResearch(db, secret, actor, str(siteId), { refreshLookup: refreshLookup === true });
  if (!started.ok) return started;
  const { runId, usageId } = started;
  after(async () => {
    let claude;
    try {
      claude = serverClaude();
    } catch (e) {
      console.error("research client failed:", e instanceof Error ? e.message : "unknown");
      // No call made: the run fails and the reservation is released inside executeResearch.
      claude = async () => {
        throw new Error("Claude client unavailable");
      };
    }
    await executeResearch(db, secret, actor, str(siteId), runId, usageId, { claude, fetchFn: serverFetch });
  });
  return { ok: true, runId };
}

/** Step states of a run, for polling (no costs, prompts or tokens). Analysts and Admins only (RLS hides runs from Viewers). */
export async function researchStatusAction(siteId: string, runId: string): Promise<RunStatus | null> {
  const { actor, db } = await context();
  if (actor.role === "viewer") return null;
  return researchStatus(db, createSupabaseAdminClient(), str(siteId), str(runId));
}

export async function decidePlanningAction(siteId: string, token: string, runId: string, field: string, decision: string): Promise<SaveResult> {
  const { actor, db } = await context();
  const d = decision === "accept" ? "accept" : decision === "reject" ? "reject" : null;
  if (!d) return { ok: false, error: "Unknown decision." };
  return decideProposal(db, actor, str(siteId), str(token), str(runId), str(field), d);
}
