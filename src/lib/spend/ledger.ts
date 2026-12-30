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
import type { ReportRow } from "./report.ts";

/** Which limit refused a call: the organisation's cap, or the person's own. */
export type Refusal = { refused: true; by: "user" | "organisation"; spentAud: number; capAud: number; userSpentAud: number; userLimitAud: number | null };

export type Reservation =
  | { ok: true; usageId: string; spentAud: number; capAud: number }
  | ({ ok: false } & Refusal)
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
    | { usage_id: string | null; ok: boolean; spent_aud: number | string; cap_aud: number | string; refused_by: string | null; user_spent_aud: number | string; user_limit_aud: number | string | null }
    | undefined;
  if (!row) return { ok: false, refused: false, error: "Couldn't check the research budget. Try again." };
  const spentAud = Number(row.spent_aud);
  const capAud = Number(row.cap_aud);
  if (!row.ok || !row.usage_id) {
    return { ok: false, refused: true, by: row.refused_by === "user" ? "user" : "organisation", spentAud, capAud, userSpentAud: Number(row.user_spent_aud), userLimitAud: row.user_limit_aud === null ? null : Number(row.user_limit_aud) };
  }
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

/** The same for the caller's own monthly limit; null when they have none. */
export async function mySpendBand(db: SupabaseClient, orgId: string): Promise<"ok" | "near" | "used" | null> {
  const res = await db.rpc("my_spend_band", { p_org: orgId });
  if (res.error) {
    console.error("my_spend_band failed:", res.error.code);
    return null;
  }
  return res.data === "ok" || res.data === "near" || res.data === "used" ? res.data : null;
}

export type SpendOverview = { summary: MonthSummary; rate: number; capAud: number };

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : 0);

/** This month's summary for the Admin's Spend page, read with the Admin's own RLS client. */
export async function loadSpendOverview(db: SupabaseClient, orgId: string, now: Date = new Date()): Promise<SpendOverview | null> {
  // The month's rows only: anything created in the last 32 days covers it.
  const since = new Date(now.getTime() - 32 * 86_400_000).toISOString();
  const [org, month] = await Promise.all([
    db.from("organisations").select("monthly_spend_cap_aud, usd_aud_rate").eq("id", orgId).maybeSingle(),
    db.from("api_usage").select("status, reserved_aud, cost_aud, created_at").eq("org_id", orgId).gte("created_at", since),
  ]);
  if (org.error || !org.data || month.error) {
    console.error("spend overview failed:", org.error?.code ?? month.error?.code);
    return null;
  }
  const capAud = num(org.data.monthly_spend_cap_aud);
  const summary = summariseMonth(
    (month.data ?? []).map((r) => ({ ...r, reserved_aud: num(r.reserved_aud), cost_aud: r.cost_aud === null ? null : num(r.cost_aud) })) as UsageRow[],
    capAud,
    now,
  );
  return { summary, rate: num(org.data.usd_aud_rate), capAud };
}

function readUsage(u: unknown) {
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

const PAGE = 1000;

/**
 * Every paid call in [from, to), newest first, read with the Admin's own RLS
 * client (Analysts get none). `by` is the member's display name where set;
 * the page fills in emails for the rest. Paged, so a long year isn't cut off.
 */
export async function loadUsageRows(db: SupabaseClient, orgId: string, range: { from: string; to: string }, now: Date = new Date()): Promise<ReportRow[] | null> {
  const members = await db.from("memberships").select("user_id, display_name").eq("org_id", orgId);
  const names = new Map((members.data ?? []).map((m) => [m.user_id as string, (m.display_name as string | null) ?? null]));
  const out: ReportRow[] = [];
  for (let page = 0; ; page++) {
    const res = await db
      .from("api_usage")
      .select("id, created_at, kind, status, reserved_aud, cost_aud, cost_usd, usd_aud_rate, model, site_id, site_name, created_by, usage, sites(name)")
      .eq("org_id", orgId)
      .gte("created_at", range.from)
      .lt("created_at", range.to)
      .order("created_at", { ascending: false })
      .order("id")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (res.error) {
      console.error("usage report failed:", res.error.code);
      return null;
    }
    const data = (res.data ?? []) as unknown as {
      id: string;
      created_at: string;
      kind: SpendKind;
      status: UsageRow["status"];
      reserved_aud: number | string;
      cost_aud: number | string | null;
      cost_usd: number | string | null;
      usd_aud_rate: number | string | null;
      model: string | null;
      site_id: string | null;
      site_name: string | null;
      created_by: string | null;
      usage: unknown;
      sites: { name: string | null } | null;
    }[];
    for (const r of data) {
      const u = readUsage(r.usage);
      out.push({
        id: r.id,
        createdAt: r.created_at,
        kind: r.kind,
        status: r.status,
        notSettled: isStale({ status: r.status, created_at: r.created_at }, now),
        siteId: r.site_id,
        // The site's current name; once it's deleted, the name kept when the spend was recorded (A1).
        siteName: r.sites?.name ?? r.site_name ?? null,
        // Council documents (D5c) never had a site.
        siteDeleted: r.site_id === null && r.kind !== "council",
        model: r.model,
        ...u,
        costUsd: r.cost_usd === null ? null : num(r.cost_usd),
        rate: r.usd_aud_rate === null ? null : num(r.usd_aud_rate),
        costAud: r.cost_aud === null ? null : num(r.cost_aud),
        reservedAud: num(r.reserved_aud),
        byUserId: r.created_by,
        by: r.created_by ? (names.get(r.created_by) ?? null) : null,
      });
    }
    if (data.length < PAGE) return out;
  }
}
