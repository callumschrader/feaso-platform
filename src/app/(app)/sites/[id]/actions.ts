"use server";

import { requireUser, type Member } from "@/lib/auth/session";
import { serverFetch } from "@/lib/planning/server-fetch";
import { decideProposal, runPlanningLookup, type LookupResult } from "@/lib/sites/planning-run";
import { saveEdit, setMode, setStatus, setVariation, type Actor, type SaveResult } from "@/lib/sites/save";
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

export async function setVariationAction(siteId: string, token: string, testId: string, entry: unknown | null): Promise<SaveResult> {
  const { actor, db } = await context();
  return setVariation(db, actor, str(siteId), str(token), str(testId), entry ?? null);
}

export async function setModeAction(siteId: string, token: string, mode: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return setMode(db, actor, str(siteId), str(token), str(mode));
}

/** Planning lookup (5a): free public NSW services; fills empty fields unconfirmed and lists differences. */
export async function lookUpPlanningAction(siteId: string): Promise<LookupResult> {
  const { actor, db } = await context();
  return runPlanningLookup(db, actor, str(siteId), serverFetch);
}

export async function decidePlanningAction(siteId: string, token: string, runId: string, field: string, decision: string): Promise<SaveResult> {
  const { actor, db } = await context();
  const d = decision === "accept" ? "accept" : decision === "reject" ? "reject" : null;
  if (!d) return { ok: false, error: "Unknown decision." };
  return decideProposal(db, actor, str(siteId), str(token), str(runId), str(field), d);
}

export async function setStatusAction(siteId: string, token: string, status: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return setStatus(db, actor, str(siteId), str(token), str(status));
}
