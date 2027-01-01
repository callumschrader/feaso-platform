/**
 * Two-factor changes: a person's own, and an Admin's reset for a lost phone.
 * `db` is the signed-in person's own client; `secret` is the secret-key
 * client, for Supabase Auth. Server only in use; tested against staging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "./mfa.ts";
import { checkCode, log, NOT_RECORDED, type Admin, type Membership } from "./member-run.ts";
import { RESET_FLAG, twoFactorOn } from "./two-factor.ts";

export type Self = Admin & { membershipId: string; role: Role };
type Fail = { ok: false; error: string };

export const ADMIN_KEEPS = "Admins need two-factor authentication, so it can't be turned off.";
export const NOT_ON = "Two-factor authentication is already off. Reload the page.";
export const OWN_RESET = "You can't reset your own 2FA. Ask another Admin.";
export const RESET_OTHER_ORG = "They also belong to another organisation, so their 2FA can't be reset here.";
export const RESET_NOT_ON = "They don't have 2FA on. Reload the page.";

const row = (me: Self) => ({ id: me.membershipId, user_id: me.id });

/** Takes off "an Admin reset yours": they've answered. Left behind, it only asks again. */
export async function clearReset(secret: SupabaseClient, userId: string): Promise<boolean> {
  const { error } = await secret.auth.admin.updateUserById(userId, { app_metadata: { [RESET_FLAG]: null } });
  if (error) console.error("2FA reset mark not cleared:", error.code ?? error.status);
  return !error;
}

/** After the first code. Recorded afterwards, not before: an Admin can't write to the log until then. */
export async function turnedOn(db: SupabaseClient, secret: SupabaseClient, me: Self): Promise<void> {
  await log(db, me, row(me), { event: "two_factor_on" });
  await clearReset(secret, me.id);
}

/** Your own, with a current code. Null when it's off. */
export async function turnOff(db: SupabaseClient, secret: SupabaseClient, me: Self, code: string): Promise<string | null> {
  if (me.role === "admin") return ADMIN_KEEPS;
  const factors = await db.auth.mfa.listFactors();
  if (factors.error) return "Couldn't check your account. Try again.";
  const on = factors.data.all.filter((f) => f.status === "verified");
  if (!on.length) return NOT_ON;
  const wrong = await checkCode(db, code);
  if (wrong) return wrong;
  if (!(await log(db, me, row(me), { event: "two_factor_off" }))) return NOT_RECORDED;
  for (const f of on) {
    const { error } = await db.auth.mfa.unenroll({ factorId: f.id });
    if (error) {
      console.error("2FA not turned off:", error.code ?? error.status);
      await log(db, me, row(me), { event: "two_factor_off_failed" });
      return "Couldn't turn it off. It's still on. Try again.";
    }
  }
  await clearReset(secret, me.id);
  return null;
}

/**
 * For a lost phone: signs them out everywhere, then removes their
 * authenticator. Everything that could refuse comes first. A step that fails
 * is named and recorded, and pressing the button again starts over.
 */
export async function resetTwoFactor(db: SupabaseClient, secret: SupabaseClient, me: Admin, m: Membership, code: string): Promise<Fail | { ok: true; email: string | null }> {
  const fail = (error: string): Fail => ({ ok: false, error });
  if (m.user_id === me.id) return fail(OWN_RESET);
  const [found, other] = await Promise.all([secret.auth.admin.getUserById(m.user_id), secret.from("memberships").select("id").eq("user_id", m.user_id).neq("org_id", me.orgId).limit(1)]);
  if (found.error || other.error) return fail("Couldn't check their account. Try again.");
  const user = found.data.user;
  if (other.data.length) return fail(RESET_OTHER_ORG);
  if (!twoFactorOn(user)) return fail(RESET_NOT_ON);
  const wrong = await checkCode(db, code);
  if (wrong) return fail(wrong);
  if (!(await log(db, me, m, { event: "two_factor_reset" }))) return fail(NOT_RECORDED);

  const stopped = async (step: string, error: { code?: string; status?: number }, text: string) => {
    console.error("2FA reset stopped:", step, error.code ?? error.status ?? "no answer");
    await log(db, me, m, { event: "two_factor_reset_failed", step });
    return fail(text);
  };
  // The mark goes first: on its own it changes nothing while their authenticator is there.
  const mark = await secret.auth.admin.updateUserById(m.user_id, { app_metadata: { [RESET_FLAG]: true } });
  if (mark.error) return stopped("mark", mark.error, "Nothing was changed: their account couldn't be updated. Try again.");
  const ended = await secret.rpc("end_sessions", { p_user: m.user_id });
  if (ended.error) return stopped("sign_out", ended.error, "They couldn't be signed out, so their 2FA is still on. Try again.");
  for (const f of user.factors ?? []) {
    const gone = await secret.auth.admin.mfa.deleteFactor({ id: f.id, userId: m.user_id });
    if (gone.error) return stopped("remove", gone.error, "They were signed out, but their authenticator couldn't be removed. Try again.");
  }
  return { ok: true, email: user.email ?? null };
}
