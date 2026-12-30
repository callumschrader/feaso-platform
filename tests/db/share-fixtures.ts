/** Sharing, for tests about something else: gives a site to everyone in its organisation, to view. STAGING ONLY (adminClient checks). */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSite, type Actor } from "@/lib/sites/save";
import { adminClient, must, ok } from "./fixtures";

export async function shareWithAll(siteId: string) {
  const admin = adminClient();
  const site = must(await admin.from("sites").select("org_id, created_by").eq("id", siteId).single(), "site to share") as { org_id: string; created_by: string };
  const people = must(await admin.from("memberships").select("user_id, role").eq("org_id", site.org_id), "members") as { user_id: string; role: string }[];
  const rows = people.filter((p) => p.role !== "admin" && p.user_id !== site.created_by).map((p) => ({ org_id: site.org_id, site_id: siteId, user_id: p.user_id, access: "view" }));
  if (rows.length) ok(await admin.from("site_shares").insert(rows), "shares");
}

/** createSite, then shared with everyone to view. */
export async function createShared(db: SupabaseClient, actor: Actor, raw: unknown, ...rest: [now?: Date]) {
  const r = await createSite(db, actor, raw, ...rest);
  if (r.ok) await shareWithAll(r.siteId);
  return r;
}
