"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { deleteSite } from "@/lib/sites/delete";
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
