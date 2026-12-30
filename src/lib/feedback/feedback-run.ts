/**
 * Sending, reading and answering feedback. Takes the caller's RLS client:
 * the database decides who may do what (senders their own, Admins the rest).
 * Tested against staging (tests/db/feedback.test.ts).
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { OPEN_SECONDS, sniff } from "../documents/files.ts";
import { browserOf, FEEDBACK_BUCKET, parseDecision, parseFeedback, screenshotProblem, sydneyDayStart, type FeedbackStatus, type FeedbackType, type Filters, type Importance } from "./feedback.ts";

export type Actor = { orgId: string; userId: string };
type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const AGAIN = "Something went wrong. Try again.";
const GONE = "That feedback isn't there any more. Reload the page.";
export const FEEDBACK_CONFLICT = "Someone else changed this item. Reload to see it.";
export const PICKED_UP = "An Admin has already looked at this, so it can't be deleted.";
export const LIST_MAX = 200;

const COLUMNS =
  "id, created_at, updated_at, created_by, type, importance, description, page, site_id, site_name, stage, step, app_version, browser, screen, status, status_at, reply, reply_at, reply_seen_at, screenshot_state";

export type FeedbackRow = {
  id: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  type: FeedbackType;
  importance: Importance;
  description: string;
  page: string;
  site_id: string | null;
  site_name: string | null;
  stage: string | null;
  step: string | null;
  app_version: string | null;
  browser: string | null;
  screen: string | null;
  status: FeedbackStatus;
  status_at: string | null;
  reply: string | null;
  reply_at: string | null;
  reply_seen_at: string | null;
  screenshot_state: "uploading" | "stored" | "removed" | null;
};

/* ------------------------------------------------------------------ */
/* Sending                                                              */
/* ------------------------------------------------------------------ */

export async function sendFeedback(db: SupabaseClient, actor: Actor, raw: unknown, userAgent: string): Promise<{ ok: true; id: string } | Fail> {
  const p = parseFeedback(raw);
  if (!p.ok) return p;
  const v = p.value;
  // A site the sender can't read (or that's gone) is left off; the page is kept.
  const site = v.siteId ? await db.from("sites").select("id").eq("id", v.siteId).eq("org_id", actor.orgId).maybeSingle() : null;
  const id = randomUUID();
  const r = await db.from("feedback").insert({
    id,
    org_id: actor.orgId,
    type: v.type,
    importance: v.importance,
    description: v.description,
    page: v.page,
    site_id: (site?.data?.id as string | undefined) ?? null,
    step: v.step,
    app_version: v.version,
    browser: browserOf(userAgent),
    screen: v.screen,
  });
  if (r.error) {
    console.error("feedback save failed:", r.error.code);
    return fail(r.error.code === "P0001" ? "That's the most feedback one person can send in a day. Try again tomorrow." : AGAIN);
  }
  return { ok: true, id };
}

const pathOf = async (db: SupabaseClient, id: string) => {
  const r = await db.from("feedback").select("status, created_by, screenshot_path, screenshot_mime, screenshot_state").eq("id", id).maybeSingle();
  return r.error ? null : (r.data as { status: string; created_by: string | null; screenshot_path: string | null; screenshot_mime: string | null; screenshot_state: string | null } | null);
};

/** Removes the file, then says so on the row. False when the file may still be there. */
async function discard(db: SupabaseClient, id: string, path: string): Promise<boolean> {
  if ((await db.storage.from(FEEDBACK_BUCKET).remove([path])).error) return false;
  // The storage service reports nothing removed without an error, so look.
  const cut = path.lastIndexOf("/");
  const left = await db.storage.from(FEEDBACK_BUCKET).list(path.slice(0, cut), { search: path.slice(cut + 1) });
  if (left.error || left.data.length) return false;
  return !(await db.rpc("clear_feedback_screenshot", { p_id: id })).error;
}

export async function startScreenshot(db: SupabaseClient, id: string, file: { mime: unknown; size: unknown }): Promise<{ ok: true; url: string } | Fail> {
  const problem = screenshotProblem(file.mime, file.size);
  if (problem) return fail(problem);
  // A try that didn't finish is cleared first.
  const had = await pathOf(db, id);
  if (!had) return fail(GONE);
  if (had.screenshot_state === "uploading" && had.screenshot_path && !(await discard(db, id, had.screenshot_path))) return fail(AGAIN);
  const start = await db.rpc("start_feedback_screenshot", { p_id: id, p_mime: file.mime, p_size: file.size });
  if (start.error) return fail(AGAIN);
  const link = await db.storage.from(FEEDBACK_BUCKET).createSignedUploadUrl(start.data as string);
  return link.error ? fail(AGAIN) : { ok: true, url: link.data.signedUrl };
}

/** Checks what actually arrived. Anything that isn't the image it said is removed. */
export async function finishScreenshot(db: SupabaseClient, id: string): Promise<{ ok: true } | Fail> {
  const row = await pathOf(db, id);
  if (row?.screenshot_state === "stored") return { ok: true };
  if (!row?.screenshot_path) return fail(GONE);
  const refuse = async (error: string) => {
    await discard(db, id, row.screenshot_path!);
    return fail(error);
  };
  // A second try has the same path: without the nonce, storage can hand back the first file from its cache.
  const f = await db.storage.from(FEEDBACK_BUCKET).download(row.screenshot_path, { cacheNonce: randomUUID() });
  if (!f.data) return refuse("The screenshot didn't arrive.");
  const bytes = new Uint8Array(await f.data.arrayBuffer());
  if (sniff(bytes) !== row.screenshot_mime) return refuse("The screenshot isn't a PNG or JPG, whatever its name says.");
  const problem = screenshotProblem(row.screenshot_mime, bytes.length);
  if (problem) return refuse(problem);
  return (await db.rpc("finish_feedback_screenshot", { p_id: id, p_size: bytes.length })).error ? fail(AGAIN) : { ok: true };
}

/** A 60-second link, recorded first. */
export async function openScreenshot(db: SupabaseClient, actor: Actor, id: string): Promise<{ ok: true; url: string } | Fail> {
  const row = await pathOf(db, id);
  if (row?.screenshot_state !== "stored" || !row.screenshot_path) return fail("The screenshot isn't there any more.");
  const audit = await db.rpc("log_event", { p_org_id: actor.orgId, p_action: "export", p_entity: "feedback", p_entity_id: id, p_detail: { event: "open_screenshot" } });
  if (audit.error) {
    console.error("screenshot open audit failed:", audit.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(FEEDBACK_BUCKET).createSignedUrl(row.screenshot_path, OPEN_SECONDS);
  return link.error ? fail(AGAIN) : { ok: true, url: link.data.signedUrl };
}

/* ------------------------------------------------------------------ */
/* My feedback                                                          */
/* ------------------------------------------------------------------ */

export async function loadMine(db: SupabaseClient, actor: Actor): Promise<FeedbackRow[] | null> {
  // An Admin can read everyone's, so the sender is always asked for.
  const r = await db.from("feedback").select(COLUMNS).eq("org_id", actor.orgId).eq("created_by", actor.userId).order("created_at", { ascending: false }).limit(LIST_MAX);
  return r.error ? null : (r.data as unknown as FeedbackRow[]);
}

/** Replies the sender hasn't read. */
export async function unreadReplies(db: SupabaseClient, actor: Actor): Promise<number> {
  const r = await db.from("feedback").select("id", { count: "exact", head: true }).eq("org_id", actor.orgId).eq("created_by", actor.userId).not("reply_at", "is", null).is("reply_seen_at", null);
  return r.error ? 0 : (r.count ?? 0);
}

/** The newest unread reply shown, exactly as the database gave it; null when there are none. */
export function newestReply(rows: Pick<FeedbackRow, "reply_at" | "reply_seen_at">[]): string | null {
  const at = rows.flatMap((r) => (r.reply_at && !r.reply_seen_at ? [r.reply_at] : []));
  return at.sort((a, b) => Date.parse(b) - Date.parse(a) || (a < b ? 1 : -1))[0] ?? null;
}

/**
 * Marks replies read up to the newest one shown, so one that lands meanwhile
 * stays unread. By the reply's own time, never this server's clock (it can be
 * behind the database's) or a Date (it drops the microseconds).
 */
export async function markSeen(db: SupabaseClient, actor: Actor, upTo: string): Promise<boolean> {
  if (Number.isNaN(Date.parse(upTo))) return false;
  return !(await db.rpc("mark_feedback_seen", { p_org: actor.orgId, p_before: upTo })).error;
}

export async function deleteMine(db: SupabaseClient, actor: Actor, id: string): Promise<{ ok: true } | Fail> {
  const row = await pathOf(db, id);
  if (!row || row.created_by !== actor.userId) return fail(GONE);
  if (row.status !== "new") return fail(PICKED_UP);
  if (row.screenshot_path && !(await discard(db, id, row.screenshot_path))) return fail(AGAIN);
  const r = await db.from("feedback").delete().eq("id", id).select("id");
  if (r.error) return fail(AGAIN);
  return r.data.length ? { ok: true } : fail(PICKED_UP);
}

/* ------------------------------------------------------------------ */
/* Admin                                                                */
/* ------------------------------------------------------------------ */

export async function loadFeedback(db: SupabaseClient, orgId: string, f: Filters): Promise<{ rows: FeedbackRow[]; total: number } | null> {
  let q = db.from("feedback").select(COLUMNS, { count: "exact" }).eq("org_id", orgId);
  if (f.status) q = q.eq("status", f.status);
  if (f.type) q = q.eq("type", f.type);
  if (f.importance) q = q.eq("importance", f.importance);
  if (f.user) q = q.eq("created_by", f.user);
  if (f.from) q = q.gte("created_at", sydneyDayStart(f.from));
  if (f.to) q = q.lt("created_at", sydneyDayStart(f.to, 1));
  const r = await q.order("created_at", { ascending: false }).limit(LIST_MAX);
  if (r.error) {
    console.error("feedback list failed:", r.error.code);
    return null;
  }
  return { rows: r.data as unknown as FeedbackRow[], total: r.count ?? r.data.length };
}

export async function countNew(db: SupabaseClient, orgId: string): Promise<number> {
  const r = await db.from("feedback").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "new");
  return r.error ? 0 : (r.count ?? 0);
}

/** The status and the one reply. Refused when another Admin changed the item first. */
export async function decide(db: SupabaseClient, id: string, raw: { status: unknown; reply: unknown }, seen: string): Promise<{ ok: true } | Fail> {
  const d = parseDecision(raw);
  if (!d.ok) return d;
  const r = await db.from("feedback").update({ status: d.status, reply: d.reply }).eq("id", id).eq("updated_at", seen).select("id");
  if (r.error) {
    console.error("feedback answer failed:", r.error.code);
    return fail(AGAIN);
  }
  return r.data.length ? { ok: true } : fail(FEEDBACK_CONFLICT);
}

/** An Admin takes a screenshot away; the feedback stays. */
export async function removeScreenshot(db: SupabaseClient, id: string): Promise<{ ok: true } | Fail> {
  const row = await pathOf(db, id);
  if (!row?.screenshot_path) return fail(GONE);
  return (await discard(db, id, row.screenshot_path)) ? { ok: true } : fail(AGAIN);
}
