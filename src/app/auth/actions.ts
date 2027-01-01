"use server";

import { redirect } from "next/navigation";
import { defaultNextFor, isLinkType } from "@/lib/auth/links";
import { safeNextPath, SIGNED_OUT_PATH } from "@/lib/auth/paths";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Signs out this browser only (other devices keep their sessions). */
export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  // By way of a full page load, so none of this session's screens are left behind.
  redirect(SIGNED_OUT_PATH);
}

/**
 * Verifies an emailed or copied link. Runs on a button press (POST), not on
 * page load, so email security scanners that pre-open links can't use up the
 * one-time token.
 *  - token_hash + type: our links and the custom email templates
 *  - code: Supabase's default templates (PKCE; same browser only)
 */
export async function confirmLink(form: FormData) {
  const tokenHash = form.get("token_hash");
  const type = form.get("type");
  const code = form.get("code");
  const supabase = await createSupabaseServerClient();

  let ok = false;
  if (typeof tokenHash === "string" && tokenHash && isLinkType(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    ok = !error;
    if (error) console.error("link verification failed:", error.code ?? error.status);
  } else if (typeof code === "string" && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
    if (error) console.error("code exchange failed:", error.code ?? error.status);
  }

  if (!ok) redirect("/login?error=link");
  redirect(safeNextPath(form.get("next") as string | null, defaultNextFor(isLinkType(type) ? type : null)));
}
