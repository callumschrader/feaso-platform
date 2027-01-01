/** Optional two-factor: what is kept about it, its status in words and the notices. Pure, unit-tested. */
import type { User } from "@supabase/supabase-js";
import type { Role } from "./mfa.ts";

/** In app_metadata, which only the secret key writes: an Admin reset theirs, and they haven't answered yet. */
export const RESET_FLAG = "two_factor_reset";
/** In user_metadata, the person's own: they pressed "Not now" on the banner. */
export const PROMPT_FLAG = "two_factor_prompt";

type Meta = Partial<Pick<User, "app_metadata" | "user_metadata" | "factors">>;

export const twoFactorOn = (user: Meta) => (user.factors ?? []).some((f) => f.status === "verified");
export const wasReset = (user: Meta) => Boolean(user.app_metadata?.[RESET_FLAG]);
export const promptDismissed = (user: Meta) => user.user_metadata?.[PROMPT_FLAG] === "dismissed";

const ENDED = new Set(["session_not_found", "session_expired", "user_not_found", "user_banned", "bad_jwt", "no_authorization", "refresh_token_not_found", "refresh_token_already_used"]);

/** Whether Supabase's answer means the session is over. Anything else (no answer, a limit) is a failure to check. */
export function sessionEnded(error: { name?: string; code?: string }): boolean {
  return error.name === "AuthSessionMissingError" || ENDED.has(error.code ?? "");
}

/** For Admin → Users. */
export function twoFactorStatus(role: Role, user: Meta): string {
  if (twoFactorOn(user)) return "2FA on";
  if (wasReset(user)) return "2FA reset, not set up again yet";
  return role === "admin" ? "2FA needed, not set up yet" : "2FA off (optional)";
}

export type TwoFactorChange = "on" | "off" | "reset";

/** Tells the person, so a change they didn't make gets noticed. */
export function twoFactorNotice(change: TwoFactorChange, contact: string | null): { subject: string; text: string } {
  const who = contact ?? "your Admin";
  const what = {
    on: ["Two-factor authentication is now on for your JACulator account. Each new sign-in asks for a code from your authenticator app."],
    off: ["Two-factor authentication is now off for your JACulator account. Signing in no longer asks for a code."],
    reset: ["An Admin reset two-factor authentication on your JACulator account, and signed you out on every device.", "", "Next time you sign in, you'll be asked about setting it up again."],
  }[change];
  const text = [
    "Hi,",
    "",
    ...what,
    "",
    `If you didn't expect this, change your password ("Forgot password?" on the sign-in page) and contact ${who}.`,
    "",
    "JACulator is JAC Projects' property feasibility app. We only email you about your account.",
  ].join("\r\n");
  const subject = { on: "Two-factor authentication is on", off: "Two-factor authentication is off", reset: "Your two-factor authentication was reset" }[change];
  return { subject: `JACulator: ${subject}`, text };
}
