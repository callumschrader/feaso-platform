/**
 * ITP 3: cross-organisation isolation and role enforcement, through the real
 * Data API with real user sessions. Runs against STAGING only (npm run test:db).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createWorld, destroyWorld, must, ok, signInFresh, type World } from "./fixtures";

let w: World;

beforeAll(async () => {
  w = await createWorld();
});

afterAll(async () => {
  await destroyWorld(w);
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

async function selectIds(client: SupabaseClient, table: string, column: string, value: string) {
  const res = await client.from(table).select("*").eq(column, value);
  expect(res.error, `${table} select error`).toBeNull();
  return (res.data ?? []).map((r: Record<string, unknown>) => (r.id ?? r.org_id) as string);
}

async function expectInsertDenied(client: SupabaseClient, table: string, row: Record<string, unknown>) {
  const res = await client.from(table).insert(row).select();
  expect(res.error, `insert into ${table} should be refused`).not.toBeNull();
  expect(res.error!.code).toBe("42501");
}

/** RLS turns a forbidden UPDATE/DELETE into "0 rows affected", or the call errors. */
async function expectUpdateBlocked(client: SupabaseClient, table: string, id: string, patch: Record<string, unknown>) {
  const res = await client.from(table).update(patch).eq("id", id).select("id");
  if (!res.error) expect(res.data, `update on ${table} should affect 0 rows`).toHaveLength(0);
  const after = must(await w.admin.from(table).select("*").eq("id", id).single(), `reload ${table}`);
  for (const [k, v] of Object.entries(patch)) expect(after[k]).not.toEqual(v);
}

async function expectDeleteBlocked(client: SupabaseClient, table: string, id: string) {
  const res = await client.from(table).delete().eq("id", id).select("id");
  if (!res.error) expect(res.data, `delete on ${table} should affect 0 rows`).toHaveLength(0);
  const still = must(await w.admin.from(table).select("id").eq("id", id), `reload ${table}`);
  expect(still, `${table} row should still exist`).toHaveLength(1);
}

const ORG_TABLES = [
  "memberships",
  "sites",
  "scenarios",
  "research_runs",
  "sales_evidence",
  "lender_terms",
  "reports",
  "audit_log",
  "api_spend",
] as const;

// ---------------------------------------------------------------------------
// Cross-organisation isolation
// ---------------------------------------------------------------------------

describe("a user in a second organisation", () => {
  for (const who of ["bAnalyst", "bAdmin"] as const) {
    describe(who, () => {
      it("cannot read the organisation row", async () => {
        expect(await selectIds(w.users[who].client, "organisations", "id", w.orgA)).toHaveLength(0);
      });

      for (const table of ORG_TABLES) {
        it(`reads no org A rows from ${table}`, async () => {
          expect(await selectIds(w.users[who].client, table, "org_id", w.orgA)).toHaveLength(0);
        });
      }

      it("cannot insert into org A", async () => {
        const c = w.users[who].client;
        const uid = w.users[who].id;
        await expectInsertDenied(c, "sites", { org_id: w.orgA, created_by: uid, name: "intruder" });
        await expectInsertDenied(c, "scenarios", { org_id: w.orgA, site_id: w.a.sharedSite, name: "x", dev_type: "duplex" });
        await expectInsertDenied(c, "research_runs", { org_id: w.orgA, site_id: w.a.sharedSite, run_by: uid });
        await expectInsertDenied(c, "sales_evidence", { org_id: w.orgA, site_id: w.a.sharedSite, address: "9 Evil St" });
        await expectInsertDenied(c, "lender_terms", { org_id: w.orgA, lender: "Evil Bank" });
        await expectInsertDenied(c, "reports", { org_id: w.orgA, site_id: w.a.sharedSite, version: 99 });
        await expectInsertDenied(c, "memberships", { org_id: w.orgA, user_id: uid, role: "admin" });
      });

      it("cannot attach a row in its own org to an org A site", async () => {
        const res = await w.users[who].client
          .from("scenarios")
          .insert({ org_id: w.orgB, site_id: w.a.sharedSite, name: "x", dev_type: "duplex" })
          .select();
        expect(res.error).not.toBeNull();
      });

      it("cannot update or delete org A rows", async () => {
        const c = w.users[who].client;
        await expectUpdateBlocked(c, "organisations", w.orgA, { name: "hijacked" });
        await expectUpdateBlocked(c, "sites", w.a.sharedSite, { name: "hijacked" });
        await expectUpdateBlocked(c, "scenarios", w.a.scenarioShared, { name: "hijacked" });
        await expectUpdateBlocked(c, "reports", w.a.reportPublished, { version: 999 });
        await expectUpdateBlocked(c, "lender_terms", w.a.lenderOrgWide, { lender: "hijacked" });
        await expectDeleteBlocked(c, "sites", w.a.sharedSite);
        await expectDeleteBlocked(c, "scenarios", w.a.scenarioShared);
        await expectDeleteBlocked(c, "sales_evidence", w.a.salesUnlicensed);
        await expectDeleteBlocked(c, "reports", w.a.reportPublished);
        await expectDeleteBlocked(c, "lender_terms", w.a.lenderOrgWide);
      });

      it("cannot log audit events against org A", async () => {
        const res = await w.users[who].client.rpc("log_event", {
          p_org_id: w.orgA, p_action: "export", p_entity: "sites", p_entity_id: w.a.sharedSite,
        });
        expect(res.error).not.toBeNull();
      });
    });
  }

  it("cannot move its own site into org A", async () => {
    const res = await w.users.bAnalyst.client
      .from("sites").update({ org_id: w.orgA }).eq("id", w.b.site).select("id");
    expect(res.error?.code).toBe("42501");
  });

  it("cannot move its own scenario onto an org A site", async () => {
    const res = await w.users.bAnalyst.client
      .from("scenarios").update({ site_id: w.a.sharedSite }).eq("id", w.b.scenario).select("id");
    expect(res.error).not.toBeNull();
  });

  it("does see its own organisation's data (sanity check)", async () => {
    expect(await selectIds(w.users.bAnalyst.client, "sites", "id", w.b.site)).toEqual([w.b.site]);
  });
});

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------

describe("a Viewer", () => {
  const v = () => w.users.aViewer.client;
  const uid = () => w.users.aViewer.id;

  it("reads organisation-shared sites and their scenarios only", async () => {
    expect(await selectIds(v(), "sites", "org_id", w.orgA)).toEqual([w.a.sharedSite]);
    expect(await selectIds(v(), "scenarios", "org_id", w.orgA)).toEqual([w.a.scenarioShared]);
  });

  it("reads published reports only", async () => {
    expect(await selectIds(v(), "reports", "org_id", w.orgA)).toEqual([w.a.reportPublished]);
  });

  it("reads no research runs, lender terms, licensed sales, audit log or spend", async () => {
    expect(await selectIds(v(), "research_runs", "org_id", w.orgA)).toHaveLength(0);
    expect(await selectIds(v(), "lender_terms", "org_id", w.orgA)).toHaveLength(0);
    expect(await selectIds(v(), "sales_evidence", "org_id", w.orgA)).toEqual([w.a.salesUnlicensed]);
    expect(await selectIds(v(), "audit_log", "org_id", w.orgA)).toHaveLength(0);
    expect(await selectIds(v(), "api_spend", "org_id", w.orgA)).toHaveLength(0);
  });

  it("cannot insert anything", async () => {
    await expectInsertDenied(v(), "sites", { org_id: w.orgA, created_by: uid(), name: "viewer site" });
    await expectInsertDenied(v(), "scenarios", { org_id: w.orgA, site_id: w.a.sharedSite, name: "x", dev_type: "duplex" });
    await expectInsertDenied(v(), "research_runs", { org_id: w.orgA, site_id: w.a.sharedSite, run_by: uid() });
    await expectInsertDenied(v(), "sales_evidence", { org_id: w.orgA, site_id: w.a.sharedSite, address: "3 Viewer St" });
    await expectInsertDenied(v(), "lender_terms", { org_id: w.orgA, lender: "Viewer Bank" });
    await expectInsertDenied(v(), "lender_terms", { org_id: w.orgA, site_id: w.a.sharedSite, lender: "Viewer Bank" });
    await expectInsertDenied(v(), "reports", { org_id: w.orgA, site_id: w.a.sharedSite, version: 50 });
    await expectInsertDenied(v(), "memberships", { org_id: w.orgA, user_id: uid(), role: "admin" });
  });

  it("cannot update anything, including its own role", async () => {
    await expectUpdateBlocked(v(), "sites", w.a.sharedSite, { name: "viewer edit" });
    await expectUpdateBlocked(v(), "scenarios", w.a.scenarioShared, { name: "viewer edit" });
    await expectUpdateBlocked(v(), "reports", w.a.reportPublished, { version: 77 });
    await expectUpdateBlocked(v(), "sales_evidence", w.a.salesUnlicensed, { price: 1 });
    await expectUpdateBlocked(v(), "organisations", w.orgA, { name: "viewer edit" });
    const own = must(
      await w.admin.from("memberships").select("id").eq("user_id", uid()).single(),
      "viewer membership",
    );
    await expectUpdateBlocked(v(), "memberships", own.id, { role: "admin" });
  });

  it("cannot delete anything", async () => {
    await expectDeleteBlocked(v(), "sites", w.a.sharedSite);
    await expectDeleteBlocked(v(), "scenarios", w.a.scenarioShared);
    await expectDeleteBlocked(v(), "reports", w.a.reportPublished);
    await expectDeleteBlocked(v(), "sales_evidence", w.a.salesUnlicensed);
  });
});

// ---------------------------------------------------------------------------
// Roles inside one organisation
// ---------------------------------------------------------------------------

describe("roles within an organisation", () => {
  it("an Analyst cannot see another Analyst's private site or its scenarios", async () => {
    const c = w.users.aAnalyst2.client;
    expect(await selectIds(c, "sites", "org_id", w.orgA)).toEqual([w.a.sharedSite]);
    expect(await selectIds(c, "scenarios", "id", w.a.scenarioPrivate)).toHaveLength(0);
  });

  it("an Analyst cannot edit another Analyst's site, even when shared", async () => {
    const c = w.users.aAnalyst2.client;
    await expectUpdateBlocked(c, "sites", w.a.sharedSite, { name: "not mine" });
    await expectUpdateBlocked(c, "scenarios", w.a.scenarioShared, { name: "not mine" });
    await expectInsertDenied(c, "scenarios", { org_id: w.orgA, site_id: w.a.sharedSite, name: "x", dev_type: "duplex" });
    await expectDeleteBlocked(c, "sites", w.a.sharedSite);
  });

  it("an Analyst cannot see an Admin's private site", async () => {
    expect(await selectIds(w.users.aAnalyst1.client, "sites", "id", w.a.adminPrivateSite)).toHaveLength(0);
  });

  it("an Analyst can create and edit their own site and its scenario", async () => {
    const c = w.users.aAnalyst1.client;
    const site = must(
      await c.from("sites").insert({ org_id: w.orgA, name: "Analyst new" }).select("id, created_by").single(),
      "analyst insert",
    );
    expect(site.created_by).toBe(w.users.aAnalyst1.id); // default auth.uid()
    ok(await c.from("scenarios").insert({ org_id: w.orgA, site_id: site.id, name: "s", dev_type: "townhouses" }), "scenario");
    const upd = must(await c.from("sites").update({ name: "Analyst renamed" }).eq("id", site.id).select("id"), "update");
    expect(upd).toHaveLength(1);
  });

  it("an Analyst cannot create a site on someone else's behalf or change its owner", async () => {
    const c = w.users.aAnalyst1.client;
    await expectInsertDenied(c, "sites", { org_id: w.orgA, created_by: w.users.aAnalyst2.id, name: "spoof" });
    const res = await c.from("sites").update({ created_by: w.users.aAnalyst2.id }).eq("id", w.a.privateSite).select("id");
    expect(res.error?.code).toBe("42501");
  });

  it("an Analyst reads org-wide lender terms but cannot change them", async () => {
    const c = w.users.aAnalyst1.client;
    expect(await selectIds(c, "lender_terms", "id", w.a.lenderOrgWide)).toEqual([w.a.lenderOrgWide]);
    await expectUpdateBlocked(c, "lender_terms", w.a.lenderOrgWide, { lender: "analyst edit" });
    await expectInsertDenied(c, "lender_terms", { org_id: w.orgA, lender: "Analyst Bank" });
  });

  it("an Analyst cannot raise their own role or add members", async () => {
    const c = w.users.aAnalyst1.client;
    const own = must(
      await w.admin.from("memberships").select("id").eq("user_id", w.users.aAnalyst1.id).single(),
      "own membership",
    );
    await expectUpdateBlocked(c, "memberships", own.id, { role: "admin" });
    await expectInsertDenied(c, "memberships", { org_id: w.orgA, user_id: w.users.bAnalyst.id, role: "analyst" });
  });

  it("an Admin reads and edits every site in the organisation", async () => {
    const c = w.users.aAdmin.client;
    const ids = await selectIds(c, "sites", "org_id", w.orgA);
    expect(ids).toEqual(expect.arrayContaining([w.a.privateSite, w.a.sharedSite, w.a.adminPrivateSite]));
    const upd = must(
      await c.from("sites").update({ council: "Admin edit" }).eq("id", w.a.privateSite).select("id"),
      "admin update",
    );
    expect(upd).toHaveLength(1);
    expect(await selectIds(c, "reports", "org_id", w.orgA)).toHaveLength(2);
  });

  it("an Admin manages org-wide lender terms and organisation settings", async () => {
    const c = w.users.aAdmin.client;
    expect(must(await c.from("lender_terms").update({ lender: "Admin Bank" }).eq("id", w.a.lenderOrgWide).select("id"), "lender")).toHaveLength(1);
    expect(must(await c.from("organisations").update({ monthly_spend_cap_aud: 120 }).eq("id", w.orgA).select("id"), "org")).toHaveLength(1);
  });

  it("the last Admin cannot be demoted or removed", async () => {
    const c = w.users.aAdmin.client;
    const own = must(
      await w.admin.from("memberships").select("id").eq("user_id", w.users.aAdmin.id).single(),
      "admin membership",
    );
    const demote = await c.from("memberships").update({ role: "analyst" }).eq("id", own.id).select("id");
    expect(demote.error?.message).toMatch(/at least one admin/);
    const remove = await c.from("memberships").delete().eq("id", own.id).select("id");
    expect(remove.error?.message).toMatch(/at least one admin/);
  });

  it("an Admin can change another member's role", async () => {
    const c = w.users.aAdmin.client;
    const m = must(
      await w.admin.from("memberships").select("id").eq("user_id", w.users.aAnalyst2.id).single(),
      "analyst2 membership",
    );
    expect(must(await c.from("memberships").update({ role: "viewer" }).eq("id", m.id).select("id"), "demote")).toHaveLength(1);
    expect(must(await c.from("memberships").update({ role: "analyst" }).eq("id", m.id).select("id"), "restore")).toHaveLength(1);
  });

  it("deleting a site (Admin with 2FA) removes its scenarios, including the active one", async () => {
    const c = w.users.aAnalyst1.client;
    const site = must(await c.from("sites").insert({ org_id: w.orgA, name: "to delete" }).select("id").single(), "site");
    const sc = must(
      await c.from("scenarios").insert({ org_id: w.orgA, site_id: site.id, name: "s", dev_type: "duplex" }).select("id").single(),
      "scenario",
    );
    ok(await c.from("sites").update({ active_scenario_id: sc.id }).eq("id", site.id), "set active");
    expect(must(await w.users.aAdmin.client.from("sites").delete().eq("id", site.id).select("id"), "delete")).toHaveLength(1);
    expect(must(await w.admin.from("scenarios").select("id").eq("id", sc.id), "reload")).toHaveLength(0);
  });

  it("only an Admin with 2FA can delete a site (A1): not its Analyst owner, a Viewer, an Admin without 2FA or another org's Admin", async () => {
    const site = must(
      await w.users.aAnalyst1.client.from("sites").insert({ org_id: w.orgA, name: "keep me", visibility: "organisation" }).select("id").single(),
      "site",
    ) as { id: string };
    const aal1Admin = await signInFresh(w.users.aAdmin);
    for (const c of [w.users.aAnalyst1.client, w.users.aViewer.client, aal1Admin, w.users.bAdmin.client]) {
      const res = await c.from("sites").delete().eq("id", site.id).select("id");
      expect(res.error !== null || !res.data?.length).toBe(true);
    }
    expect(must(await w.admin.from("sites").select("id").eq("id", site.id), "still there")).toHaveLength(1);
    // Analysts still remove their own sales rows when editing.
    const sale = must(
      await w.users.aAnalyst1.client.from("sales_evidence").insert({ org_id: w.orgA, site_id: site.id, address: "1 Sale St", sold_date: "2026-08-01", price: 1500000, source: "manual" }).select("id").single(),
      "sale",
    ) as { id: string };
    expect(must(await w.users.aAnalyst1.client.from("sales_evidence").delete().eq("id", sale.id).select("id"), "sale delete")).toHaveLength(1);
    expect(must(await w.users.aAdmin.client.from("sites").delete().eq("id", site.id).select("id"), "admin delete")).toHaveLength(1);
  });

  it("the active scenario must belong to the same site", async () => {
    const res = await w.users.aAnalyst1.client
      .from("sites").update({ active_scenario_id: w.a.scenarioShared }).eq("id", w.a.privateSite).select("id");
    expect(res.error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Anonymous (publishable key, no session)
// ---------------------------------------------------------------------------

describe("an anonymous caller", () => {
  for (const table of ["organisations", ...ORG_TABLES]) {
    it(`reads nothing from ${table}`, async () => {
      const res = await anonClient().from(table).select("*").limit(1);
      if (!res.error) expect(res.data).toHaveLength(0);
    });
  }

  it("cannot call log_event", async () => {
    const res = await anonClient().rpc("log_event", { p_org_id: w.orgA, p_action: "export", p_entity: "sites" });
    expect(res.error).not.toBeNull();
  });
});
