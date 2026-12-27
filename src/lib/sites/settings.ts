/**
 * Organisation settings (Phase 4b-3): the target margin on cost only. Phase
 * 4c adds a townhouse target (`targetMarginByType.townhouses`); duplex, and
 * townhouses until their own is set, use `targetMarginPct`.
 *
 * Saving takes the caller's database client. In the app that's the Admin's
 * RLS client, so `organisations_update` (Admins only) is the final gate, and
 * the audit trigger records the change. A new target changes the request
 * hash of the sites that use it, so the save then recalculates the
 * organisation's sites with the same client (Admins can read and write all of
 * them); only results that are out of date are written.
 *
 * Not one transaction: if the recalculation fails partway, the remaining
 * sites show "Results out of date" until they're next saved.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyRecalc, planRecalc } from "./recalc.ts";
import { parseDefaultAllowances } from "./default-allowances.ts";
import { TARGET_MAX, TARGET_MIN, TARGET_STEP } from "./settings-limits.ts";
import type { AppDevType } from "./dev-types.ts";
import type { Json } from "./types.ts";

export { TARGET_MAX, TARGET_MIN, TARGET_STEP };

export const SETTINGS_CONFLICT = "Someone else changed the settings. Reload to see their changes.";
export const SETTINGS_NOT_ALLOWED = "Only Admins can change settings.";
const FAILED = "Couldn't save. Try again.";

export type ParsedTarget = { ok: true; value: number } | { ok: false; error: string };

/** "18.5", "18.5%" or 18.5 → 18.5. 5 to 50 in steps of 0.5 (owner decision, 4b-3 Q3). */
export function parseTargetMargin(raw: unknown): ParsedTarget {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim().replace(/%$/, "").trim() : "";
  const value = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: "Target margin: enter a number, e.g. 20" };
  if (value < TARGET_MIN || value > TARGET_MAX) return { ok: false, error: `Target margin: must be between ${TARGET_MIN}% and ${TARGET_MAX}%` };
  if (Math.abs(value / TARGET_STEP - Math.round(value / TARGET_STEP)) > 1e-9) return { ok: false, error: `Target margin: use steps of ${TARGET_STEP}%` };
  return { ok: true, value: Math.round(value / TARGET_STEP) * TARGET_STEP };
}

/**
 * The defaults with only the target for `devType` replaced (duplex:
 * targetMarginPct; townhouses: targetMarginByType.townhouses); every other key
 * is kept as it was.
 */
export function withTargetMargin(defaults: Json, value: number, devType: AppDevType = "duplex"): Record<string, Json> {
  const base = defaults && typeof defaults === "object" && !Array.isArray(defaults) ? (defaults as Record<string, Json>) : {};
  if (devType === "duplex") return { ...base, targetMarginPct: value };
  const byType = base.targetMarginByType && typeof base.targetMarginByType === "object" && !Array.isArray(base.targetMarginByType) ? base.targetMarginByType : {};
  return { ...base, targetMarginByType: { ...byType, [devType]: value } };
}

export type SettingsActor = { orgId: string; role: "admin" | "analyst" | "viewer" };

export type SaveSettingsResult =
  | { ok: true; recalculated: number; outOfDate: number }
  | { ok: false; error: string };

/**
 * Saves a target margin (the general one, or one development type's), guarded
 * by the organisation's updated_at as the page read it, then recalculates the
 * stored results that it put out of date.
 */
export async function saveTargetMargin(
  db: SupabaseClient,
  actor: SettingsActor,
  raw: unknown,
  seenUpdatedAt: string,
  now: Date = new Date(),
  devType: AppDevType = "duplex",
): Promise<SaveSettingsResult> {
  if (actor.role !== "admin") return { ok: false, error: SETTINGS_NOT_ALLOWED };
  if (devType !== "duplex" && devType !== "townhouses") return { ok: false, error: "Unknown development type." };
  const parsed = parseTargetMargin(raw);
  if (!parsed.ok) return parsed;
  try {
    const org = await db.from("organisations").select("defaults, updated_at").eq("id", actor.orgId).maybeSingle();
    if (org.error || !org.data) return { ok: false, error: SETTINGS_NOT_ALLOWED };
    if (org.data.updated_at !== seenUpdatedAt) return { ok: false, error: SETTINGS_CONFLICT };
    const res = await db
      .from("organisations")
      .update({ defaults: withTargetMargin(org.data.defaults as Json, parsed.value, devType) })
      .eq("id", actor.orgId)
      .eq("updated_at", seenUpdatedAt)
      .select("id");
    if (res.error) {
      console.error("settings save failed:", res.error.code);
      return { ok: false, error: FAILED };
    }
    // RLS hides the row from non-Admins, and a changed updated_at matches nothing.
    if (!res.data?.length) return { ok: false, error: SETTINGS_CONFLICT };

    const plan = await planRecalc(db, actor.orgId, now);
    // Only results the new target put out of date (not blocks that are merely old).
    const changed = new Set(plan.rows.filter((r) => r.action === "new" || r.action === "updated").map((r) => r.scenarioId));
    const applied = await applyRecalc(db, { ...plan, writes: plan.writes.filter((w) => changed.has(w.scenarioId)) });
    return { ok: true, recalculated: applied.written, outOfDate: applied.changedMeanwhile.length };
  } catch (e) {
    console.error("settings save failed:", e instanceof Error ? e.message : "unknown");
    return { ok: false, error: FAILED };
  }
}

/**
 * Saves the default allowances (D4), guarded like the target margin. Every
 * other default is kept. They only pre-fill later choices, so no site changes
 * and nothing is recalculated.
 */
export async function saveDefaultAllowances(db: SupabaseClient, actor: SettingsActor, raw: unknown, seenUpdatedAt: string): Promise<{ ok: true; count: number } | { ok: false; errors: string[] }> {
  if (actor.role !== "admin") return { ok: false, errors: [SETTINGS_NOT_ALLOWED] };
  const parsed = parseDefaultAllowances(raw);
  if (!parsed.ok) return parsed;
  try {
    const org = await db.from("organisations").select("defaults, updated_at").eq("id", actor.orgId).maybeSingle();
    if (org.error || !org.data) return { ok: false, errors: [SETTINGS_NOT_ALLOWED] };
    if (org.data.updated_at !== seenUpdatedAt) return { ok: false, errors: [SETTINGS_CONFLICT] };
    const had = org.data.defaults && typeof org.data.defaults === "object" && !Array.isArray(org.data.defaults) ? org.data.defaults : {};
    const res = await db.from("organisations").update({ defaults: { ...had, allowances: parsed.value } }).eq("id", actor.orgId).eq("updated_at", seenUpdatedAt).select("id");
    if (res.error) {
      console.error("default allowances save failed:", res.error.code);
      return { ok: false, errors: [FAILED] };
    }
    return res.data?.length ? { ok: true, count: parsed.value.length } : { ok: false, errors: [SETTINGS_CONFLICT] };
  } catch (e) {
    console.error("default allowances save failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, errors: [FAILED] };
  }
}
