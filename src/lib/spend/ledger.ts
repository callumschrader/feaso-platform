/**
 * The spend record (api_usage) through its database functions (Phase 5c-1).
 *
 * reserve / settle / release take the SECRET-KEY client: the functions are
 * granted to service_role only, so an Admin's or Analyst's own login can't
 * call them. Server code gets that client from src/lib/supabase/admin.ts
 * (server-only); tests from the staging fixtures. The month overview and run
 * log take the Admin's own RLS client (api_usage is readable by Admins only).
 *
 * Relative imports with .ts extensions so scripts can run this file.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { costUsd, toAud, type CallUsage, type SpendKind } from "./pricing.ts";
import { isStale, summariseMonth, type MonthSummary, type UsageRow } from "./budget.ts";

export type Reservation =
  | { ok: true; usageId: string; spentAud: number; capAud: number }
  | { ok: false; refused: true; spentAud: number; capAud: number }
  | { ok: false; refused: false; error: string };

export async function reserveSpend(
  secret: SupabaseClient,
  r: { orgId: string; siteId: string | null; runId: string | null; userId: string; kind: SpendKind; amountAud: number },
): Promise<Reservation> {
  const res = await secret.rpc("reserve_spend", {
    p_org: r.orgId,
    p_site: r.siteId,
    p_run: r.runId,
    p_user: r.userId,
    p_kind: r.kind,
    p_amount_aud: r.amountAud,
  });
  if (res.error) {
    console.error("reserve_spend failed:", res.error.code);
    return { ok: false, refused: false, error: "Couldn't check the research budget. Try again." };
  }
  const row = (Array.isArray(res.data) ? res.data[0] : res.data) as
    | { usage_id: string | null; ok: boolean; spent_aud: number | string; cap_aud: number | string }
    | undefined;
  if (!row) return { ok: false, refused: false, error: "Couldn't check the research budget. Try again." };
  const spentAud = Number(row.spent_aud);
  const capAud = Number(row.cap_aud);
  if (!row.ok || !row.usage_id) return { ok: false, refused: true, spentAud, capAud };
  return { ok: true, usageId: row.usage_id, spentAud, capAud };
}

export type Settled = { ok: true; costUsd: number; costAud: number; unpriced: string[] } | { ok: false; error: string };

/** Replaces the reservation with the actual cost of `usage`, at `rate` A$ per US$. */
export async function settleSpend(secret: SupabaseClient, usageId: string, model: string, usage: CallUsage, rate: number): Promise<Settled> {
  const cost = costUsd(usage);
  const res = await secret.rpc("settle_spend", {
    p_id: usageId,
    p_model: model,
    p_cost_usd: cost.usd,
    p_rate: rate,
    p_usage: { ...usage, unpriced: cost.unpriced },
  });
  if (res.error) {
    console.error("settle_spend failed:", res.error.code);
    return { ok: false, error: res.error.message };
  }
  return { ok: true, costUsd: cost.usd, costAud: Number(res.data ?? toAud(cost.usd, rate)), unpriced: cost.unpriced };
}

/** No paid call was made: the reservation stops counting. */
export async function releaseSpend(secret: SupabaseClient, usageId: string): Promise<boolean> {
  const res = await secret.rpc("release_spend", { p_id: usageId });
  if (res.error) console.error("release_spend failed:", res.error.code);
  return !res.error;
}

/** "ok" | "near" | "used" for the caller (null for Viewers, non-members, Admins without 2FA). */
export async function spendBand(db: SupabaseClient, orgId: string): Promise<"ok" | "near" | "used" | null> {
  const res = await db.rpc("spend_band", { p_org: orgId });
  if (res.error) {
    console.error("spend_band failed:", res.error.code);
    return null;
  }
  return res.data === "ok" || res.data === "near" || res.data === "used" ? res.data : null;
}

export type LogEntry = {
  id: string;
  createdAt: string;
  kind: SpendKind;
  status: "reserved" | "settled" | "released";
  notSettled: boolean;
  overEstimate: boolean;
  reservedAud: number;
  costAud: number | null;
  costUsd: number | null;
  rate: number | null;
  model: string | null;
  siteId: string | null;
  siteName: string | null;
  runId: string | null;
  by: string | null;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; searches: number; fetches: number; models: string[]; unpriced: string[] };
};

export type SpendOverview = { summary: MonthSummary; rate: number; log: LogEntry[] };

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : 0);

function readUsage(u: unknown): LogEntry["usage"] {
  const o = u && typeof u === "object" && !Array.isArray(u) ? (u as Record<string, unknown>) : {};
  const byModel = Array.isArray(o.byModel) ? (o.byModel as Record<string, unknown>[]) : [];
  const sum = (k: string) => byModel.reduce((a, m) => a + num(m?.[k]), 0);
  return {
    inputTokens: sum("inputTokens"),
    outputTokens: sum("outputTokens"),
    cacheReadTokens: sum("cacheReadTokens"),
    cacheWriteTokens: sum("cacheWriteTokens") + sum("cacheWrite1hTokens"),
    searches: num(o.searches),
    fetches: num(o.fetches),
    models: byModel.map((m) => (typeof m?.model === "string" ? m.model : "")).filter(Boolean),
    unpriced: Array.isArray(o.unpriced) ? o.unpriced.filter((x): x is string => typeof x === "string") : [],
  };
}

/** The month summary and run log for the Admin's Spend page, read with the Admin's own RLS client. */
export async function loadSpendOverview(db: SupabaseClient, orgId: string, now: Date = new Date(), limit = 100): Promise<SpendOverview | null> {
  const [org, rows, members] = await Promise.all([
    db.from("organisations").select("monthly_spend_cap_aud, usd_aud_rate").eq("id", orgId).maybeSingle(),
    db
      .from("api_usage")
      .select("id, created_at, kind, status, reserved_aud, cost_aud, cost_usd, usd_aud_rate, model, site_id, run_id, created_by, usage, sites(name)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(limit),
    db.from("memberships").select("user_id, display_name").eq("org_id", orgId),
  ]);
  if (org.error || !org.data || rows.error) {
    console.error("spend overview failed:", org.error?.code ?? rows.error?.code);
    return null;
  }
  const names = new Map((members.data ?? []).map((m) => [m.user_id as string, (m.display_name as string | null) ?? null]));
  const data = (rows.data ?? []) as unknown as (UsageRow & {
    id: string;
    kind: SpendKind;
    cost_usd: number | null;
    usd_aud_rate: number | null;
    model: string | null;
    site_id: string | null;
    run_id: string | null;
    created_by: string | null;
    usage: unknown;
    sites: { name: string | null } | null;
  })[];
  const cap = num(org.data.monthly_spend_cap_aud);
  // The summary needs every row of this month, not just the newest `limit`.
  const monthStart = new Date(now.getTime() - 32 * 86_400_000).toISOString();
  const month = await db.from("api_usage").select("status, reserved_aud, cost_aud, created_at").eq("org_id", orgId).gte("created_at", monthStart);
  if (month.error) {
    console.error("spend overview failed:", month.error.code);
    return null;
  }
  const summary = summariseMonth(
    (month.data ?? []).map((r) => ({ ...r, reserved_aud: num(r.reserved_aud), cost_aud: r.cost_aud === null ? null : num(r.cost_aud) })) as UsageRow[],
    cap,
    now,
  );
  const log: LogEntry[] = data.map((r) => {
    const costAud = r.cost_aud === null ? null : num(r.cost_aud);
    const reservedAud = num(r.reserved_aud);
    return {
      id: r.id,
      createdAt: r.created_at,
      kind: r.kind,
      status: r.status,
      notSettled: isStale(r, now),
      overEstimate: costAud !== null && costAud > reservedAud,
      reservedAud,
      costAud,
      costUsd: r.cost_usd === null ? null : num(r.cost_usd),
      rate: r.usd_aud_rate === null ? null : num(r.usd_aud_rate),
      model: r.model,
      siteId: r.site_id,
      siteName: r.sites?.name ?? null,
      runId: r.run_id,
      by: r.created_by ? (names.get(r.created_by) ?? null) : null,
      usage: readUsage(r.usage),
    };
  });
  return { summary, rate: num(org.data.usd_aud_rate), log };
}
