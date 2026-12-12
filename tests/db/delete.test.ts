/**
 * Admin → Sites (Package A1): deleting a site, against STAGING.
 *  - Admin with 2FA only (app check and RLS); the typed name must match
 *  - children cascade; spend is kept with the site's name; the audit log
 *    records the delete against the Admin, with the site's name
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE_NAME_MISMATCH, DELETE_NOT_ALLOWED, deleteSite, listSitesForAdmin } from "@/lib/sites/delete";
import { createSite, type Actor } from "@/lib/sites/save";
import { releaseSpend, reserveSpend } from "@/lib/spend/ledger";
import { createWorld, destroyWorld, must, ok, signInFresh, type TestUser, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await createWorld();
}, 120_000);
afterAll(async () => {
  await destroyWorld(w);
}, 120_000);

const actor = (u: TestUser, role: Actor["role"]): Actor => ({ userId: u.id, orgId: w.orgA, role });

async function siteWithChildren(name: string) {
  const r = await createSite(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), { name, address: "1 Delete St, Earlwood", share: true });
  expect(r.ok).toBe(true);
  const id = (r as { siteId: string }).siteId;
  ok(await w.users.aAnalyst1.client.from("sales_evidence").insert({ org_id: w.orgA, site_id: id, address: "2 Sale St, Earlwood", sold_date: "2026-08-01", price: 2_000_000, source: "manual" }), "sale");
  ok(await w.admin.from("research_runs").insert({ org_id: w.orgA, site_id: id, run_by: w.users.aAnalyst1.id, status: "ok" }), "run");
  return id;
}

describe("Admin → Sites", () => {
  it("lists every org site with what deleting it would remove", async () => {
    const id = await siteWithChildren(`${w.runId} listed`);
    const rows = await listSitesForAdmin(w.users.aAdmin.client, w.orgA);
    const row = rows!.find((r) => r.id === id)!;
    expect(row.counts).toEqual({ scenarios: 1, sales: 1, researchRuns: 1, lenderTerms: 0, reports: 0 });
    expect(rows!.every((r) => r.id !== w.b.site)).toBe(true);
  });

  it("an Admin with 2FA deletes the site and everything under it; spend keeps the name; the audit log names the Admin and the site", async () => {
    const name = `${w.runId} doomed site`;
    const id = await siteWithChildren(name);
    const spend = await reserveSpend(w.admin, { orgId: w.orgA, siteId: id, runId: null, userId: w.users.aAnalyst1.id, kind: "paste_sales", amountAud: 1 });
    expect(spend.ok).toBe(true);
    const usageId = (spend as { usageId: string }).usageId;

    expect(await deleteSite(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), id, ` ${name} `)).toEqual({ ok: true });

    for (const t of ["sites", "scenarios", "sales_evidence", "research_runs"]) {
      const col = t === "sites" ? "id" : "site_id";
      expect(must(await w.admin.from(t).select("id").eq(col, id), t), t).toHaveLength(0);
    }
    expect(must(await w.admin.from("api_usage").select("site_id, site_name").eq("id", usageId).single(), "spend")).toEqual({ site_id: null, site_name: name });
    await releaseSpend(w.admin, usageId);

    const audit = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "sites").eq("entity_id", id).eq("action", "delete"), "audit") as {
      user_id: string;
      detail: { row: { name: string } };
    }[];
    expect(audit).toHaveLength(1);
    expect(audit[0].user_id).toBe(w.users.aAdmin.id);
    expect(audit[0].detail.row.name).toBe(name);
  });

  it("the typed name must match; nothing is deleted otherwise", async () => {
    const name = `${w.runId} Name Check`;
    const id = await siteWithChildren(name);
    const a = actor(w.users.aAdmin, "admin");
    expect(await deleteSite(w.users.aAdmin.client, a, id, name.toLowerCase())).toEqual({ ok: false, error: DELETE_NAME_MISMATCH });
    expect(await deleteSite(w.users.aAdmin.client, a, id, "")).toEqual({ ok: false, error: DELETE_NAME_MISMATCH });
    expect(must(await w.admin.from("sites").select("id").eq("id", id), "kept")).toHaveLength(1);
  });

  it("refused: the Analyst owner, a Viewer, a forged Admin role, an Admin without 2FA, another org's Admin", async () => {
    const name = `${w.runId} protected`;
    const id = await siteWithChildren(name);
    expect(await deleteSite(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), id, name)).toEqual({ ok: false, error: DELETE_NOT_ALLOWED });
    expect(await deleteSite(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), id, name)).toEqual({ ok: false, error: DELETE_NOT_ALLOWED });
    // Forged role: the app check passes, RLS refuses.
    expect((await deleteSite(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "admin"), id, name)).ok).toBe(false);
    expect((await deleteSite(await signInFresh(w.users.aAdmin), actor(w.users.aAdmin, "admin"), id, name)).ok).toBe(false);
    expect((await deleteSite(w.users.bAdmin.client, { userId: w.users.bAdmin.id, orgId: w.orgB, role: "admin" }, id, name)).ok).toBe(false);
    expect(must(await w.admin.from("sites").select("id").eq("id", id), "kept")).toHaveLength(1);
    expect(must(await w.admin.from("scenarios").select("id").eq("site_id", id), "scenario kept")).toHaveLength(1);
  });
});
