import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readPublicSupabaseConfig } from "@/lib/supabase/config";
import type { SendReset } from "./member-run";
import { RESET_PATH } from "./reset";

/** For both "Forgot password?" and an Admin's reset. Never with the visitor's own client: that would tie the link to the browser that asked, and people open their email on their phone. */
export async function sendResetEmail(email: string, site: string): ReturnType<SendReset> {
  const config = readPublicSupabaseConfig();
  if (!config.ok) return { code: "not_configured" };
  const client = createClient(config.url, config.publishableKey, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${site}${RESET_PATH}` });
  return error && { code: error.code, status: error.status };
}
