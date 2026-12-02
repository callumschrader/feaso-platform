"use server";

import { redirect } from "next/navigation";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import { normaliseEmail } from "@/lib/auth/invite";
import { safeNextPath } from "@/lib/auth/paths";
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

  // Admins are sent on to /auth/mfa by requireUser() on the next page.
  redirect(safeNextPath(form.get("next") as string | null));
}

/**
 * Emailed sign-in link. shouldCreateUser: false keeps the app invite-only even
 * if sign-ups were ever re-enabled in the dashboard. Off until email delivery
 * is set up (NEXT_PUBLIC_EMAIL_LINKS, see src/lib/auth/features.ts).
 */
export async function sendSignInLink(_prev: FormState, form: FormData): Promise<FormState> {
  if (!EMAIL_LINKS_ENABLED) return { error: "Email sign-in links aren't available yet. Sign in with your password." };
  const email = normaliseEmail(form.get("email"));
  if (!email) return { error: "Enter a valid email address." };

  const supabase = await createSupabaseServerClient();
  const next = safeNextPath(form.get("next") as string | null);
  const site = await getSiteUrl();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${site}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    // Logged without the email address. The user sees the same message either way.
    console.error("sign-in link not sent:", error.code ?? error.status);
    if (error.status === 429) return { error: "Too many requests. Wait a few minutes and try again." };
  }
  return {
    message: "If that email belongs to an account, a sign-in link is on its way. It works once and expires in 24 hours.",
  };
}
