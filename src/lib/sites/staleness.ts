/**
 * "Results out of date" for people who can't see everything the results were
 * calculated from (Viewers can't read licensed sales, so they can't rebuild
 * the request hash themselves).
 *
 * resultsCurrent(userDb, privilegedDb, siteIds):
 *  1. asks the database, AS THE USER (their RLS client), which of the sites
 *     they can read; any other id is dropped and gets no answer at all;
 *  2. for those, rebuilds the engine request with the privileged client and
 *     compares it with the stored results;
 *  3. returns ONLY a boolean per readable site: true = current, false = out
 *     of date or nothing stored. No figures, inputs or sales leave this file.
 *
 * The privileged (secret-key) client is created by staleness.server.ts,
 * which is server-only. This file reads no secrets.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid, loadSiteBundle } from "./load.ts";
import { isCurrent, readStoredResults } from "./results.ts";

export async function resultsCurrent(userDb: SupabaseClient, privilegedDb: SupabaseClient, siteIds: readonly string[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  const ids = [...new Set(siteIds.filter(isUuid))];
  if (!ids.length) return out;

  const readable = await userDb.from("sites").select("id").in("id", ids);
  if (readable.error) throw new Error(`readable sites: ${readable.error.code}`);
  const allowed = ((readable.data ?? []) as { id: string }[]).map((r) => r.id).filter((id) => ids.includes(id));

  await Promise.all(
    allowed.map(async (id) => {
      const bundle = await loadSiteBundle(privilegedDb, id, { includeResearch: false });
      const stored = readStoredResults(bundle?.scenario?.results);
      out.set(id, !!bundle && isCurrent(stored, bundle) === true);
    }),
  );
  return out;
}
