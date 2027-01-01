/**
 * An Admin changing a member's name, email or role, or sending them a password
 * reset. `db` is the Admin's own client (RLS decides, and the audit log names
 * them); `secret` is the secret-key client, for Supabase Auth. Server only in
 * use; tested against staging.
 *
 * Each step is recorded before it happens, and refused if it can't be: a
 * change to someone's account never goes unrecorded. One that then fails gets
 * a second entry.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Role } from "./mfa.ts";
import { planMemberEdit } from "./member-edit.ts";
import { recordResetFailure, resetFailureText } from "./reset.ts";

export type Admin = { id: string; orgId: string };
export type Membership = { id: string; user_id: string; role: string; display_name: string | null };
type Fail = { ok: false; error: string };

export const NOT_RECORDED = "Nothing was changed: it couldn't be recorded in the audit log. Try again.";
export const BAD_CODE = "That code didn't work. Use the newest code in your app, and check your phone's clock is set automatically.";
export const EMAIL_TAKEN = "Another account already uses that email.";
export const OTHER_ORG = "They also belong to another organisation, so their email can't be changed here.";
export const JUST_SENT = "A reset email went to them less than a minute ago. Wait a minute, then try again.";
export const NOT_SENT = "Couldn't send — see Logs → Auth in Supabase.";

/** Small user base (≤ a few dozen), so a scan is fine. */
export async function findByEmail(secret: SupabaseClient, email: string): Promise<User | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await secret.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

/** Asks for a fresh authenticator code; null when it's right. */
export async function checkCode(db: SupabaseClient, code: string): Promise<string | null> {
  const factors = await db.auth.mfa.listFactors();
  const factor = factors.data?.totp.find((f) => f.status === "verified");
  if (!factor) return "No authenticator found. Reload the page to set one up.";
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (!error) return null;
  return error.status === 429 ? "Too many attempts. Wait a few minutes." : BAD_CODE;
}

/** log_event takes no "update": as access links, a "share" on the membership with the event named. */
export async function log(db: SupabaseClient, me: Admin, m: Pick<Membership, "id" | "user_id">, detail: Record<string, unknown>): Promise<boolean> {
  const { error } = await db.rpc("log_event", { p_org_id: me.orgId, p_action: "share", p_entity: "memberships", p_entity_id: m.id, p_detail: { ...detail, user_id: m.user_id } });
  if (error) console.error("member change not recorded:", error.code);
  return !error;
}

async function recorded(db: SupabaseClient, me: Admin, m: Membership, field: string, from: string | null, to: string | null, change: () => Promise<string | null>): Promise<string | null> {
  if (!(await log(db, me, m, { event: "member_changed", field, from, to }))) return NOT_RECORDED;
  const problem = await change();
  if (problem) await log(db, me, m, { event: "member_change_failed", field, from, to });
  return problem;
}

export type EditResult = Fail | { ok: true; emailFrom: string | null; emailTo: string | null; invited: boolean; changed: boolean };

export async function editMember(db: SupabaseClient, secret: SupabaseClient, me: Admin, m: Membership, form: Parameters<typeof planMemberEdit>[1]): Promise<EditResult> {
  const user = (await secret.auth.admin.getUserById(m.user_id)).data.user;
  if (!user?.email) return { ok: false, error: "Account not found." };
  const planned = planMemberEdit({ name: m.display_name, email: user.email, isMe: m.user_id === me.id }, form);
  if (!planned.ok) return planned;
  const { name, email } = planned.plan;

  // Everything that could refuse the email comes before anything is saved.
  if (email) {
    const wrong = await checkCode(db, email.code);
    if (wrong) return { ok: false, error: wrong };
    const other = await secret.from("memberships").select("id").eq("user_id", m.user_id).neq("org_id", me.orgId).limit(1);
    if (other.error) return { ok: false, error: "Couldn't check their account. Try again." };
    if (other.data.length) return { ok: false, error: OTHER_ORG };
    if (await findByEmail(secret, email.to)) return { ok: false, error: EMAIL_TAKEN };
  }

  if (name) {
    const problem = await recorded(db, me, m, "name", name.from, name.to, async () => {
      const r = await db.from("memberships").update({ display_name: name.to }).eq("id", m.id).select("id");
      return r.error || !r.data.length ? "Couldn't save the name. Try again." : null;
    });
    if (problem) return { ok: false, error: problem };
  }
  if (email) {
    const problem = await recorded(db, me, m, "email", email.from, email.to, async () => {
      // Confirmed stays confirmed, so nothing about how they sign in changes but the address.
      const r = await secret.auth.admin.updateUserById(m.user_id, { email: email.to, ...(user.email_confirmed_at && { email_confirm: true }) });
      if (!r.error) return null;
      console.error("email not changed:", r.error.code ?? r.error.status);
      return r.error.code === "email_exists" ? EMAIL_TAKEN : "Couldn't change the email. Try again.";
    });
    if (problem) return { ok: false, error: name ? `The name was saved, but not the email. ${problem}` : problem };
    // A failed reset to the old address says nothing about the new one.
    await recordResetFailure(secret, user, null);
  }
  return { ok: true, emailFrom: email?.from ?? null, emailTo: email?.to ?? null, invited: !user.last_sign_in_at, changed: !!(name || email) };
}

export async function changeRole(db: SupabaseClient, me: Admin, m: Membership, role: Role): Promise<{ ok: true } | Fail> {
  const problem = await recorded(db, me, m, "role", m.role, role, async () => {
    const { data, error } = await db.from("memberships").update({ role }).eq("id", m.id).select("id");
    if (error) return /at least one admin/i.test(error.message) ? "The organisation must keep at least one Admin." : error.message;
    return data.length ? null : "Couldn't change the role.";
  });
  return problem ? { ok: false, error: problem } : { ok: true };
}

/** Supabase's own limit for one person is a minute. */
const COOLDOWN_MS = 60_000;

export type SendReset = (email: string) => Promise<{ code?: string; status?: number } | null>;

export async function sendMemberReset(db: SupabaseClient, secret: SupabaseClient, me: Admin, m: Membership, send: SendReset, now = new Date()): Promise<{ ok: true } | Fail> {
  const user = (await secret.auth.admin.getUserById(m.user_id)).data.user;
  if (!user?.email) return { ok: false, error: "Account not found." };
  if (!user.last_sign_in_at) return { ok: false, error: "They haven't signed in yet. Create a new invite link instead." };
  if (user.recovery_sent_at && now.getTime() - Date.parse(user.recovery_sent_at) < COOLDOWN_MS) return { ok: false, error: JUST_SENT };
  if (!(await log(db, me, m, { event: "password_reset_email" }))) return { ok: false, error: "Not sent: it couldn't be recorded in the audit log. Try again." };
  const error = await send(user.email).catch(() => ({ code: undefined, status: undefined }));
  await recordResetFailure(secret, user, error && { at: now.toISOString(), why: resetFailureText(error.code, error.status) });
  if (!error) return { ok: true };
  console.error("reset email not sent:", error.code ?? error.status ?? "no answer");
  await log(db, me, m, { event: "password_reset_email_failed", reason: error.code ?? String(error.status ?? "no answer") });
  return { ok: false, error: NOT_SENT };
}

/**
 * Tells the old address its sign-in email changed. The change stands whatever
 * happens here; anything but "sent" leaves the Admin the ready-to-send email.
 */
export async function sendChangeNotice(db: SupabaseClient, me: Admin, m: Membership, send: (() => Promise<string | null>) | null): Promise<"sent" | "failed" | "off"> {
  if (!send) return "off";
  if (!(await log(db, me, m, { event: "email_change_notice" }))) return "failed";
  const problem = await send().catch(() => "no_answer");
  if (!problem) return "sent";
  console.error("email change notice not sent:", problem);
  await log(db, me, m, { event: "email_change_notice_failed", reason: problem });
  return "failed";
}
