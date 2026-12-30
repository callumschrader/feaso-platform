"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireAdmin, requireUser } from "@/lib/auth/session";
import { decide, deleteMine, finishScreenshot, markSeen, openScreenshot, removeScreenshot, sendFeedback, startScreenshot } from "@/lib/feedback/feedback-run";
import { isUuid } from "@/lib/sites/load";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Feedback (docs/plans/package-feedback.md). Each action checks the signed-in
 * user, then runs the tested logic with their own RLS client. Sending never
 * refreshes the page behind the form: someone may have unsaved changes there.
 */
type Failed = { ok: false; error: string };
const BAD: Failed = { ok: false, error: "Something went wrong. Reload the page and try again." };

async function context() {
  const user = await requireUser();
  return { actor: { orgId: user.membership.orgId, userId: user.id }, db: await createSupabaseServerClient() };
}
const id = (v: unknown): v is string => typeof v === "string" && isUuid(v);

export async function sendFeedbackAction(raw: { type: string; importance: string; description: string; page: string; version: string; screen: string }): Promise<{ ok: true; id: string } | Failed> {
  const { actor, db } = await context();
  return sendFeedback(db, actor, raw, (await headers()).get("user-agent") ?? "");
}

export async function startScreenshotAction(feedbackId: string, file: { mime: string; size: number }): Promise<{ ok: true; url: string } | Failed> {
  const { db } = await context();
  return id(feedbackId) ? startScreenshot(db, feedbackId, { mime: file?.mime, size: file?.size }) : BAD;
}

export async function finishScreenshotAction(feedbackId: string): Promise<{ ok: true } | Failed> {
  const { db } = await context();
  return id(feedbackId) ? finishScreenshot(db, feedbackId) : BAD;
}

export async function openScreenshotAction(feedbackId: string): Promise<{ ok: true; url: string } | Failed> {
  const { actor, db } = await context();
  return id(feedbackId) ? openScreenshot(db, actor, feedbackId) : BAD;
}

export async function markSeenAction(upTo: string): Promise<boolean> {
  const { actor, db } = await context();
  return typeof upTo === "string" && markSeen(db, actor, upTo);
}

export async function deleteMineAction(feedbackId: string): Promise<{ ok: true } | Failed> {
  const { actor, db } = await context();
  if (!id(feedbackId)) return BAD;
  const r = await deleteMine(db, actor, feedbackId);
  revalidatePath("/feedback");
  return r;
}

export async function decideAction(feedbackId: string, raw: { status: string; reply: string }, seen: string): Promise<{ ok: true } | Failed> {
  await requireAdmin();
  const { db } = await context();
  if (!id(feedbackId) || typeof seen !== "string") return BAD;
  const r = await decide(db, feedbackId, { status: raw?.status, reply: raw?.reply }, seen);
  if (r.ok) revalidatePath("/admin/feedback");
  return r;
}

export async function removeScreenshotAction(feedbackId: string): Promise<{ ok: true } | Failed> {
  await requireAdmin();
  const { db } = await context();
  if (!id(feedbackId)) return BAD;
  const r = await removeScreenshot(db, feedbackId);
  if (r.ok) revalidatePath("/admin/feedback");
  return r;
}
