"use server";

import { after } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { claudeConfigured, serverDocumentClaude } from "@/lib/research/client.server";
import { applyReview, deleteDocument, executeRead, finishUpload, openDocument, startRead, startUpload, undoReview, type UploadStart } from "@/lib/sites/document-run";
import { applyAppraisal, applyQuote, applyTerms, previewContributions, previewQuote, previewTerms, removeAppraisal, saveContributions, setAsideReading, undoContributions, undoQuote, undoTerms, type MoneyPreview, type TermsPreview } from "@/lib/sites/money-run";
import { serverFetch } from "@/lib/planning/server-fetch";
import { previewFloodMap, previewPlan, previewPole, previewProposedLots, previewStreetLots, removeEvidence, saveBydaDone, saveFloodMap, savePlan, savePole, saveProposedLots, saveStreetLots, surveyStreetLots, type EvidencePreview } from "@/lib/sites/evidence-run";
import { openPack, saveOffer, savePack } from "@/lib/sites/offer-run";
import type { SaveResult } from "@/lib/sites/save";
import type { StreetLots } from "@/lib/sites/site-evidence";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Documents on Prior to offer (Package C1). Each action checks the signed-in
 * user, then runs the tested logic with their own RLS client. Only the spend
 * ledger uses the secret key.
 */
async function context() {
  const user = await requireUser();
  return { actor: { userId: user.id, orgId: user.membership.orgId, role: user.membership.role }, db: await createSupabaseServerClient() };
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
type Failed = { ok: false; error: string };

export async function startUploadAction(siteId: string, file: { kind: string; mime: string; size: number }): Promise<UploadStart> {
  const { actor, db } = await context();
  return startUpload(db, actor, str(siteId), { kind: file?.kind, mime: file?.mime, size: file?.size });
}

export async function finishUploadAction(siteId: string, documentId: string): Promise<{ ok: true; pages: number } | Failed> {
  const { actor, db } = await context();
  return finishUpload(db, actor, str(siteId), str(documentId));
}

/** Reserves the worst case and returns; the read carries on after the response, and the page polls. */
export async function readDocumentAction(siteId: string, documentId: string, pages: string): Promise<{ ok: true } | Failed> {
  const { actor, db } = await context();
  if (!claudeConfigured()) return { ok: false, error: "Reading documents isn't set up on this server." };
  const secret = createSupabaseAdminClient();
  const claude = serverDocumentClaude();
  const started = await startRead(db, secret, claude.count, actor, str(siteId), str(documentId), str(pages));
  if (!started.ok) return started;
  after(async () => {
    await executeRead(db, secret, claude.send, actor, str(siteId), started.runId, started.usageId);
  });
  return { ok: true };
}

/** A link to the file that works for 60 seconds (audited). */
export async function openDocumentAction(siteId: string, documentId: string): Promise<{ ok: true; url: string } | Failed> {
  const { actor, db } = await context();
  return openDocument(db, actor, str(siteId), str(documentId));
}

export async function deleteDocumentAction(siteId: string, documentId: string): Promise<{ ok: true } | Failed> {
  const { actor, db } = await context();
  return deleteDocument(db, actor, str(siteId), str(documentId));
}

export async function applyReviewAction(siteId: string, token: string, runId: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return applyReview(db, actor, str(siteId), str(token), str(runId), request);
}

export async function undoReviewAction(siteId: string, token: string, runId: string, itemId: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return undoReview(db, actor, str(siteId), str(token), str(runId), str(itemId));
}

/* ---------------- The offer pack (C3) ---------------- */

export async function saveOfferAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveOffer(db, actor, str(siteId), str(token), request);
}

export async function savePackAction(siteId: string, token: string): Promise<{ ok: true; id: string; version: number } | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return savePack(db, actor, str(siteId), str(token));
}

/** A link to a pack's PDF that works for 60 seconds (audited). */
export async function openPackAction(siteId: string, packId: string): Promise<{ ok: true; url: string } | Failed> {
  const { actor, db } = await context();
  return openPack(db, actor, str(siteId), str(packId));
}

/* ---------------- Contributions, quotes and lender terms (C2a) ---------------- */

export async function saveContributionsAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveContributions(db, actor, str(siteId), str(token), request);
}

export async function previewContributionsAction(siteId: string, token: string, request: unknown): Promise<MoneyPreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewContributions(db, actor, str(siteId), str(token), request);
}

export async function undoContributionsAction(siteId: string, token: string): Promise<SaveResult & { kept?: string[] }> {
  const { actor, db } = await context();
  return undoContributions(db, actor, str(siteId), str(token));
}

export async function previewQuoteAction(siteId: string, token: string, request: unknown): Promise<MoneyPreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewQuote(db, actor, str(siteId), str(token), request);
}

export async function applyQuoteAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return applyQuote(db, actor, str(siteId), str(token), request);
}

export async function undoQuoteAction(siteId: string, token: string, quoteId: string): Promise<SaveResult & { kept?: string[] }> {
  const { actor, db } = await context();
  return undoQuote(db, actor, str(siteId), str(token), str(quoteId));
}

export async function previewTermsAction(siteId: string, token: string, request: unknown): Promise<TermsPreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewTerms(db, actor, str(siteId), str(token), request);
}

export async function applyTermsAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return applyTerms(db, actor, str(siteId), str(token), request);
}

export async function undoTermsAction(siteId: string, token: string): Promise<SaveResult & { kept?: string[] }> {
  const { actor, db } = await context();
  return undoTerms(db, actor, str(siteId), str(token));
}

export async function setAsideAction(siteId: string, token: string, runId: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return setAsideReading(db, actor, str(siteId), str(token), str(runId));
}

/** An appraisal or valuation behind the sale price (D2). It never changes the price. */
export async function applyAppraisalAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return applyAppraisal(db, actor, str(siteId), str(token), request);
}

export async function removeAppraisalAction(siteId: string, token: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return removeAppraisal(db, actor, str(siteId), str(token));
}

/* ---------------- Site evidence (C2b) ---------------- */

/** Surveys the street from the NSW cadastre (free). Writes nothing. */
export async function surveyStreetAction(siteId: string, token: string): Promise<{ ok: true; survey: StreetLots } | Failed> {
  const { actor, db } = await context();
  return surveyStreetLots(db, actor, str(siteId), str(token), serverFetch);
}

export async function previewStreetLotsAction(siteId: string, token: string, request: unknown): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewStreetLots(db, actor, str(siteId), str(token), request);
}

export async function saveStreetLotsAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveStreetLots(db, actor, str(siteId), str(token), request);
}

export async function previewProposedLotsAction(siteId: string, token: string, request: unknown): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewProposedLots(db, actor, str(siteId), str(token), request);
}

export async function saveProposedLotsAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveProposedLots(db, actor, str(siteId), str(token), request);
}

export async function removeEvidenceAction(siteId: string, token: string, key: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return removeEvidence(db, actor, str(siteId), str(token), str(key));
}

export async function previewFloodMapAction(siteId: string, token: string, request: unknown): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewFloodMap(db, actor, str(siteId), str(token), request);
}

export async function saveFloodMapAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveFloodMap(db, actor, str(siteId), str(token), request);
}

/* ---------------- Services and easements (D4) ---------------- */

export async function previewPoleAction(siteId: string, token: string, request: unknown): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewPole(db, actor, str(siteId), str(token), request);
}

export async function savePoleAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return savePole(db, actor, str(siteId), str(token), request);
}

export async function bydaDoneAction(siteId: string, token: string): Promise<SaveResult> {
  const { actor, db } = await context();
  return saveBydaDone(db, actor, str(siteId), str(token));
}

/* ---------------- Which contributions plan applies (D5d) ---------------- */

export async function previewPlanAction(siteId: string, token: string, request: unknown): Promise<EvidencePreview | Extract<SaveResult, { ok: false }>> {
  const { actor, db } = await context();
  return previewPlan(db, actor, str(siteId), str(token), request);
}

export async function savePlanAction(siteId: string, token: string, request: unknown): Promise<SaveResult> {
  const { actor, db } = await context();
  return savePlan(db, actor, str(siteId), str(token), request);
}
