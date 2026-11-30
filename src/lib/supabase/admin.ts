import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readPublicSupabaseConfig } from "./config";

/**
 * Privileged Supabase client using SUPABASE_SECRET_KEY. BYPASSES RLS.
 *
 * - Server only: the `server-only` import fails the build if a Client
 *   Component ever imports this file.
 * - Use only for trusted server work (e.g. public share links, admin jobs),
 *   never with unchecked user input.
 */
export function createSupabaseAdminClient() {
  const config = readPublicSupabaseConfig();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();

  if (!config.ok || !secretKey) {
    throw new Error("Supabase admin client is not configured.");
  }

  return createClient(config.url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
