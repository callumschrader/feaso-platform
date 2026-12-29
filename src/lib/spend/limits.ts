/**
 * A person's own monthly limit on paid calls, inside the organisation's cap.
 * The check itself is in the database (reserve_spend): a call may start while
 * the person is under their limit, so the last one can go over. Takes the
 * Admin's RLS client; Analysts can't read any of it. Tested against staging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CAP_MAX_AUD, CAP_MIN_AUD, summariseMonth, type UsageRow } from "./budget.ts";

export type LimitChoice = "default" | "own" | "none";
type Parsed = { ok: true; choice: "default" } | { ok: true; choice: "set"; aud: number | null } | { ok: false; error: string };

export function parseLimitAud(raw: unknown): number | null {
  const text = typeof raw === "string" ? raw.trim().replace(/^A?\$/i, "").replace(/,/g, "").trim() : "";
  const n = text === "" ? Number.NaN : Number(text);
  return Number.isInteger(n) && n >= CAP_MIN_AUD && n <= CAP_MAX_AUD ? n : null;
}
export const LIMIT_ERROR = `Limit: enter whole dollars, A$${CAP_MIN_AUD} to A$${CAP_MAX_AUD.toLocaleString("en-AU")}.`;

export function parseUserLimit(choice: unknown, amount: unknown): Parsed {
  if (choice === "default") return { ok: true, choice: "default" };
  if (choice === "none") return { ok: true, choice: "set", aud: null };
  if (choice !== "own") return { ok: false, error: "Choose a limit." };
  const aud = parseLimitAud(amount);
  return aud === null ? { ok: false, error: LIMIT_ERROR } : { ok: true, choice: "set", aud };
}

export type UserLimits = {
  analystDefault: number;
  /** A person's own row: a number, or null for "no limit". Not in the map: their role's default. */
  own: Map<string, number | null>;
  /** This Sydney month, calls still running included (A$). */
  spent: Map<string, number>;
};

export function limitFor(l: Pick<UserLimits, "analystDefault" | "own">, userId: string, role: string): { choice: LimitChoice; aud: number | null } {
  const own = l.own.get(userId);
  if (own !== undefined) return own === null ? { choice: "none", aud: null } : { choice: "own", aud: own };
  return { choice: "default", aud: role === "analyst" ? l.analystDefault : null };
}

export async function loadUserLimits(db: SupabaseClient, orgId: string, now: Date = new Date()): Promise<UserLimits | null> {
  const since = new Date(now.getTime() - 32 * 86_400_000).toISOString();
  const [org, limits] = await Promise.all([
    db.from("organisations").select("analyst_monthly_limit_aud").eq("id", orgId).maybeSingle(),
    db.from("user_spend_limits").select("user_id, monthly_limit_aud").eq("org_id", orgId),
  ]);
  if (org.error || !org.data || limits.error) return null;
  const byUser = new Map<string, UsageRow[]>();
  for (let from = 0; ; from += 1000) {
    const page = await db.from("api_usage").select("created_by, status, reserved_aud, cost_aud, created_at").eq("org_id", orgId).gte("created_at", since).order("id").range(from, from + 999);
    if (page.error) return null;
    for (const r of page.data as (UsageRow & { created_by: string | null })[]) if (r.created_by) byUser.set(r.created_by, [...(byUser.get(r.created_by) ?? []), r]);
    if (page.data.length < 1000) break;
  }
  return {
    analystDefault: Number(org.data.analyst_monthly_limit_aud),
    own: new Map(limits.data.map((r) => [r.user_id as string, r.monthly_limit_aud === null ? null : Number(r.monthly_limit_aud)])),
    spent: new Map([...byUser].map(([id, rows]) => [id, summariseMonth(rows, 0, now).totalAud])),
  };
}

export async function saveUserLimit(db: SupabaseClient, orgId: string, userId: string, choice: unknown, amount: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = parseUserLimit(choice, amount);
  if (!p.ok) return p;
  const r =
    p.choice === "default"
      ? await db.from("user_spend_limits").delete().eq("org_id", orgId).eq("user_id", userId)
      : await db.from("user_spend_limits").upsert({ org_id: orgId, user_id: userId, monthly_limit_aud: p.aud }, { onConflict: "org_id,user_id" });
  if (!r.error) return { ok: true };
  console.error("user limit save failed:", r.error.code);
  return { ok: false, error: "Couldn't save the limit. Try again." };
}
