"use server";

import { after } from "next/server";
import { normaliseEmail } from "@/lib/auth/invite";
import { findAuthUserByEmail } from "@/lib/auth/members";
import { justSent, recordResetFailure, RESET_PATH, resetFailureText } from "@/lib/auth/reset";
import { getSiteUrl } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ForgotState = { error?: string; sent?: true } | null;

/** Every answer takes at least this long: sending is slower than having no one to send to. */
const LEAST_MS = 2500;

/** The answer never depends on whether the account exists or the email went. */
export async function requestReset(_prev: ForgotState, form: FormData): Promise<ForgotState> {
  const email = normaliseEmail(form.get("email"));
  if (!email) return { error: "Enter a valid email address." };
  const wait = new Promise((r) => setTimeout(r, LEAST_MS));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth
    .resetPasswordForEmail(email, { redirectTo: `${await getSiteUrl()}${RESET_PATH}` })
    .catch(() => ({ error: { code: undefined, status: undefined } }));
  if (error) console.error("reset email not sent:", error.code ?? error.status ?? "no answer");
  // After the answer, so looking the person up can't show in how long it takes.
  after(async () => {
    try {
      const user = await findAuthUserByEmail(email);
      if (!user || (error && justSent(user, new Date()))) return;
      await recordResetFailure(createSupabaseAdminClient(), user, error ? { at: new Date().toISOString(), why: resetFailureText(error.code, error.status) } : null);
    } catch {
      console.error("reset email failure not recorded");
    }
  });
  await wait;
  return { sent: true };
}
