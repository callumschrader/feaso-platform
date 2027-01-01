/** Editing a member on Admin → Users: what was asked for, checked. Pure, unit-tested. */
import { normaliseEmail } from "./invite.ts";
import { parseTotpCode } from "./mfa.ts";

export type MemberNow = { name: string | null; email: string; isMe: boolean };
export type MemberPlan = { name: { from: string | null; to: string | null } | null; email: { from: string; to: string; code: string } | null };

const clean = (raw: unknown) => (typeof raw === "string" ? raw.trim().slice(0, 80) : "") || null;

export const OWN_EMAIL = "You can't change your own email here. Ask another Admin.";
export const STALE = "Someone else changed this person. Reload to see their details.";

/** `was…` is what the form was opened with, so a save can't undo someone else's. */
export function planMemberEdit(now: MemberNow, form: { name: unknown; nameWas: unknown; email: unknown; emailWas: unknown; code: unknown }): { ok: true; plan: MemberPlan } | { ok: false; error: string } {
  if (clean(form.nameWas) !== clean(now.name) || normaliseEmail(form.emailWas) !== now.email.toLowerCase()) return { ok: false, error: STALE };
  const to = normaliseEmail(form.email);
  if (!to) return { ok: false, error: "Enter a valid email address." };
  const moved = to !== now.email.toLowerCase();
  if (moved && now.isMe) return { ok: false, error: OWN_EMAIL };
  const code = moved ? parseTotpCode(form.code) : null;
  if (moved && !code) return { ok: false, error: "Enter the 6-digit code from your authenticator app to change an email." };
  const name = clean(form.name);
  return {
    ok: true,
    plan: {
      name: name !== clean(now.name) ? { from: now.name, to: name } : null,
      email: moved ? { from: now.email, to, code: code! } : null,
    },
  };
}

/** What the old address is told. `by` is a name, never an Admin's email. */
export function noticeText(from: string, to: string, by: string | null, contact: string | null): { subject: string; text: string } {
  const text = [
    "Hi,",
    "",
    `${by?.trim() || "An Admin"} changed your JACulator sign-in email from ${from} to ${to}. Use the new address next time you sign in.`,
    "",
    "Your password and two-factor authentication are the same as before.",
    "",
    `If you didn't expect this, contact ${contact ?? "your Admin"}.`,
    "",
    "JACulator is JAC Projects' property feasibility app. We only email you about your account.",
  ].join("\r\n");
  return { subject: "Your JACulator sign-in email has changed", text };
}

/** The same, ready to send by hand, for when the app hasn't emailed it. */
export function changeNotice(from: string, notice: { subject: string; text: string }): string {
  // An address may hold ? or &, which would end it early.
  return `mailto:${encodeURIComponent(from).replace(/%40/g, "@")}?subject=${encodeURIComponent(notice.subject)}&body=${encodeURIComponent(notice.text)}`;
}
