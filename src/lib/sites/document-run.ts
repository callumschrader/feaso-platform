/**
 * Documents on a site (Package C1): upload, read, review and apply, open and
 * delete. Database-taking, tested against staging with a replayed Claude.
 *
 * Every site, document, run and file operation uses the caller's RLS client,
 * so the database decides who may do it: files are for Admins and the site's
 * owner; findings for anyone who may author on a site they can read. Only the
 * spend ledger uses the secret key.
 *
 *   startUpload → the browser sends the file to its one-time link →
 *   finishUpload (checks the real contents) → startRead (counts, reserves) →
 *   executeRead (after the response) → applyReview / undoReview
 *
 * Reading never changes the site. Contents, names and quotes are never logged.
 */
import { createHash, randomUUID } from "node:crypto";
import { isHeld } from "../pathways/held.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { documentRequest, readDocument, worstCaseAud, DOCUMENT_MODEL, type CountFn } from "../documents/call.ts";
import { BUCKET, isKind, isMime, MAX_FILES, OPEN_SECONDS, parsePages, sniff, storagePath, uploadProblem, type DocumentKind, type DocumentMime } from "../documents/files.ts";
import { keepPages, pdfPages } from "../documents/pdf.ts";
import { isMoneyKind, moneyPromptVersion, validateMoney } from "../documents/money.ts";
import { DOCUMENT_PROMPT_VERSION } from "../documents/prompt.ts";
import { SERVICES_PROMPT_VERSION, validateServices } from "../documents/services.ts";
import { validateDocument } from "../documents/validate.ts";
import { CallError, type ClaudeFn } from "../research/call.ts";
import { refusedMessage, STALE_RESERVATION_MINUTES } from "../spend/budget.ts";
import { releaseSpend, reserveSpend, settleSpend } from "../spend/ledger.ts";
import { NO_USAGE, type CallUsage } from "../spend/pricing.ts";
import { fileGone } from "./document-files.ts";
import { decideRows, DOCUMENT_SCHEMA, parseDecisions, readStepDocument, reviewOf, undoRow, type ApplyPlan, type ReviewFigures, type StepDocument } from "./document-review.ts";
import { versionToken } from "./edit.ts";
import { siteGates } from "./gates.ts";
import { isUuid, loadSiteBundle } from "./load.ts";
import { evaluateSite, verdictFor } from "./results.ts";
import { CONFLICT, editProblem, guardedUpdate, loadForEdit, mayEdit, NOT_ALLOWED, NOT_FOUND, refreshResults, runSave, type Actor, type SaveResult } from "./save.ts";
import { DOCUMENT_COLUMNS, type DocumentRow, type Json, type SiteBundle } from "./types.ts";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const AGAIN = "Something went wrong. Try again.";
export const NO_FILE = "That file is no longer here.";
export const READING = "This document is already being read.";
export const CONFIRM_PROPERTY = "Confirm the document is for this property first.";
/** An upload that never finished is cleared after this long: past the 2 hours its link works, so the file can't arrive later with no row. */
const ABANDONED_MS = 3 * 60 * 60_000;

/** The site, if this person may work with its documents. `reading`: opening a file, which an archived site still allows. */
async function editable(db: SupabaseClient, actor: Actor, siteId: string, reading = false): Promise<{ ok: true; bundle: SiteBundle } | Fail> {
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!bundle || bundle.site.org_id !== actor.orgId) return fail(NOT_FOUND);
  const problem = reading ? (mayEdit(actor, bundle) ? null : NOT_ALLOWED) : editProblem(actor, bundle);
  return problem ? fail(problem) : { ok: true, bundle };
}

async function documentOf(db: SupabaseClient, siteId: string, documentId: string): Promise<DocumentRow | null> {
  if (!isUuid(documentId)) return null;
  const r = await db.from("site_documents").select(DOCUMENT_COLUMNS).eq("id", documentId).eq("site_id", siteId).maybeSingle();
  return r.error ? null : ((r.data as unknown as DocumentRow | null) ?? null);
}

/** Removes the file (if any), then its row. False when the file is still there. */
async function discard(db: SupabaseClient, doc: Pick<DocumentRow, "id" | "storage_path">): Promise<boolean> {
  const gone = await db.storage.from(BUCKET).remove([doc.storage_path]);
  if (gone.error) return false;
  return !(await db.from("site_documents").delete().eq("id", doc.id).select("id")).error;
}

/* ------------------------------------------------------------------ */
/* Upload                                                               */
/* ------------------------------------------------------------------ */

export type UploadStart = { ok: true; documentId: string; url: string } | Fail;

export async function startUpload(db: SupabaseClient, actor: Actor, siteId: string, file: { kind: unknown; mime: unknown; size: unknown }, now = new Date()): Promise<UploadStart> {
  if (!isKind(file.kind)) return fail("Choose what the document is.");
  const problem = uploadProblem(file.mime, file.size);
  if (problem || !isMime(file.mime)) return fail(problem ?? AGAIN);
  const site = await editable(db, actor, siteId);
  if (!site.ok) return site;
  const had = await db.from("site_documents").select(DOCUMENT_COLUMNS).eq("site_id", siteId).neq("status", "deleted");
  if (had.error) return fail(AGAIN);
  let count = 0;
  for (const d of had.data as unknown as DocumentRow[]) {
    const abandoned = d.status === "uploading" && now.getTime() - Date.parse(d.created_at) > ABANDONED_MS;
    if (!abandoned || !(await discard(db, d))) count++;
  }
  if (count >= MAX_FILES) return fail(`This site already has ${MAX_FILES} files. Delete one first.`);
  const id = randomUUID();
  const path = storagePath(actor.orgId, siteId, id, file.mime);
  const row = await db.from("site_documents").insert({ id, org_id: actor.orgId, site_id: siteId, uploaded_by: actor.userId, kind: file.kind, mime_type: file.mime, size_bytes: file.size, storage_path: path }).select("id");
  if (row.error) {
    console.error("document row failed:", row.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (link.error) {
    await discard(db, { id, storage_path: path });
    return fail(AGAIN);
  }
  return { ok: true, documentId: id, url: link.data.signedUrl };
}

const download = async (db: SupabaseClient, path: string): Promise<Uint8Array | null> => {
  const f = await db.storage.from(BUCKET).download(path);
  return f.data ? new Uint8Array(await f.data.arrayBuffer()) : null;
};

/** Checks what actually arrived. Anything that isn't a good file of the declared type is removed. */
export async function finishUpload(db: SupabaseClient, actor: Actor, siteId: string, documentId: string): Promise<{ ok: true; pages: number } | Fail> {
  const site = await editable(db, actor, siteId);
  if (!site.ok) return site;
  const doc = await documentOf(db, siteId, documentId);
  if (!doc || doc.status === "deleted") return fail(NO_FILE);
  if (doc.status === "stored") return { ok: true, pages: doc.page_count ?? 1 };
  const refuse = async (error: string) => {
    await discard(db, doc);
    return fail(error);
  };
  const bytes = await download(db, doc.storage_path);
  if (!bytes) return refuse("The file didn't arrive. Upload it again.");
  const mime = doc.mime_type as DocumentMime;
  if (sniff(bytes) !== mime) return refuse("That isn't a PDF, PNG or JPG, whatever its name says.");
  const size = uploadProblem(mime, bytes.length);
  if (size) return refuse(size);
  let pages = 1;
  if (mime === "application/pdf") {
    const opened = await pdfPages(bytes);
    if (!opened.ok) return refuse(opened.error);
    pages = opened.pages;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const same = await db.from("site_documents").select("id").eq("site_id", siteId).eq("sha256", sha256).eq("status", "stored").limit(1);
  if (same.data?.length) return refuse("This file is already on the site.");
  if (!(await guardedUpdate(db, "site_documents", doc.id, doc.updated_at, { status: "stored", size_bytes: bytes.length, page_count: pages, sha256 }))) return fail(AGAIN);
  return { ok: true, pages };
}

/* ------------------------------------------------------------------ */
/* Open and delete                                                      */
/* ------------------------------------------------------------------ */

/** A link that works for 60 seconds. Recorded in the audit log first: no record, no link. */
export async function openDocument(db: SupabaseClient, actor: Actor, siteId: string, documentId: string): Promise<{ ok: true; url: string } | Fail> {
  const site = await editable(db, actor, siteId, true);
  if (!site.ok) return site;
  const doc = await documentOf(db, siteId, documentId);
  if (doc?.status !== "stored") return fail(NO_FILE);
  const audit = await db.rpc("log_event", { p_org_id: actor.orgId, p_action: "export", p_entity: "site_documents", p_entity_id: doc.id, p_detail: { event: "open_file", site_id: siteId, kind: doc.kind } });
  if (audit.error) {
    console.error("document open audit failed:", audit.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(BUCKET).createSignedUrl(doc.storage_path, OPEN_SECONDS);
  return link.error ? fail(NO_FILE) : { ok: true, url: link.data.signedUrl };
}

/** "Delete file, keep findings": the file goes for good; what it gave the site stays. */
export async function deleteDocument(db: SupabaseClient, actor: Actor, siteId: string, documentId: string, now = new Date()): Promise<SaveResult> {
  const site = await editable(db, actor, siteId);
  if (!site.ok) return site;
  const doc = await documentOf(db, siteId, documentId);
  if (!doc) return fail(NO_FILE);
  if (doc.status === "deleted") return { ok: true };
  const gone = await db.storage.from(BUCKET).remove([doc.storage_path]);
  if (gone.error || !(await fileGone(db, doc.storage_path))) return fail("Couldn't delete the file. Try again.");
  const r = await db.from("site_documents").update({ status: "deleted", file_deleted_at: now.toISOString(), file_deleted_by: actor.userId }).eq("id", doc.id).select("id");
  return r.error || !r.data.length ? fail(AGAIN) : { ok: true };
}

/* ------------------------------------------------------------------ */
/* Reading                                                              */
/* ------------------------------------------------------------------ */

export type ReadStart = { ok: true; runId: string; usageId: string } | Fail;

const orgRate = async (secret: SupabaseClient, orgId: string): Promise<number | null> => {
  const r = await secret.from("organisations").select("usd_aud_rate").eq("id", orgId).maybeSingle();
  const n = Number(r.data?.usd_aud_rate);
  return r.error || !(n > 0) ? null : n;
};

const versionOf = (kind: DocumentKind): string => (kind === "byda" ? SERVICES_PROMPT_VERSION : isMoneyKind(kind) ? moneyPromptVersion(kind) : DOCUMENT_PROMPT_VERSION);

async function requestFor(db: SupabaseClient, doc: DocumentRow, pages: readonly number[]) {
  const bytes = await download(db, doc.storage_path);
  if (!bytes) return null;
  const mime = doc.mime_type as DocumentMime;
  const send = mime === "application/pdf" ? await keepPages(bytes, pages) : bytes;
  // Loaded only for a BYDA response, so nothing else carries the renderer. A plan that can't be drawn is still read as a PDF.
  const plans = doc.kind === "byda" && mime === "application/pdf" ? await import("../documents/render.ts").then((r) => r.planImages(send)).catch((e) => (console.error("plan pages not drawn:", e instanceof Error ? e.name : "unknown"), [])) : [];
  return documentRequest(doc.kind as DocumentKind, mime, Buffer.from(send).toString("base64"), pages.length, plans);
}

/** Counts the tokens (free), reserves the worst case, and records the run. Nothing is spent here. */
export async function startRead(db: SupabaseClient, secret: SupabaseClient, count: CountFn, actor: Actor, siteId: string, documentId: string, pageText: unknown, now = new Date()): Promise<ReadStart> {
  const site = await editable(db, actor, siteId);
  if (!site.ok) return site;
  const doc = await documentOf(db, siteId, documentId);
  if (doc?.status !== "stored") return fail(NO_FILE);
  const chosen = parsePages(pageText, doc.page_count ?? 1);
  if (!chosen.ok) return chosen;
  const going = await db.from("research_runs").select("updated_at").eq("document_id", doc.id).eq("status", "running");
  if (going.error) return fail(AGAIN);
  if (going.data.some((r) => now.getTime() - Date.parse(r.updated_at as string) <= STALE_RESERVATION_MINUTES * 60_000)) return fail(READING);

  let amount: number;
  try {
    const [request, rate] = await Promise.all([requestFor(db, doc, chosen.pages), orgRate(secret, actor.orgId)]);
    if (!request) return fail(NO_FILE);
    if (!rate) return fail(AGAIN);
    amount = worstCaseAud(await count(request), rate, doc.kind as DocumentKind);
  } catch (e) {
    // The message could quote the request: only the kind of error is logged.
    console.error("document count failed:", e instanceof Error ? e.name : "unknown");
    return fail("Claude couldn't open this document. Try fewer pages, or a clearer copy.");
  }
  const run = await db
    .from("research_runs")
    .insert({ org_id: actor.orgId, site_id: siteId, kind: "document", document_id: doc.id, started_at: now.toISOString(), status: "running", model: DOCUMENT_MODEL, inputs: { kind: "document", promptVersion: versionOf(doc.kind as DocumentKind), pages: chosen.pages } })
    .select("id")
    .single();
  if (run.error) {
    console.error("document run create failed:", run.error.code);
    return fail(AGAIN);
  }
  const runId = run.data.id as string;
  const r = await reserveSpend(secret, { orgId: actor.orgId, siteId, runId, userId: actor.userId, kind: "document", amountAud: amount });
  if (!r.ok) {
    await db.from("research_runs").update({ status: "failed", error: r.refused ? "Research budget used." : "Budget check failed.", finished_at: new Date().toISOString() }).eq("id", runId);
    return fail(r.refused ? refusedMessage(actor.role === "admin", r, amount) : r.error);
  }
  return { ok: true, runId, usageId: r.usageId };
}

/** The paid read. Always settles at the actual cost, or releases when no call was made. Never throws, never changes the site. */
export async function executeRead(db: SupabaseClient, secret: SupabaseClient, send: ClaudeFn, actor: Actor, siteId: string, runId: string, usageId: string): Promise<"ok" | "partial" | "failed"> {
  let usage: CallUsage = NO_USAGE;
  let model: string = DOCUMENT_MODEL;
  let called = false;
  let end: { status: "ok" | "partial" | "failed"; error: string | null; step: StepDocument | null } = { status: "failed", error: "The document couldn't be read.", step: null };
  try {
    const run = await db.from("research_runs").select("document_id, inputs").eq("id", runId).eq("site_id", siteId).maybeSingle();
    const doc = run.data?.document_id ? await documentOf(db, siteId, run.data.document_id as string) : null;
    const pages = ((run.data?.inputs as { pages?: number[] } | null)?.pages ?? []) as number[];
    const request = doc?.status === "stored" ? await requestFor(db, doc, pages) : null;
    if (!doc || !request) end.error = NO_FILE;
    else {
      called = true;
      const r = await readDocument(send, request);
      ({ usage, model } = r);
      const kind = doc.kind as DocumentKind;
      const base = { schema: DOCUMENT_SCHEMA, model: r.model, fallbackModel: r.fallbackModel, kind, pages, review: null } as const;
      let step: StepDocument;
      let issues: string[] | null = null;
      if (isMoneyKind(kind)) {
        // A quote, term sheet, report (C2a) or appraisal (D2).
        const checked = r.answer ? validateMoney(r.answer, pages, kind) : null;
        issues = checked?.issues ?? null;
        step = { ...base, promptVersion: moneyPromptVersion(kind), output: null, money: checked?.output ?? null, issues: checked?.issues ?? [] };
      } else {
        const checked = r.answer ? (kind === "byda" ? validateServices : validateDocument)(r.answer, pages) : null;
        issues = checked?.issues ?? null;
        step = { ...base, promptVersion: versionOf(kind), output: checked?.output ?? null, issues: checked?.issues ?? [] };
      }
      end = { status: !issues ? "failed" : issues.length ? "partial" : "ok", error: r.error, step };
    }
  } catch (e) {
    if (e instanceof CallError) ({ usage, model } = e);
    console.error("document read failed:", e instanceof Error ? e.name : "unknown");
  }
  try {
    if (called && usage.byModel.length) {
      const s = await settleSpend(secret, usageId, model, usage, (await orgRate(secret, actor.orgId)) ?? 1.55);
      if (!s.ok) console.error("document settle failed");
    } else await releaseSpend(secret, usageId);
    const w = await db.from("research_runs").update({ status: end.status, error: end.error, finished_at: new Date().toISOString(), ...(end.step ? { step_document: end.step as unknown as Json, model } : {}) }).eq("id", runId).select("id");
    if (w.error) console.error("document run update failed:", w.error.code);
    const audit = await db.rpc("log_event", { p_org_id: actor.orgId, p_action: "research", p_entity: "research_runs", p_entity_id: runId, p_detail: { step: "document", status: end.status } });
    if (audit.error) console.error("document run audit failed:", audit.error.code);
    // The Sites list counts findings waiting for review.
    await refreshResults(db, siteId);
  } catch (e) {
    console.error("document finish failed:", e instanceof Error ? e.name : "unknown");
  }
  return end.status;
}

/* ------------------------------------------------------------------ */
/* Review and apply                                                     */
/* ------------------------------------------------------------------ */

export type Figures = ReviewFigures;

/** The four figures shown above Apply. */
export function figuresOf(bundle: SiteBundle, now: Date): Figures {
  const r = evaluateSite(bundle, now);
  const ev = siteGates(bundle, r).evaluation;
  const best = ev?.state === "evaluated" ? ev.options.find((o) => o.key === ev.recommended) : undefined;
  return { verdict: verdictFor(r.summary, bundle.scenario?.mode ?? "full"), incomplete: r.status === "incomplete", marginOnCost: r.summary?.marginOnCost ?? null, maxOffer: r.summary?.residualLandValue ?? null, pathway: best?.label ?? (ev?.state === "evaluated" && ev.options.some((o) => isHeld(o) && o.money) ? "No recommendation yet" : null) };
}

type Reading = { ok: true; bundle: SiteBundle; step: StepDocument & { output: NonNullable<StepDocument["output"]> }; run: { id: string; updated_at: string } };

/** The reading as stored, against the site the person was looking at. The browser sends only decisions. */
async function reading(db: SupabaseClient, actor: Actor, siteId: string, token: string, runId: string): Promise<Reading | Fail> {
  const loaded = await loadForEdit(db, actor, siteId, token);
  if (!loaded.ok) return loaded.result as Fail;
  if (!isUuid(runId)) return fail(NO_FILE);
  const run = await db.from("research_runs").select("id, updated_at, step_document").eq("id", runId).eq("site_id", siteId).eq("kind", "document").maybeSingle();
  const step = readStepDocument(run.data?.step_document);
  if (run.error || !run.data || !step?.output) return fail("This reading is no longer here.");
  const full = await loadSiteBundle(db, siteId, { includeResearch: true });
  // Read again for the lookup and the documents: still the version the person was looking at.
  if (!full || versionToken(full) !== token) return fail(CONFLICT);
  return { ok: true, bundle: full, step: { ...step, output: step.output }, run: run.data as { id: string; updated_at: string } };
}

async function writeReview(db: SupabaseClient, siteId: string, r: Reading, p: ApplyPlan, now: Date): Promise<SaveResult> {
  if (Object.keys(p.patch).length && !(await guardedUpdate(db, "sites", siteId, r.bundle.site.updated_at, p.patch))) return fail(CONFLICT);
  const marked = await guardedUpdate(db, "research_runs", r.run.id, r.run.updated_at, { step_document: { ...r.step, review: p.record } as unknown as Json });
  await refreshResults(db, siteId, now);
  return marked ? { ok: true } : fail(CONFLICT);
}

export const ALREADY_DECIDED = "These findings have already been reviewed.";
export const CHANGED_SINCE = "This value has been changed since, so there's nothing to undo here. Edit it on Site and planning.";

/** Saves the decisions sent, each with its own Undo and before and after figures (D1). Findings left out stay to be decided. */
export function applyReview(db: SupabaseClient, actor: Actor, siteId: string, token: string, runId: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const r = await reading(db, actor, siteId, token, runId);
    if (!r.ok) return r;
    const { review: had, output } = r.step;
    const review = reviewOf(r.bundle, output);
    const sent = (raw as { decisions?: unknown } | null)?.decisions;
    if ((had && !had.left) || Object.keys(sent ?? {}).some((id) => had?.items.some((i) => i.id === id))) return fail(ALREADY_DECIDED);
    const parsed = parseDecisions(sent, review.items);
    if (!parsed.ok) return { ok: false, error: "Some findings need a decision.", errors: parsed.errors };
    const decided = Object.values(parsed.decisions);
    if (!decided.length) return fail("Accept or reject a finding first.");
    if (decided.some((d) => d.accept) && review.match !== "match" && (raw as { propertyConfirmed?: unknown }).propertyConfirmed !== true) return fail(CONFIRM_PROPERTY);
    return writeReview(db, siteId, r, decideRows(r.bundle, output, had, parsed.decisions, { runId, userId: actor.userId, at: now.toISOString() }, (b) => figuresOf(b, now)), now);
  });
}

/** Undo beside a decided finding: the site gets back what it had, unless the value has been edited since. */
export function undoReview(db: SupabaseClient, actor: Actor, siteId: string, token: string, runId: string, itemId: string, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const r = await reading(db, actor, siteId, token, runId);
    if (!r.ok) return r;
    const p = r.step.review ? undoRow(r.bundle, r.step.output, r.step.review, itemId, { userId: actor.userId, at: now.toISOString() }) : null;
    return p ? writeReview(db, siteId, r, p, now) : fail(CHANGED_SINCE);
  });
}
