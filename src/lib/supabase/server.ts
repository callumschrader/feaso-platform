import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { readPublicSupabaseConfig } from "./config";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Uses the publishable key + the user's session cookies, so RLS applies.
 */
export async function createSupabaseServerClient() {
  const config = readPublicSupabaseConfig();
  if (!config.ok) {
    throw new Error(`Supabase is not configured. Missing: ${config.missing.join(", ")}`);
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // Safe to ignore: src/proxy.ts refreshes the session on every request,
          // and Server Actions / Route Handlers can set cookies normally.
        }
      },
    },
  });
}
