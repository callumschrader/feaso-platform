"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { deleteSite } from "@/lib/sites/delete";
import { oldFiles } from "@/lib/sites/document-files";
import { deleteDocument } from "@/lib/sites/document-run";
import type { SaveResult } from "@/lib/sites/save";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Admin → Sites: delete a site for good. requireAdmin() sends an Admin without 2FA to /auth/mfa; RLS refuses them anyway. */
export async function deleteSiteAction(siteId: string): Promise<SaveResult> {
  const me = await requireAdmin();
  if (typeof siteId !== "string") return { ok: false, error: "Something went wrong. Reload and try again." };
  const db = await createSupabaseServerClient();
  const r = await deleteSite(db, { userId: me.id, orgId: me.membership.orgId, role: me.membership.role }, siteId);
  if (r.ok) revalidatePath("/admin/sites");
  return r;
}

/** Removes the files of a site that has been Not proceeding for 90 days; what was read from them stays. */
export async function removeOldFilesAction(siteId: string): Promise<SaveResult> {
  const me = await requireAdmin();
  const db = await createSupabaseServerClient();
  const actor = { userId: me.id, orgId: me.membership.orgId, role: me.membership.role };
  const old = await oldFiles(db, actor.orgId);
  if (!old?.some((o) => o.siteId === siteId)) return { ok: false, error: "There are no old files to remove on that site. Reload the page." };
  const docs = await db.from("site_documents").select("id").eq("site_id", siteId).neq("status", "deleted");
  if (docs.error) return { ok: false, error: "Couldn't remove the files. Try again." };
  for (const d of docs.data) {
    const r = await deleteDocument(db, actor, siteId, d.id as string);
    if (!r.ok) return r;
  }
  revalidatePath("/admin/sites");
  return { ok: true };
}
