/**
 * "Forgot password?". Pure apart from recordResetFailure, unit-tested.
 *
 * The page always says the same thing, whether or not the email has an
 * account and whether or not it could be sent. A failed send is kept on the
 * person's auth record (app_metadata: only the secret key writes it), where
 * Admins see it on the Users page.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";

export const RESET_SENT = "If that email has an account, we've sent a link.";
export const RESET_PATH = "/auth/reset";

/** Where a used link lands: a session is there, and the password comes next. */
export const RESET_READY = `${RESET_PATH}?ready=1`;

export type ResetFailure = { at: string; why: string };

/** Supabase's reason, in words an Admin can act on. */
export function resetFailureText(code: string | undefined, status: number | undefined): string {
  if (code === "email_address_not_authorized") return "Supabase's built-in email only sends to its project team. Set up email delivery to reach others.";
  if (code === "over_email_send_rate_limit" || status === 429) return "Supabase's email limit was reached. Try again in an hour.";
  return `Supabase couldn't send it (${code ?? status ?? "no reason given"}).`;
}

/** The last failed send, if none has gone through since. */
export function readResetFailure(meta: unknown): ResetFailure | null {
  const f = (meta as { reset_email_failed?: unknown } | null | undefined)?.reset_email_failed as Partial<ResetFailure> | null | undefined;
  return f && typeof f.at === "string" && !Number.isNaN(Date.parse(f.at)) && typeof f.why === "string" ? { at: f.at, why: f.why } : null;
}

/** Supabase refuses a second email to the same person within a minute: the first one went, so that's no failure. */
export function justSent(user: Pick<User, "recovery_sent_at">, now: Date): boolean {
  return !!user.recovery_sent_at && now.getTime() - Date.parse(user.recovery_sent_at) < 90_000;
}

export async function recordResetFailure(secret: SupabaseClient, user: User, failure: ResetFailure | null): Promise<void> {
  if (!failure && !readResetFailure(user.app_metadata)) return;
  const r = await secret.auth.admin.updateUserById(user.id, { app_metadata: { reset_email_failed: failure } });
  if (r.error) console.error("reset email failure not recorded:", r.error.code ?? r.error.status);
}

/** Whether this session came from an emailed link rather than a password (the JWT's `amr`). */
export function cameFromLink(amr: unknown): boolean {
  if (!Array.isArray(amr)) return false;
  const methods = amr.map((x) => (typeof x === "string" ? x : (x as { method?: unknown } | null)?.method));
  return !methods.includes("password") && methods.some((m) => m === "recovery" || m === "otp" || m === "magiclink");
}
