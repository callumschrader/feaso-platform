"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { deletePrecedent, savePrecedent } from "@/lib/precedents/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Precedents (C2b): the signed-in user's RLS client decides who may add, change or delete. */
async function context() {
  const user = await requireUser();
  return { actor: { userId: user.id, orgId: user.membership.orgId, role: user.membership.role }, db: await createSupabaseServerClient() };
}

export async function savePrecedentAction(raw: unknown, existing?: { id: string; updatedAt: string }) {
  const { actor, db } = await context();
  const ex = existing && typeof existing.id === "string" && typeof existing.updatedAt === "string" ? { id: existing.id, updatedAt: existing.updatedAt } : undefined;
  const r = await savePrecedent(db, actor, raw, ex);
  if (r.ok) revalidatePath("/precedents");
  return r;
}

export async function deletePrecedentAction(id: string) {
  const { actor, db } = await context();
  const r = await deletePrecedent(db, actor, typeof id === "string" ? id : "");
  if (r.ok) revalidatePath("/precedents");
  return r;
}
