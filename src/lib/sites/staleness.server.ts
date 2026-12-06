import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { resultsCurrent } from "./staleness";

/**
 * Server-only: whether each site's stored results are current, for the sites
 * the signed-in user can read (checked with their own RLS client first).
 * Returns booleans only; see staleness.ts.
 */
export function storedResultsCurrent(userDb: SupabaseClient, siteIds: readonly string[]): Promise<Map<string, boolean>> {
  return resultsCurrent(userDb, createSupabaseAdminClient(), siteIds);
}
