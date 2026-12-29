/**
 * Saving the monthly research budget and the US$→A$ rate (Phase 5c-1).
 *
 * Takes the caller's database client: in the app the Admin's RLS client, so
 * organisations_update (Admins only) is the final gate, the table's checks
 * refuse values out of range, and the audit trigger records the change. Both
 * are columns of their own, not keys in organisations.defaults, so the engine
 * request hash doesn't move and nothing needs recalculating. A new rate
 * applies to calls settled from then on; each api_usage row keeps its own.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCap, parseRate } from "./budget.ts";
import { LIMIT_ERROR, parseLimitAud } from "./limits.ts";

export const SPEND_SETTINGS_CONFLICT = "Someone else changed the settings. Reload to see their changes.";
export const SPEND_SETTINGS_NOT_ALLOWED = "Only Admins can change settings.";
const FAILED = "Couldn't save. Try again.";

export type SpendSettingsResult = { ok: true; capAud: number; rate: number } | { ok: false; error: string };

export async function saveSpendSettings(
  db: SupabaseClient,
  actor: { orgId: string; role: "admin" | "analyst" | "viewer" },
  raw: { cap: unknown; rate: unknown; analystLimit?: unknown },
  seenUpdatedAt: string,
): Promise<SpendSettingsResult> {
  if (actor.role !== "admin") return { ok: false, error: SPEND_SETTINGS_NOT_ALLOWED };
  const cap = parseCap(raw.cap);
  if (!cap.ok) return cap;
  const rate = parseRate(raw.rate);
  if (!rate.ok) return rate;
  // Left out: unchanged.
  const analyst = raw.analystLimit === undefined ? undefined : parseLimitAud(raw.analystLimit);
  if (analyst === null) return { ok: false, error: `Analyst ${LIMIT_ERROR.charAt(0).toLowerCase()}${LIMIT_ERROR.slice(1)}` };
  try {
    const res = await db
      .from("organisations")
      .update({ monthly_spend_cap_aud: cap.value, usd_aud_rate: rate.value, ...(analyst === undefined ? {} : { analyst_monthly_limit_aud: analyst }) })
      .eq("id", actor.orgId)
      .eq("updated_at", seenUpdatedAt)
      .select("id");
    if (res.error) {
      console.error("spend settings save failed:", res.error.code);
      return { ok: false, error: FAILED };
    }
    // RLS hides the row from non-Admins, and a changed updated_at matches nothing.
    if (!res.data?.length) return { ok: false, error: SPEND_SETTINGS_CONFLICT };
    return { ok: true, capAud: cap.value, rate: rate.value };
  } catch (e) {
    console.error("spend settings save failed:", e instanceof Error ? e.message : "unknown");
    return { ok: false, error: FAILED };
  }
}
