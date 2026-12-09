import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAuthUser } from "@/lib/auth/members";
import { loadUsageRows } from "./ledger";
import { fyRange, type ReportRow } from "./report";

/**
 * The financial year's paid calls for the Admin's Spend page and export, read
 * with the Admin's own RLS client. "Run by" is the member's display name, or
 * their email from Supabase Auth (secret key, server only); a removed user
 * whose account is gone shows as "Former member".
 */
export async function loadUsageReport(db: SupabaseClient, orgId: string, fy: number, now: Date = new Date()): Promise<ReportRow[] | null> {
  const rows = await loadUsageRows(db, orgId, fyRange(fy), now);
  if (!rows) return null;
  const missing = [...new Set(rows.filter((r) => r.byUserId && !r.by).map((r) => r.byUserId!))];
  const emails = new Map(
    await Promise.all(missing.map(async (id) => [id, (await getAuthUser(id).catch(() => null))?.email ?? "Former member"] as const)),
  );
  return rows.map((r) => (r.byUserId && !r.by ? { ...r, by: emails.get(r.byUserId) ?? null } : r));
}
