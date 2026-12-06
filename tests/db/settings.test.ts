/**
 * Phase 4b-3 against STAGING, run as each role's RLS client:
 *  - the target margin setting (Admins only; other defaults kept; every site
 *    recalculated; audited; conflict guard; forged roles write nothing);
 *  - the site area and frontage Confirmed flags (saved per tab, verdict held
 *    at Marginal at best, New site starts unconfirmed).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { isCurrent, readStoredResults } from "@/lib/sites/results";
import { createSite, NEW_SITE_SOURCE, saveEdit, type Actor } from "@/lib/sites/save";
import { saveTargetMargin, SETTINGS_CONFLICT, SETTINGS_NOT_ALLOWED } from "@/lib/sites/settings";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { seedFeasoSites } from "./feaso-fixtures";

let w: World;
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const org = async (id: string) =>
  must(await w.admin.from("organisations").select("defaults, updated_at").eq("id", id).single(), "org") as { defaults: Record<string, unknown>; updated_at: string };
const token = async (db: SupabaseClient, siteId: string) => versionToken((await loadSiteBundle(db, siteId, { includeResearch: false }))!);
const results = async (siteId: string) => {
  const b = (await loadSiteBundle(w.admin, siteId, { includeResearch: false }))!;
  return { bundle: b, stored: b.scenario ? readStoredResults(b.scenario.results) : null };
};

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
  ok(await w.admin.from("organisations").update({ defaults: { targetMarginPct: 20, keepMe: "yes" } }).eq("id", w.orgA), "seed org A defaults");
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("target margin setting", () => {
  it("an Admin saves it: only targetMarginPct changes, every site in the org is recalculated and current, and it's audited", async () => {
    const before = await org(w.orgA);
    const bBefore = await org(w.orgB);
    const r = await saveTargetMargin(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), "18.5", before.updated_at);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.outOfDate).toBe(0);
    expect(r.recalculated).toBeGreaterThanOrEqual(2);

    const after = await org(w.orgA);
    expect(after.defaults).toEqual({ targetMarginPct: 18.5, keepMe: "yes" });

    for (const siteId of [w.a.sharedSite, w.a.privateSite, w.a.adminPrivateSite]) {
      const { bundle, stored } = await results(siteId);
      if (!bundle.scenario) continue;
      expect(isCurrent(stored, bundle)).toBe(true);
      expect(stored?.summary?.targetPct ?? 18.5).toBe(18.5);
    }

    const audit = must(
      await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "organisations").eq("entity_id", w.orgA),
      "audit",
    ) as { action: string; user_id: string | null; detail: { changed?: string[] } }[];
    expect(audit.some((x) => x.action === "update" && x.user_id === w.users.aAdmin.id && x.detail.changed?.includes("defaults"))).toBe(true);

    // The other organisation is untouched.
    expect((await org(w.orgB)).updated_at).toBe(bBefore.updated_at);
  });

  it("refuses values outside 5–50% or off the 0.5 step, writing nothing", async () => {
    const before = await org(w.orgA);
    for (const bad of ["4.5", "50.5", "18.25", "abc", ""]) {
      const r = await saveTargetMargin(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), bad, before.updated_at);
      expect(r.ok).toBe(false);
    }
    expect((await org(w.orgA)).updated_at).toBe(before.updated_at);
  });

  it("refuses a save from a page that's out of date", async () => {
    const seen = (await org(w.orgA)).updated_at;
    ok(await w.admin.from("organisations").update({ defaults: { targetMarginPct: 19, keepMe: "yes" } }).eq("id", w.orgA), "someone else saves");
    expect(await saveTargetMargin(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), "21", seen)).toEqual({ ok: false, error: SETTINGS_CONFLICT });
    expect((await org(w.orgA)).defaults.targetMarginPct).toBe(19);
  });

  it("Analysts and Viewers can't change it, and RLS writes nothing even with a forged Admin role", async () => {
    const before = await org(w.orgA);
    expect(await saveTargetMargin(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), "25", before.updated_at)).toEqual({ ok: false, error: SETTINGS_NOT_ALLOWED });
    expect(await saveTargetMargin(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), "25", before.updated_at)).toEqual({ ok: false, error: SETTINGS_NOT_ALLOWED });
    for (const u of [w.users.aAnalyst1, w.users.aViewer]) {
      const r = await saveTargetMargin(u.client, actor(u, "admin"), "25", before.updated_at);
      expect(r.ok).toBe(false);
    }
    // Another org's Admin, forging org A's id.
    const r = await saveTargetMargin(w.users.bAdmin.client, actor(w.users.bAdmin, "admin", w.orgA), "25", before.updated_at);
    expect(r.ok).toBe(false);
    expect((await org(w.orgA)).updated_at).toBe(before.updated_at);
  });
});

describe("site area and frontage Confirmed flags", () => {
  it("saving an unconfirmed frontage on the Site tab stores the flag and source, and the frontage test is unresolved", async () => {
    const db = w.users.aAnalyst1.client;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.privateSite, await token(db, w.a.privateSite), "site", {
      site: { frontage_m: 15, frontage_accepted: false, frontage_source: "Placeholder" },
    });
    expect(r).toEqual({ ok: true });
    const row = must(await w.admin.from("sites").select("frontage_accepted, frontage_source").eq("id", w.a.privateSite).single(), "site");
    expect(row).toEqual({ frontage_accepted: false, frontage_source: "Placeholder" });
    const { bundle, stored } = await results(w.a.privateSite);
    expect(isCurrent(stored, bundle)).toBe(true);
    const frontage = stored!.standards!.find((t) => t.id === "frontage")!;
    expect(frontage).toMatchObject({ status: "unresolved", unconfirmed: ["frontage"] });
    expect(stored!.full?.verdict).not.toBe("go");
    expect(stored!.quick?.verdict).not.toBe("go");
  });

  it("re-ticking it from the quick screen confirms it again", async () => {
    const db = w.users.aAnalyst1.client;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.privateSite, await token(db, w.a.privateSite), "quick", { site: { frontage_accepted: true } });
    expect(r).toEqual({ ok: true });
    const { stored } = await results(w.a.privateSite);
    expect(stored!.standards!.find((t) => t.id === "frontage")!.unconfirmed ?? []).toEqual([]);
  });

  it("the quick screen can't change a source", async () => {
    const db = w.users.aAnalyst1.client;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.privateSite, await token(db, w.a.privateSite), "quick", { site: { frontage_source: "x" } });
    expect(r.ok).toBe(false);
  });

  it("a New site starts with site area and frontage unconfirmed, source \"Entered on New site\"", async () => {
    const r = await createSite(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), {
      name: `${w.runId} flags`,
      address: "1 Test Street",
      siteArea: 600,
      frontage: 15,
      share: false,
    });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    const row = must(
      await w.admin.from("sites").select("site_area_accepted, site_area_source, frontage_accepted, frontage_source").eq("id", r.siteId).single(),
      "new site",
    );
    expect(row).toEqual({ site_area_accepted: false, site_area_source: NEW_SITE_SOURCE, frontage_accepted: false, frontage_source: NEW_SITE_SOURCE });
    expect(NEW_SITE_SOURCE).toBe("Entered on New site");
  });
});
