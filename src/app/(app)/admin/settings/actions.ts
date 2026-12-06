"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { saveTargetMargin } from "@/lib/sites/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SettingsState = { error?: string; ok?: string } | null;

/** Saves the target margin with the Admin's own RLS client, then recalculates every site. */
export async function saveSettings(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const seen = form.get("seen");
  const result = await saveTargetMargin(supabase, { orgId: me.membership.orgId, role: me.membership.role }, form.get("targetMarginPct"), typeof seen === "string" ? seen : "");
  if (!result.ok) return { error: result.error };
  revalidatePath("/", "layout");
  const sites = `${result.recalculated} site${result.recalculated === 1 ? "" : "s"}`;
  return {
    ok: result.outOfDate
      ? `Saved. Recalculated ${sites}; ${result.outOfDate} changed meanwhile and will show "Results out of date" until saved again.`
      : `Saved. Recalculated ${sites}.`,
  };
}
