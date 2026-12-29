"use server";

import { after } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { addAddress, agreeToRead, choosePages, closeGap, confirmAreas, continueReading, correctDocument, createDraft, decide, deleteDraft, estimateAll, estimateRead, executeCouncilRead, executeSearch, finishCouncilUpload, openCouncilDocument, removeAddress, removeCouncilDocument, resetAreas, saveAreas, saveContributionsAreas, settlePlan, startCouncilRead, startCouncilUpload, startSearch, type AllEstimate, type Estimate } from "@/lib/councils/draft-run";
import { previewPublish, publish, refreshSites, type Preview } from "@/lib/councils/publish-run";
import { markChecked, setNextCheck, settleCheck, startCheck } from "@/lib/councils/recheck-run";
import type { DocType } from "@/lib/councils/slots";
import { serverFetch } from "@/lib/planning/server-fetch";
import { claudeConfigured, serverClaude, serverDocumentClaude } from "@/lib/research/client.server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Admin → Councils (Packages D5c and D5d). Each action needs an Admin with 2FA, then
 * runs the tested logic with their own RLS client. Only the spend ledger uses
 * the secret key. Only `publishAction` changes the rules sites use.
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

export async function startUploadAction(id: string, file: { name: string; mime: string; size: number }): Promise<{ ok: true; documentId: string; url: string } | Failed> {
  const { actor, db } = await context();
  return startCouncilUpload(db, actor, str(id), { name: str(file?.name), mime: file?.mime, size: file?.size });
}

/** Says what the document is, from its own text (free). */
export async function finishUploadAction(id: string, documentId: string, name: string): Promise<{ ok: true; pages: number; title: string; type: DocType } | Failed> {
  const { actor, db } = await context();
  return finishCouncilUpload(db, actor, str(id), str(documentId), str(name).slice(0, 200), serverFetch);
}

export async function correctDocumentAction(id: string, documentId: string, raw: unknown): Promise<Done> {
  const { actor, db } = await context();
  return correctDocument(db, actor, str(id), str(documentId), raw);
}

export async function choosePagesAction(id: string, documentId: string, pages: string): Promise<Done> {
  const { actor, db } = await context();
  return choosePages(db, actor, str(id), str(documentId), str(pages));
}

export async function confirmAreasAction(id: string, part: string): Promise<Done> {
  const { actor, db } = await context();
  return confirmAreas(db, actor, str(id), part);
}

export async function resetAreasAction(id: string, part: string): Promise<Done> {
  const { actor, db } = await context();
  return resetAreas(db, actor, str(id), part);
}

export async function estimateAllAction(id: string, mode: string): Promise<AllEstimate | Failed> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  return estimateAll(db, createSupabaseAdminClient(), serverDocumentClaude().count, actor, str(id), mode);
}

export async function agreeAction(id: string, shownAud: number): Promise<Done> {
  const { actor, db } = await context();
  return agreeToRead(db, actor, str(id), shownAud);
}

/** Starts the agreed batches that can run now, up to three; they carry on after the response. */
export async function continueAction(id: string, again: boolean): Promise<Done> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  const secret = createSupabaseAdminClient();
  const r = await continueReading(db, secret, actor, str(id), again === true);
  if (!r.ok) return r;
  const { send } = serverDocumentClaude();
  after(async () => {
    await Promise.all(r.started.map((x) => executeCouncilRead(db, secret, send, actor, str(id), x.id, x.usageId)));
  });
  return { ok: true };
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

/* ---------------- Publishing and rechecking (D5d) ---------------- */

export async function settlePlanAction(id: string, title: string, raw: unknown, documentId: string | null = null): Promise<Done> {
  const { actor, db } = await context();
  return settlePlan(db, actor, str(id), str(title), raw ?? null, new Date(), serverFetch, typeof documentId === "string" ? documentId : null);
}

export async function closeGapAction(id: string, text: string, closed: boolean): Promise<Done> {
  const { actor, db } = await context();
  return closeGap(db, actor, str(id), str(text), closed === true);
}

/** Every site before and after. Reads only. */
export async function previewPublishAction(raw: unknown): Promise<Preview | Failed> {
  const { actor, db } = await context();
  return previewPublish(db, actor, raw);
}

/** Only exactly what was shown. Sites' saved list values are refreshed after the response. */
export async function publishAction(raw: unknown, print: string): Promise<{ ok: true; packId: string } | Failed> {
  const { actor, db } = await context();
  const r = await publish(db, actor, raw, str(print));
  if (!r.ok) return r;
  if (r.today) after(() => refreshSites(db, actor.orgId, r.wasNewer));
  return { ok: true, packId: r.packId };
}

/** Reserves the most it could cost and returns; the search carries on after the response, and the page polls. */
export async function checkForUpdatesAction(packId: string): Promise<Done> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return NOT_SET_UP;
  const secret = createSupabaseAdminClient();
  const s = await startCheck(db, secret, actor, str(packId));
  if (!s.ok) return s;
  after(async () => {
    await executeSearch(db, secret, serverClaude(), actor, s.draftId, s.id, s.usageId);
    await settleCheck(db, actor, str(packId), s.id);
  });
  return { ok: true };
}

export async function markCheckedAction(packId: string, raw: unknown): Promise<Done> {
  const { actor, db } = await context();
  const r = await markChecked(db, actor, str(packId), raw);
  if (r.ok && r.wasNewer) after(() => refreshSites(db, actor.orgId, true));
  return r.ok ? { ok: true } : r;
}

export async function setNextCheckAction(packId: string, next: string | null): Promise<Done> {
  const { actor, db } = await context();
  return setNextCheck(db, actor, str(packId), next);
}
