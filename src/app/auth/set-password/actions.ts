"use server";

import { redirect } from "next/navigation";
import { checkNewPassword, passwordRefusal } from "@/lib/auth/invite";
import { safeNextPath, withNext } from "@/lib/auth/paths";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PasswordState = { error?: string } | null;

export async function setPassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const user = await requireUser({ allowMfaPending: true });
  if (user.mfa === "challenge") redirect(withNext("/auth/mfa", "/auth/set-password"));

  const password = form.get("password");
  const problem = checkNewPassword(password, form.get("confirm"));
  if (problem) return { error: problem };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: password as string });
  if (error) {
    const known = passwordRefusal(error.code);
    if (known) return { error: known };
    console.error("password update failed:", error.code ?? error.status);
    return { error: "Couldn't save the password. Try again." };
  }

  // Admins without 2FA are sent on to /auth/mfa by the next page.
  redirect(safeNextPath(form.get("next") as string | null));
}
