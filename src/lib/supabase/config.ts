/**
 * Reads the PUBLIC Supabase settings (URL + publishable key).
 *
 * Pure function, no `server-only` guard, so it can be unit tested.
 * It must never read SUPABASE_SECRET_KEY — that lives only in admin.ts.
 */

export type PublicSupabaseConfig =
  | { ok: true; url: string; publishableKey: string }
  | { ok: false; missing: string[] };

type Env = Record<string, string | undefined>;

export function readPublicSupabaseConfig(env: Env = process.env): PublicSupabaseConfig {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

  const missing: string[] = [];
  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishableKey) missing.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  if (missing.length) return { ok: false, missing };

  return { ok: true, url: url.replace(/\/+$/, ""), publishableKey };
}
