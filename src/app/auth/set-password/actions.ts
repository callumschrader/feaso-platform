"use server";

import { redirect } from "next/navigation";
import { checkNewPassword } from "@/lib/auth/invite";
import { safeNextPath } from "@/lib/auth/paths";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PasswordState = { error?: string } | null;

export async function setPassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  await requireUser({ allowMfaPending: true });

  const password = form.get("password");
  const problem = checkNewPassword(password, form.get("confirm"));
  if (problem) return { error: problem };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: password as string });
  if (error) {
    switch (error.code) {
      case "same_password":
        return { error: "That's your current password. Choose a new one." };
      case "weak_password":
        return { error: "That password is too easy to guess. Try a longer one." };
      case "reauthentication_needed":
      case "insufficient_aal":
        return { error: "For security, sign out and back in (with your 2FA code) before changing your password." };
      default:
        console.error("password update failed:", error.code ?? error.status);
        return { error: "Couldn't save the password. Try again." };
    }
  }

  // Admins without 2FA are sent on to /auth/mfa by the next page.
  redirect(safeNextPath(form.get("next") as string | null));
}
