"use server";

import { after } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { addAddress, createDraft, decide, deleteDraft, estimateRead, executeCouncilRead, executeSearch, finishCouncilUpload, openCouncilDocument, removeAddress, removeCouncilDocument, saveAreas, saveContributionsAreas, startCouncilRead, startCouncilUpload, startSearch, type Estimate } from "@/lib/councils/draft-run";
import { serverFetch } from "@/lib/planning/server-fetch";
import { claudeConfigured, serverClaude, serverDocumentClaude } from "@/lib/research/client.server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Admin → Councils (Package D5c). Each action needs an Admin with 2FA, then
 * runs the tested logic with their own RLS client. Only the spend ledger uses
 * the secret key. Nothing here publishes a pack.
 */
async function context() {
  const me = await requireAdmin();
  return { actor: { userId: me.id, orgId: me.membership.orgId, role: me.membership.role }, db: await createSupabaseServerClient() };
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
type Failed = { ok: false; error: string };
export type Done = { ok: true } | Failed;
const NOT_SET_UP: Failed = { ok: false, error: "Claude isn't set up on this server." };

export async function createDraftAction(raw: unknown): Promise<{ ok: true; id: string } | Failed> {
  const { actor, db } = await context();
  return createDraft(db, actor, raw);
}

export async function deleteDraftAction(id: string): Promise<Done> {
  const { actor, db } = await context();
  return deleteDraft(db, actor, str(id));
}

export async function saveAreasAction(id: string, raw: unknown): Promise<Done> {
  const { actor, db } = await context();
  return saveAreas(db, actor, str(id), raw);
}

export async function saveContributionsAreasAction(id: string, raw: unknown): Promise<Done> {
  const { actor, db } = await context();
  return saveContributionsAreas(db, actor, str(id), raw);
}

export async function addAddressAction(id: string, address: string): Promise<Done> {
  const { actor, db } = await context();
  return addAddress(db, actor, serverFetch, str(id), str(address));
}

export async function removeAddressAction(id: string, address: string): Promise<Done> {
  const { actor, db } = await context();
  return removeAddress(db, actor, str(id), str(address));
}

/** Reserves the most it could cost and returns; the search carries on after the response, and the page polls. */
export async function searchAction(id: string): Promise<Done> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  const secret = createSupabaseAdminClient();
  const started = await startSearch(db, secret, actor, str(id));
  if (!started.ok) return started;
  after(async () => {
    await executeSearch(db, secret, serverClaude(), actor, str(id), started.id, started.usageId);
  });
  return { ok: true };
}

export async function startUploadAction(id: string, file: { type: string; title: string; version: string; url: string; mime: string; size: number }): Promise<{ ok: true; documentId: string; url: string } | Failed> {
  const { actor, db } = await context();
  return startCouncilUpload(db, actor, str(id), { type: file?.type, title: file?.title, version: file?.version, url: file?.url, mime: file?.mime, size: file?.size });
}

export async function finishUploadAction(id: string, documentId: string): Promise<{ ok: true; pages: number } | Failed> {
  const { actor, db } = await context();
  return finishCouncilUpload(db, actor, str(id), str(documentId));
}

/** A link to the file that works for 60 seconds (audited). */
export async function openDocumentAction(id: string, documentId: string): Promise<{ ok: true; url: string } | Failed> {
  const { actor, db } = await context();
  return openCouncilDocument(db, actor, str(id), str(documentId));
}

export async function removeDocumentAction(id: string, documentId: string): Promise<Done> {
  const { actor, db } = await context();
  return removeCouncilDocument(db, actor, str(id), str(documentId));
}

export async function estimateAction(id: string, documentId: string, pages: string): Promise<Estimate | Failed> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  return estimateRead(db, createSupabaseAdminClient(), serverDocumentClaude().count, actor, str(id), str(documentId), pages);
}

export async function readAction(id: string, documentId: string, pages: string, shownAud: number): Promise<Done> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  const secret = createSupabaseAdminClient();
  const claude = serverDocumentClaude();
  const started = await startCouncilRead(db, secret, claude.count, actor, str(id), str(documentId), pages, shownAud);
  if (!started.ok) return started;
  after(async () => {
    await executeCouncilRead(db, secret, claude.send, actor, str(id), started.id, started.usageId);
  });
  return { ok: true };
}

/** `decision` null takes an earlier one back. */
export async function decideAction(id: string, key: string, decision: unknown): Promise<Done> {
  const { actor, db } = await context();
  return decide(db, actor, str(id), str(key), decision ?? null);
}
