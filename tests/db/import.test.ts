/**
 * The legacy-site import (scripts/import-sites.mts) against STAGING, into a
 * throwaway org with an invented site. Real exports are never used in tests.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countRows, importPlan } from "@/lib/import/apply";
import { fakeExport } from "@/lib/import/fake-export";
import { planImport, type ImportPlan } from "@/lib/import/legacy-site";
import { createWorld, destroyWorld, must, ok, type World } from "./fixtures";
import { shareWithAll } from "./share-fixtures";

let w: World;
let plan: ImportPlan;

beforeAll(async () => {
  w = await createWorld();
  plan = planImport(fakeExport(), { orgId: w.orgA, ownerId: w.users.aAdmin.id }, {
    fake000000001: { unaccepted: ["maxFSR"] },
  });
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("import", () => {
  it("creates the site, scenario, research run and sales, with the active scenario set", async () => {
    const res = await importPlan(w.admin, plan);
    expect(res).toEqual({ status: "created", counts: { sites: 1, scenarios: 1, research: 1, sales: 2 } });

    const site = must(await w.admin.from("sites").select("*").eq("id", plan.siteId).single(), "site");
    expect(site).toMatchObject({
      org_id: w.orgA,
      created_by: w.users.aAdmin.id,
      status: "full",
      research_status: "done",
      visibility: "organisation",
      active_scenario_id: plan.scenarioId,
    });
    expect(site.controls.maxFSR).toEqual({ value: 0.5, source: "imported", accepted: false });
    expect(site.checks).toEqual(fakeExport().checks);

    const sales = must(await w.admin.from("sales_evidence").select("sold_date, land_m2").eq("site_id", plan.siteId).order("sold_date"), "sales");
    expect(sales).toEqual([
      { sold_date: "2025-07-01", land_m2: null },
      { sold_date: "2026-01-01", land_m2: 300 },
    ]);
  });

  it("records the import in the audit log (no user: secret key)", async () => {
    const rows = must(await w.admin.from("audit_log").select("action, entity, user_id").eq("entity_id", plan.siteId), "audit");
    expect(rows).toContainEqual({ action: "create", entity: "sites", user_id: null });
  });

  it("never imports twice or overwrites", async () => {
    ok(await w.admin.from("sites").update({ name: "Renamed since import" }).eq("id", plan.siteId), "rename");
    expect(await importPlan(w.admin, plan)).toEqual({ status: "skipped", reason: "already imported" });
    expect(await countRows(w.admin, plan.siteId)).toEqual({ sites: 1, scenarios: 1, research: 1, sales: 2 });
    const site = must(await w.admin.from("sites").select("name").eq("id", plan.siteId).single(), "site");
    expect(site.name).toBe("Renamed since import");
  });

  it("refuses a different site at an address the org already has", async () => {
    const other = planImport(fakeExport({ id: "fake000000002", address: " 1 EXAMPLE STREET, Exampleville NSW 2000" }), {
      orgId: w.orgA,
      ownerId: w.users.aAdmin.id,
    });
    await expect(importPlan(w.admin, { ...other, site: { ...other.site, address: plan.site.address } })).rejects.toThrow(/different site at this address/);
    expect(must(await w.admin.from("sites").select("id").eq("id", other.siteId), "lookup")).toEqual([]);
  });

  it("removes a partly imported site when a later step fails", async () => {
    const broken = planImport(fakeExport({ id: "fake000000003", address: "3 Broken Lane" }), { orgId: w.orgA, ownerId: w.users.aAdmin.id });
    broken.sales[1] = { ...broken.sales[1], source: "not-a-source" }; // violates a check constraint
    await expect(importPlan(w.admin, broken)).rejects.toThrow(/insert sales evidence[\s\S]*partial site was removed/);
    for (const [table, column] of [["sites", "id"], ["scenarios", "site_id"], ["research_runs", "site_id"], ["sales_evidence", "site_id"]]) {
      expect(must(await w.admin.from(table).select("id").eq(column, broken.siteId), table)).toEqual([]);
    }
  });
});

describe("who can see an imported site", () => {
  it("only once it's shared; Viewers don't see its research", async () => {
    // Unshared until an Admin shares it (site_shares, 30 Dec 2026).
    for (const who of ["aAnalyst1", "aViewer"] as const) {
      const rows = must(await w.users[who].client.from("sites").select("id").eq("id", plan.siteId), who);
      expect(rows).toHaveLength(0);
    }
    await shareWithAll(plan.siteId);
    for (const who of ["aAnalyst1", "aViewer"] as const) {
      const rows = must(await w.users[who].client.from("sites").select("id").eq("id", plan.siteId), who);
      expect(rows).toHaveLength(1);
    }
    const research = must(await w.users.aViewer.client.from("research_runs").select("id").eq("site_id", plan.siteId), "viewer research");
    expect(research).toEqual([]);
  });

  it("other organisations can't see it", async () => {
    for (const who of ["bAdmin", "bAnalyst"] as const) {
      expect(must(await w.users[who].client.from("sites").select("id").eq("id", plan.siteId), who)).toEqual([]);
    }
  });

  it("Analysts can't edit it (the owner is the Admin)", async () => {
    const res = await w.users.aAnalyst1.client.from("sites").update({ name: "x" }).eq("id", plan.siteId).select("id");
    expect(res.data ?? []).toEqual([]);
  });
});
