/** Made-up documents on STAGING: uploaded as the browser does it, read with a replayed Claude. */
import { PDFDocument } from "pdf-lib";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentKind } from "@/lib/documents/files";
import { CERTIFICATE_ANSWER } from "@/lib/documents/test-documents";
import type { ClaudeFn } from "@/lib/research/call";
import { answerMessage } from "@/lib/research/test-claude";
import { executeRead, finishUpload, startRead, startUpload } from "@/lib/sites/document-run";
import type { Actor } from "@/lib/sites/save";
import type { World } from "./fixtures";

/** A blank PDF; `width` makes each one's contents different. */
export async function blankPdf(pages: number, width = 595): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([width, 842]);
  return d.save();
}

export async function upload(db: SupabaseClient, actor: Actor, site: string, bytes: Uint8Array, kind: DocumentKind = "certificate", mime = "application/pdf") {
  const s = await startUpload(db, actor, site, { kind, mime, size: bytes.length });
  if (!s.ok) return { ...s, documentId: null };
  const put = await fetch(s.url, { method: "PUT", headers: { "content-type": mime }, body: new Uint8Array(bytes) });
  if (!put.ok) throw new Error(`upload: ${put.status}`);
  return { ...(await finishUpload(db, actor, site, s.documentId)), documentId: s.documentId };
}

export const count = async () => 20_000;
/** Answers in order; anything past the last fails. */
export const replay = (...answers: unknown[]): ClaudeFn => async () => (answers.length ? answerMessage(answers.shift()) : Promise.reject(new Error("no more answers")));

/** A six-page certificate on the owner's site, read and waiting for review. Returns the run. */
export async function seedReadDocument(w: World, site: string, answer: unknown = CERTIFICATE_ANSWER, kind: DocumentKind = "certificate"): Promise<string> {
  const me = w.users.aAnalyst1;
  const actor: Actor = { userId: me.id, orgId: w.orgA, role: "analyst" };
  const u = await upload(me.client, actor, site, await blankPdf(6), kind);
  if (!u.ok) throw new Error(u.error);
  const r = await startRead(me.client, w.admin, count, actor, site, u.documentId!, "");
  if (!r.ok) throw new Error(r.error);
  const end = await executeRead(me.client, w.admin, replay(answer), actor, site, r.runId, r.usageId);
  if (end === "failed") throw new Error("read failed");
  return r.runId;
}
