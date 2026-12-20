/**
 * Admin → Sites (Package A1): what deleting a site removes, and the delete.
 * Takes the USER'S RLS client: RLS lets only an Admin who has passed 2FA
 * delete a site (migration sites_delete_admin_only), and the audit trigger
 * records the delete against them, with the site's name. Deletion is
 * permanent. Child rows cascade; spend records (api_usage) keep the site's
 * name and lose only the link. Uploaded files go first (C1): if any can't be
 * deleted, the site stays.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { removeSiteFiles } from "./document-files.ts";
import type { Actor, SaveResult } from "./save.ts";

export type SiteCounts = { scenarios: number; sales: number; researchRuns: number; lenderTerms: number; reports: number; files: number };
export type AdminSiteRow = { id: string; name: string; address: string | null; status: string; updatedAt: string; counts: SiteCounts };

export const DELETE_NOT_ALLOWED = "Only Admins can delete sites.";
export const FILES_LEFT = "Couldn't delete the site's uploaded files, so the site wasn't deleted. Try again.";
export const DELETE_FAILED = "Couldn't delete the site. Reload and try again.";

const ZERO: SiteCounts = { scenarios: 0, sales: 0, researchRuns: 0, lenderTerms: 0, reports: 0, files: 0 };

/** "3 scenarios, 12 sales, 2 research runs" (only what there is); "nothing else" when there's none. */
export function describeCounts(c: SiteCounts): string {
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);
  const parts = [
    part(c.scenarios, "scenario", "scenarios"),
    part(c.sales, "sale", "sales"),
    part(c.researchRuns, "research run", "research runs"),
    part(c.lenderTerms, "set of lender terms", "sets of lender terms"),
    part(c.reports, "report", "reports"),
    part(c.files, "uploaded file", "uploaded files"),
  ].filter(Boolean) as string[];
  if (!parts.length) return "nothing else";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** The dialog's list of what goes: scenarios, sales and research runs always; lender terms and reports when there are any. */
export function deleteList(c: SiteCounts): { label: string; count: number }[] {
  return [
    { label: "Scenarios", count: c.scenarios },
    { label: "Sales", count: c.sales },
    { label: "Research runs", count: c.researchRuns },
    { label: "Lender terms", count: c.lenderTerms },
    { label: "Reports", count: c.reports },
    { label: "Uploaded files", count: c.files },
  ].filter((r, i) => i < 3 || r.count > 0);
}

/** Every site in the organisation with what deleting it would remove. For an Admin's client (RLS lets them read everything in the org). */
export async function listSitesForAdmin(db: SupabaseClient, orgId: string): Promise<AdminSiteRow[] | null> {
  const sites = await db.from("sites").select("id, name, address, status, updated_at").eq("org_id", orgId).order("name").limit(1000);
  if (sites.error) {
    console.error("admin sites list failed:", sites.error.code);
    return null;
  }
  const counts = new Map<string, SiteCounts>((sites.data ?? []).map((s) => [s.id as string, { ...ZERO }]));
  const tally = async (table: string, key: keyof SiteCounts) => {
    const all = db.from(table).select("site_id").eq("org_id", orgId).not("site_id", "is", null);
    const res = await (key === "files" ? all.neq("status", "deleted") : all).limit(100_000);
    if (res.error) throw new Error(`${table} ${res.error.code}`);
    for (const r of (res.data ?? []) as { site_id: string }[]) {
      const c = counts.get(r.site_id);
      if (c) c[key]++;
    }
  };
  try {
    await Promise.all([
      tally("scenarios", "scenarios"),
      tally("sales_evidence", "sales"),
      tally("research_runs", "researchRuns"),
      tally("lender_terms", "lenderTerms"),
      tally("reports", "reports"),
      tally("site_documents", "files"),
    ]);
  } catch (e) {
    console.error("admin sites counts failed:", e instanceof Error ? e.message : "unknown");
    return null;
  }
  return (sites.data ?? []).map((s) => ({
    id: s.id as string,
    name: s.name as string,
    address: (s.address as string | null) ?? null,
    status: s.status as string,
    updatedAt: s.updated_at as string,
    counts: counts.get(s.id as string) ?? { ...ZERO },
  }));
}

/**
 * Deletes a site for good. Checks the role (RLS checks it again, with 2FA)
 * and the organisation. The dialog in Admin → Sites asks for confirmation.
 */
export async function deleteSite(db: SupabaseClient, actor: Actor, siteId: string): Promise<SaveResult> {
  if (actor.role !== "admin") return { ok: false, error: DELETE_NOT_ALLOWED };
  const found = await db.from("sites").select("id, org_id").eq("id", siteId).maybeSingle();
  if (found.error) return { ok: false, error: DELETE_FAILED };
  if (!found.data || found.data.org_id !== actor.orgId) return { ok: false, error: "Site not found." };
  if (!(await removeSiteFiles(db, actor.orgId, siteId))) return { ok: false, error: FILES_LEFT };
  const res = await db.from("sites").delete().eq("id", siteId).eq("org_id", actor.orgId).select("id");
  if (res.error || (res.data?.length ?? 0) !== 1) {
    console.error("site delete failed:", res.error?.code ?? "no row");
    return { ok: false, error: DELETE_FAILED };
  }
  return { ok: true };
}
