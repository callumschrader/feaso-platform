import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readPublicSupabaseConfig } from "@/lib/supabase/config";
import type { SendReset } from "./member-run";
import { RESET_PATH } from "./reset";

/** Never the visitor's own client: that would tie the link to the browser that asked, and people open their email on their phone. */
function linkClient() {
  const config = readPublicSupabaseConfig();
  return config.ok ? createClient(config.url, config.publishableKey, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false } }) : null;
}

/** For both "Forgot password?" and an Admin's reset. */
export async function sendResetEmail(email: string, site: string): ReturnType<SendReset> {
  const client = linkClient();
  if (!client) return { code: "not_configured" };
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${site}${RESET_PATH}` });
  return error && { code: error.code, status: error.status };
}

/** shouldCreateUser: false keeps the app invite-only even if sign-ups were ever turned on in the dashboard. */
export async function sendSignInEmail(email: string, site: string, next: string): ReturnType<SendReset> {
  const client = linkClient();
  if (!client) return { code: "not_configured" };
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${site}/auth/confirm?next=${encodeURIComponent(next)}` },
  });
  return error && { code: error.code, status: error.status };
}
