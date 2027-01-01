"use server";

import { redirect } from "next/navigation";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import { normaliseEmail } from "@/lib/auth/invite";
import { safeNextPath } from "@/lib/auth/paths";
import { sendSignInEmail } from "@/lib/auth/reset-email";
import { getSiteUrl } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormState = { error?: string; message?: string } | null;

/** Email + password. One generic error so the form never reveals which emails have accounts. */
export async function signInWithPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const email = normaliseEmail(form.get("email"));
  const password = form.get("password");
  if (!email || typeof password !== "string" || !password) {
    return { error: "Enter your email and password." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status === 429) return { error: "Too many attempts. Wait a few minutes and try again." };
    return { error: "Email or password is incorrect." };
  }

  // Anyone with 2FA on, and every Admin, is sent on to /auth/mfa by requireUser() on the next page.
  redirect(safeNextPath(form.get("next") as string | null));
}

/** Every answer takes at least this long: sending is slower than having no one to send to. */
const LEAST_MS = 2500;

/** Emailed sign-in link. The answer never says whether the account exists or the email went. */
export async function sendSignInLink(_prev: FormState, form: FormData): Promise<FormState> {
  if (!EMAIL_LINKS_ENABLED) return { error: "Email sign-in links aren't available yet. Sign in with your password." };
  const email = normaliseEmail(form.get("email"));
  if (!email) return { error: "Enter a valid email address." };

  const wait = new Promise((r) => setTimeout(r, LEAST_MS));
  const error = await sendSignInEmail(email, await getSiteUrl(), safeNextPath(form.get("next") as string | null)).catch(() => ({ code: "no_answer", status: undefined }));
  // Logged without the email address. A limit isn't mentioned: Supabase's one-a-minute rule applies only to real accounts.
  if (error) console.error("sign-in link not sent:", error.code ?? error.status);
  await wait;
  return {
    message: "If that email belongs to an account, a sign-in link is on its way. It works once and expires in 24 hours.",
  };
}
