"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { saveDefaultAllowances, saveTargetMargin } from "@/lib/sites/settings";
import { saveSpendSettings } from "@/lib/spend/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SettingsState = { error?: string; ok?: string } | null;

/** Saves a target margin (duplex / general, or townhouses) with the Admin's own RLS client, then recalculates the sites it affects. */
export async function saveSettings(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const seen = form.get("seen");
  const devType = form.get("devType") === "townhouses" ? "townhouses" : "duplex";
  const result = await saveTargetMargin(
    supabase,
    { orgId: me.membership.orgId, role: me.membership.role },
    form.get("targetMarginPct"),
    typeof seen === "string" ? seen : "",
    new Date(),
    devType,
  );
  if (!result.ok) return { error: result.error };
  revalidatePath("/", "layout");
  const sites = `${result.recalculated} site${result.recalculated === 1 ? "" : "s"}`;
  return {
    ok: result.outOfDate
      ? `Saved. Recalculated ${sites}; ${result.outOfDate} changed meanwhile and will show "Results out of date" until saved again.`
      : `Saved. Recalculated ${sites}.`,
  };
}

/** Saves the default allowances (D4) with the Admin's own RLS client. Existing sites don't change. */
export async function saveAllowances(rows: unknown, seen: string): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const me = await requireAdmin();
  const r = await saveDefaultAllowances(await createSupabaseServerClient(), { orgId: me.membership.orgId, role: me.membership.role }, rows, typeof seen === "string" ? seen : "");
  if (!r.ok) return r;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves the monthly research budget and the US$→A$ rate with the Admin's own RLS client. Nothing to recalculate. */
export async function saveBudget(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const seen = form.get("seen");
  const result = await saveSpendSettings(
    supabase,
    { orgId: me.membership.orgId, role: me.membership.role },
    { cap: form.get("capAud"), rate: form.get("usdAudRate") },
    typeof seen === "string" ? seen : "",
  );
  if (!result.ok) return { error: result.error };
  revalidatePath("/", "layout");
  return { ok: `Saved. Monthly research budget A$${result.capAud.toLocaleString("en-AU")}, rate A$${result.rate} per US$.` };
}
