"use server";

import { redirect } from "next/navigation";
import { checkNewPassword, passwordRefusal } from "@/lib/auth/invite";
import { getAuthUser } from "@/lib/auth/members";
import { cameFromLink, recordResetFailure, RESET_PATH, RESET_READY } from "@/lib/auth/reset";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PasswordState } from "../set-password/actions";

/**
 * Uses the emailed link, on a button press, in any browser. `token_hash`: our
 * own email template; `access_token` and `refresh_token`: Supabase's default
 * one, until the template can be changed.
 */
export async function openResetLink(form: FormData) {
  const tokenHash = form.get("token_hash");
  const [access, refresh] = [form.get("access_token"), form.get("refresh_token")];
  const supabase = await createSupabaseServerClient();
  let error: { code?: string; status?: number } | null = { code: "no_link" };
  if (typeof tokenHash === "string" && tokenHash) ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" }));
  else if (typeof access === "string" && access && typeof refresh === "string" && refresh) ({ error } = await supabase.auth.setSession({ access_token: access, refresh_token: refresh }));
  if (error) {
    console.error("reset link failed:", error.code ?? error.status);
    redirect(`${RESET_PATH}?error=link`);
  }
  redirect(RESET_READY);
}

export async function saveResetPassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  // A 2FA code comes first, if it's on or needed: requireUser sends them to it.
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  if (!cameFromLink(data?.claims?.amr)) redirect("/auth/set-password");

  const password = form.get("password");
  const problem = checkNewPassword(password, form.get("confirm"));
  if (problem) return { error: problem };
  const { error } = await supabase.auth.updateUser({ password: password as string });
  if (error) {
    const known = passwordRefusal(error.code);
    if (known) return { error: known };
    console.error("password reset failed:", error.code ?? error.status);
    return { error: "Couldn't save the password. Try again." };
  }
  // The database's log_event takes no "update": as access links, a "share" on the membership with the event named.
  const log = await supabase.rpc("log_event", { p_org_id: user.membership.orgId, p_action: "share", p_entity: "memberships", p_detail: { event: "password_reset" } });
  if (log.error) console.error("password reset not recorded:", log.error.code);
  // Whoever else was signed in as this person isn't any more.
  await supabase.auth.signOut({ scope: "others" });
  const auth = await getAuthUser(user.id);
  if (auth) await recordResetFailure(createSupabaseAdminClient(), auth, null);
  redirect("/");
}
