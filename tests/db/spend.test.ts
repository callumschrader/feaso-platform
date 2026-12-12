/**
 * Phase 5c-1 against STAGING: the monthly spend cap.
 *  - reserve / settle / release through the database functions (secret key only);
 *  - the cap is enforced under concurrent reservations, per organisation;
 *  - who can read the spend record and the band (Admins / Analysts / Viewers);
 *  - the budget and rate settings (Admins only, ranges, audit, conflict guard);
 *  - spend outlives a deleted site.
 * No paid API is called: these tests only exercise the ledger.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSpendOverview, loadUsageRows, releaseSpend, reserveSpend, settleSpend, spendBand } from "@/lib/spend/ledger";
import { fyOf, fyRange } from "@/lib/spend/report";
import { saveSpendSettings, SPEND_SETTINGS_CONFLICT, SPEND_SETTINGS_NOT_ALLOWED } from "@/lib/spend/settings";
import type { CallUsage } from "@/lib/spend/pricing";
import { createWorld, destroyWorld, must, ok, type World } from "./fixtures";

let w: World;
const setCap = async (orgId: string, cap: number) => ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: cap }).eq("id", orgId), "set cap");
const orgRow = async (id: string) =>
  must(await w.admin.from("organisations").select("monthly_spend_cap_aud, usd_aud_rate, updated_at").eq("id", id).single(), "org") as {
    monthly_spend_cap_aud: number;
    usd_aud_rate: number;
    updated_at: string;
  };
const reserve = (o: { orgId?: string; siteId?: string | null; runId?: string | null; userId?: string; amountAud?: number; kind?: "research" | "paste_sales" } = {}) =>
  reserveSpend(w.admin, {
    orgId: o.orgId ?? w.orgA,
    siteId: o.siteId === undefined ? w.a.sharedSite : o.siteId,
    runId: o.runId ?? null,
    userId: o.userId ?? w.users.aAnalyst1.id,
    kind: o.kind ?? "research",
    amountAud: o.amountAud ?? 12,
  });
/** Releases every open reservation in org A, so each test starts from a known total. */
const clearOpen = async () => {
  const open = must(await w.admin.from("api_usage").select("id").eq("org_id", w.orgA).eq("status", "reserved"), "open") as { id: string }[];
  for (const r of open) await releaseSpend(w.admin, r.id);
};
const USAGE: CallUsage = {
  byModel: [{ model: "claude-opus-5-5", inputTokens: 200_000, outputTokens: 15_000, cacheReadTokens: 50_000, cacheWriteTokens: 0 }],
  searches: 18,
  fetches: 9,
};

beforeAll(async () => {
  w = await createWorld();
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("reserve, settle, release", () => {
  it("reserves A$12, then settles at the actual cost and rate", async () => {
    await setCap(w.orgA, 100);
    const r = await reserve();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const row = must(await w.admin.from("api_usage").select("status, reserved_aud, created_by, site_id, kind").eq("id", r.usageId).single(), "row");
    expect(row).toMatchObject({ status: "reserved", reserved_aud: 12, created_by: w.users.aAnalyst1.id, site_id: w.a.sharedSite, kind: "research" });

    const s = await settleSpend(w.admin, r.usageId, "claude-opus-5-5", USAGE, 1.55);
    expect(s).toEqual({ ok: true, costUsd: 1.29, costAud: 1.9995, unpriced: [] });
    const settled = must(await w.admin.from("api_usage").select("status, cost_usd, cost_aud, usd_aud_rate, model, usage, settled_at").eq("id", r.usageId).single(), "settled") as Record<string, unknown>;
    expect(settled).toMatchObject({ status: "settled", cost_usd: 1.29, cost_aud: 1.9995, usd_aud_rate: 1.55, model: "claude-opus-5-5" });
    expect((settled.usage as { searches: number }).searches).toBe(18);
    expect(settled.settled_at).toBeTruthy();

    // Settling twice, or releasing a settled row, is refused.
    expect((await settleSpend(w.admin, r.usageId, "claude-opus-5-5", USAGE, 1.55)).ok).toBe(false);
    expect(await releaseSpend(w.admin, r.usageId)).toBe(false);
  });

  it("release stops a reservation counting; a released row can't be settled", async () => {
    await clearOpen();
    await setCap(w.orgA, 100);
    const before = (await reserve({ amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string; spentAud: number };
    expect(before.ok).toBe(true);
    expect(await releaseSpend(w.admin, before.usageId)).toBe(true);
    const next = (await reserve({ amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string; spentAud: number };
    expect(next.spentAud).toBeCloseTo(before.spentAud, 4); // the released A$1 no longer counts
    expect((await settleSpend(w.admin, before.usageId, "claude-sonnet-5-5", USAGE, 1.55)).ok).toBe(false);
    await releaseSpend(w.admin, next.usageId);
  });

  it("refuses once the reservation would pass the cap, and returns the figures for the Admin message", async () => {
    await clearOpen();
    const spent = (await reserve({ amountAud: 1 })) as { ok: true; usageId: string; spentAud: number };
    await releaseSpend(w.admin, spent.usageId);
    const settledSoFar = spent.spentAud - 1;
    await setCap(w.orgA, Math.ceil(settledSoFar) + 20);
    const first = await reserve();
    expect(first.ok).toBe(true);
    const second = await reserve();
    expect(second).toMatchObject({ ok: false, refused: true, capAud: Math.ceil(settledSoFar) + 20 });
    if (!second.ok && second.refused) expect(second.spentAud).toBeCloseTo(settledSoFar + 12, 4);
    // A cap of A$0 switches research off.
    await setCap(w.orgA, 0);
    expect(await reserve({ amountAud: 1 })).toMatchObject({ ok: false, refused: true });
    await clearOpen();
  });

  it("concurrent reservations never pass the cap (the organisation row is locked)", async () => {
    await clearOpen();
    const probe = (await reserve({ amountAud: 1 })) as { ok: true; usageId: string; spentAud: number };
    await releaseSpend(w.admin, probe.usageId);
    const base = probe.spentAud - 1;
    await setCap(w.orgA, Math.ceil(base) + 30); // room for exactly two A$12 reservations
    const results = await Promise.all(Array.from({ length: 10 }, () => reserve()));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok && r.refused)).toHaveLength(8);
    await clearOpen();
  });

  it("each organisation has its own cap", async () => {
    await clearOpen();
    await setCap(w.orgA, 0);
    await setCap(w.orgB, 100);
    const b = await reserve({ orgId: w.orgB, siteId: w.b.site, userId: w.users.bAnalyst.id });
    expect(b.ok).toBe(true);
    if (b.ok) await releaseSpend(w.admin, b.usageId);
    await setCap(w.orgA, 100);
  });

  it("refuses bad requests: a Viewer, another org's member, another org's site or run, unknown kind, amount out of range", async () => {
    await setCap(w.orgA, 100);
    for (const bad of [
      { userId: w.users.aViewer.id },
      { userId: w.users.bAnalyst.id },
      { siteId: w.b.site },
      { runId: w.a.researchShared, siteId: w.a.privateSite }, // run belongs to the shared site
      { amountAud: 0 },
      { amountAud: 1001 },
    ]) {
      expect(await reserve(bad)).toMatchObject({ ok: false, refused: false });
    }
    const kind = await w.admin.rpc("reserve_spend", { p_org: w.orgA, p_site: null, p_run: null, p_user: w.users.aAnalyst1.id, p_kind: "other", p_amount_aud: 1 });
    expect(kind.error).not.toBeNull();
  });

  it("spend outlives the site: deleting it keeps the row, with no site", async () => {
    const site = must(
      await w.admin.from("sites").insert({ org_id: w.orgA, created_by: w.users.aAnalyst1.id, name: `${w.runId} doomed`, address: "1 Test St" }).select("id").single(),
      "site",
    ) as { id: string };
    const r = (await reserve({ siteId: site.id, amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string };
    expect(r.ok).toBe(true);
    expect(must(await w.admin.from("api_usage").select("site_name").eq("id", r.usageId).single(), "named")).toEqual({ site_name: `${w.runId} doomed` });
    // Deleted by an Admin with 2FA through RLS, as Admin → Sites does (A1).
    expect(must(await w.users.aAdmin.client.from("sites").delete().eq("id", site.id).select("id"), "delete site")).toHaveLength(1);
    const row = must(await w.admin.from("api_usage").select("site_id, site_name, status").eq("id", r.usageId).single(), "row");
    expect(row).toEqual({ site_id: null, site_name: `${w.runId} doomed`, status: "reserved" });
    await releaseSpend(w.admin, r.usageId);
    // The name is locked once recorded.
    expect((await w.admin.from("api_usage").update({ site_name: "renamed" }).eq("id", r.usageId)).error).not.toBeNull();
  });

  it("a reservation with no site has no site name", async () => {
    const r = (await reserve({ siteId: null, amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string };
    expect(must(await w.admin.from("api_usage").select("site_name").eq("id", r.usageId).single(), "row")).toEqual({ site_name: null });
    await releaseSpend(w.admin, r.usageId);
  });
});

describe("who can do what", () => {
  it("nobody's own login can reserve, settle or release, or write api_usage directly", async () => {
    const r = (await reserve({ amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string };
    for (const c of [w.users.aAdmin.client, w.users.aAnalyst1.client, w.users.aViewer.client]) {
      const res = await c.rpc("reserve_spend", { p_org: w.orgA, p_site: null, p_run: null, p_user: w.users.aAnalyst1.id, p_kind: "research", p_amount_aud: 1 });
      expect(res.error?.code).toBe("42501");
      expect((await c.rpc("settle_spend", { p_id: r.usageId, p_model: "x", p_cost_usd: 0, p_rate: 1.55, p_usage: {} })).error?.code).toBe("42501");
      expect((await c.rpc("release_spend", { p_id: r.usageId })).error?.code).toBe("42501");
      expect((await c.from("api_usage").insert({ org_id: w.orgA, kind: "research", reserved_aud: 1 })).error).not.toBeNull();
      const upd = await c.from("api_usage").update({ cost_aud: 0 }).eq("id", r.usageId).select("id");
      expect(upd.error !== null || !upd.data?.length).toBe(true);
      const del = await c.from("api_usage").delete().eq("id", r.usageId).select("id");
      expect(del.error !== null || !del.data?.length).toBe(true);
    }
    // The secret key can only read it too: writes go through the functions.
    expect((await w.admin.from("api_usage").update({ cost_aud: 0 }).eq("id", r.usageId)).error).not.toBeNull();
    const row = must(await w.admin.from("api_usage").select("status, cost_aud").eq("id", r.usageId).single(), "row");
    expect(row).toEqual({ status: "reserved", cost_aud: null });
    await releaseSpend(w.admin, r.usageId);
  });

  it("only the org's Admins read the spend record and api_spend; Analysts, Viewers and other orgs see nothing", async () => {
    const r = (await reserve({ amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string };
    const adminRows = must(await w.users.aAdmin.client.from("api_usage").select("id").eq("org_id", w.orgA), "admin") as { id: string }[];
    expect(adminRows.map((x) => x.id)).toContain(r.usageId);
    expect((must(await w.users.aAdmin.client.from("api_spend").select("org_id, reserved_aud").eq("org_id", w.orgA), "view") as unknown[]).length).toBe(1);
    for (const c of [w.users.aAnalyst1.client, w.users.aAnalyst2.client, w.users.aViewer.client, w.users.bAdmin.client, w.users.bAnalyst.client]) {
      expect(must(await c.from("api_usage").select("id").eq("org_id", w.orgA), "usage")).toHaveLength(0);
      expect(must(await c.from("api_spend").select("org_id").eq("org_id", w.orgA), "view")).toHaveLength(0);
    }
    await releaseSpend(w.admin, r.usageId);
  });

  it("spend_band: Admins and Analysts get only a band; Viewers and other orgs get nothing", async () => {
    await clearOpen();
    const probe = (await reserve({ amountAud: 1 })) as { ok: true; usageId: string; spentAud: number };
    await releaseSpend(w.admin, probe.usageId);
    const base = probe.spentAud - 1;

    await setCap(w.orgA, Math.ceil(base) + 100);
    expect(await spendBand(w.users.aAnalyst1.client, w.orgA)).toBe("ok");
    expect(await spendBand(w.users.aAdmin.client, w.orgA)).toBe("ok");

    await setCap(w.orgA, Math.ceil(base) + 14); // one A$12 reservation takes it past 80%
    const r = (await reserve()) as { ok: true; usageId: string };
    expect(r.ok).toBe(true);
    expect(await spendBand(w.users.aAnalyst1.client, w.orgA)).toBe("near");

    await setCap(w.orgA, Math.floor(base) + 12); // total (base + 12) is now at or over the cap
    expect(await spendBand(w.users.aAnalyst2.client, w.orgA)).toBe("used");

    expect(await spendBand(w.users.aViewer.client, w.orgA)).toBeNull();
    expect(await spendBand(w.users.bAdmin.client, w.orgA)).toBeNull();
    await releaseSpend(w.admin, r.usageId);
    await setCap(w.orgA, 100);
  });

  it("the Admin's Spend overview reads the month; the usage report reads the financial year; Analysts get nothing", async () => {
    await clearOpen();
    const r = (await reserve({ amountAud: 1, kind: "paste_sales" })) as { ok: true; usageId: string };
    const now = new Date();
    const o = await loadSpendOverview(w.users.aAdmin.client, w.orgA, now);
    expect(o).not.toBeNull();
    expect(o!.summary.reservedAud).toBe(1);

    const rows = await loadUsageRows(w.users.aAdmin.client, w.orgA, fyRange(fyOf(now)), now);
    expect(rows).not.toBeNull();
    expect(rows!.some((e) => e.id === r.usageId && e.status === "reserved" && e.kind === "paste_sales" && e.siteName)).toBe(true);
    const settled = rows!.find((e) => e.status === "settled" && e.costAud === 1.9995)!;
    expect(settled).toMatchObject({ costUsd: 1.29, rate: 1.55, searches: 18, fetches: 9, inputTokens: 200_000, byUserId: w.users.aAnalyst1.id, model: "claude-opus-5-5" });
    // Newest first.
    const times = rows!.map((e) => e.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    // Another financial year holds none of them.
    expect(await loadUsageRows(w.users.aAdmin.client, w.orgA, fyRange(fyOf(now) - 1), now)).toEqual([]);
    // Analysts, Viewers and another org's Admin read nothing (RLS).
    for (const c of [w.users.aAnalyst1.client, w.users.aViewer.client, w.users.bAdmin.client]) {
      expect(await loadUsageRows(c, w.orgA, fyRange(fyOf(now)), now)).toEqual([]);
    }
    await releaseSpend(w.admin, r.usageId);
  });
});

describe("budget and rate settings", () => {
  it("an Admin saves both; audited; nothing else on the organisation changes", async () => {
    const before = must(await w.admin.from("organisations").select("defaults, updated_at").eq("id", w.orgA).single(), "org") as { defaults: unknown; updated_at: string };
    const r = await saveSpendSettings(w.users.aAdmin.client, { orgId: w.orgA, role: "admin" }, { cap: "150", rate: "1.6" }, before.updated_at);
    expect(r).toEqual({ ok: true, capAud: 150, rate: 1.6 });
    const after = must(await w.admin.from("organisations").select("defaults, monthly_spend_cap_aud, usd_aud_rate").eq("id", w.orgA).single(), "org");
    expect(after).toEqual({ defaults: before.defaults, monthly_spend_cap_aud: 150, usd_aud_rate: 1.6 });
    const audit = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "organisations").eq("entity_id", w.orgA), "audit") as {
      action: string;
      user_id: string | null;
      detail: { changed?: string[] };
    }[];
    expect(
      audit.some((x) => x.action === "update" && x.user_id === w.users.aAdmin.id && x.detail.changed?.includes("monthly_spend_cap_aud") && x.detail.changed.includes("usd_aud_rate")),
    ).toBe(true);
  });

  it("refuses values out of range, in the app and in the database", async () => {
    const seen = (await orgRow(w.orgA)).updated_at;
    for (const bad of [
      { cap: "100.5", rate: "1.55" },
      { cap: "1001", rate: "1.55" },
      { cap: "100", rate: "0.9" },
      { cap: "100", rate: "2.6" },
    ]) {
      expect((await saveSpendSettings(w.users.aAdmin.client, { orgId: w.orgA, role: "admin" }, bad, seen)).ok).toBe(false);
    }
    expect((await w.users.aAdmin.client.from("organisations").update({ monthly_spend_cap_aud: 100.5 }).eq("id", w.orgA)).error?.code).toBe("23514");
    expect((await w.users.aAdmin.client.from("organisations").update({ monthly_spend_cap_aud: 1001 }).eq("id", w.orgA)).error?.code).toBe("23514");
    expect((await w.users.aAdmin.client.from("organisations").update({ usd_aud_rate: 3 }).eq("id", w.orgA)).error?.code).toBe("23514");
    expect((await orgRow(w.orgA)).updated_at).toBe(seen);
  });

  it("Analysts, Viewers, a forged role and another org's Admin change nothing", async () => {
    const seen = (await orgRow(w.orgA)).updated_at;
    expect(await saveSpendSettings(w.users.aAnalyst1.client, { orgId: w.orgA, role: "analyst" }, { cap: "500", rate: "1.5" }, seen)).toEqual({ ok: false, error: SPEND_SETTINGS_NOT_ALLOWED });
    for (const c of [w.users.aAnalyst1.client, w.users.aViewer.client, w.users.bAdmin.client]) {
      expect(await saveSpendSettings(c, { orgId: w.orgA, role: "admin" }, { cap: "500", rate: "1.5" }, seen)).toEqual({ ok: false, error: SPEND_SETTINGS_CONFLICT });
    }
    expect((await orgRow(w.orgA)).updated_at).toBe(seen);
  });

  it("refuses a save from a page that's out of date", async () => {
    const seen = (await orgRow(w.orgA)).updated_at;
    await setCap(w.orgA, 120);
    expect(await saveSpendSettings(w.users.aAdmin.client, { orgId: w.orgA, role: "admin" }, { cap: "90", rate: "1.55" }, seen)).toEqual({
      ok: false,
      error: SPEND_SETTINGS_CONFLICT,
    });
    expect((await orgRow(w.orgA)).monthly_spend_cap_aud).toBe(120);
  });
});
