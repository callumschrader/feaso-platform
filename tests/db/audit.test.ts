/**
 * Audit log: triggers record create / update / publish / delete; the app
 * records export / share / research via log_event(); nobody can tamper with it.
 * STAGING only (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorld, destroyWorld, must, ok, type World } from "./fixtures";

let w: World;

beforeAll(async () => {
  w = await createWorld();
});

afterAll(async () => {
  await destroyWorld(w);
});

async function auditFor(entityId: string) {
  return must(
    await w.admin.from("audit_log").select("*").eq("entity_id", entityId).order("created_at"),
    "audit rows",
  ) as { action: string; user_id: string | null; entity: string; org_id: string; detail: Record<string, unknown> }[];
}

describe("audit log", () => {
  it("records create, update and delete with the acting user", async () => {
    const c = w.users.aAnalyst1.client;
    const uid = w.users.aAnalyst1.id;
    const site = must(await c.from("sites").insert({ org_id: w.orgA, name: "Audited" }).select("id").single(), "insert");
    ok(await c.from("sites").update({ name: "Audited 2", frontage_m: 15.24 }).eq("id", site.id), "update");
    ok(await c.from("sites").update({ name: "Audited 2" }).eq("id", site.id), "no-op update");
    // Only Admins delete sites (A1); the delete is recorded against them, with the site's name.
    ok(await w.users.aAdmin.client.from("sites").delete().eq("id", site.id), "delete");

    const rows = await auditFor(site.id);
    expect(rows.map((r) => r.action)).toEqual(["create", "update", "delete"]);
    expect(rows.slice(0, 2).every((r) => r.user_id === uid)).toBe(true);
    expect(rows[2].user_id).toBe(w.users.aAdmin.id);
    expect(rows.every((r) => r.entity === "sites" && r.org_id === w.orgA)).toBe(true);
    expect(rows[1].detail.changed).toEqual(["frontage_m", "name"]);
    expect((rows[2].detail.row as { name: string }).name).toBe("Audited 2");
  });

  it("records publishing a report as 'publish'", async () => {
    const c = w.users.aAnalyst1.client;
    ok(await c.from("reports").update({ published: true }).eq("id", w.a.reportDraft), "publish");
    const rows = await auditFor(w.a.reportDraft);
    expect(rows.at(-1)!.action).toBe("publish");
  });

  it("records app events through log_event as the calling user", async () => {
    const c = w.users.aAnalyst1.client;
    const id = must(
      await c.rpc("log_event", {
        p_org_id: w.orgA, p_action: "export", p_entity: "reports",
        p_entity_id: w.a.reportPublished, p_detail: { format: "pdf" },
      }),
      "log_event",
    );
    const row = must(await w.admin.from("audit_log").select("*").eq("id", id).single(), "reload");
    expect(row).toMatchObject({ action: "export", user_id: w.users.aAnalyst1.id, org_id: w.orgA, detail: { format: "pdf" } });
  });

  it("records an Admin adding a member and generating an access link (as inviteMember does)", async () => {
    const c = w.users.aAdmin.client;
    const created = await w.admin.auth.admin.createUser({ email: `rls-${Date.now()}-link@example.com`, email_confirm: false });
    const userId = must(created, "create").user!.id;
    try {
      const added = must(
        await c.from("memberships").insert({ org_id: w.orgA, user_id: userId, role: "viewer" }).select("id").single(),
        "insert membership",
      );
      const id = must(
        await c.rpc("log_event", {
          p_org_id: w.orgA, p_action: "share", p_entity: "memberships",
          p_entity_id: added.id, p_detail: { event: "access_link", delivery: "link" },
        }),
        "log_event",
      );
      const row = must(await w.admin.from("audit_log").select("*").eq("id", id).single(), "reload");
      expect(row).toMatchObject({ action: "share", entity: "memberships", entity_id: added.id, user_id: w.users.aAdmin.id });
      ok(await w.admin.from("memberships").delete().eq("id", added.id), "remove");
    } finally {
      await w.admin.auth.admin.deleteUser(userId);
    }
  });

  it("log_event refuses create/update/delete (those come from triggers only)", async () => {
    for (const action of ["create", "update", "delete"]) {
      const res = await w.users.aAdmin.client.rpc("log_event", { p_org_id: w.orgA, p_action: action, p_entity: "sites" });
      expect(res.error, action).not.toBeNull();
    }
  });

  it("only Admins can read the log", async () => {
    const admin = must(await w.users.aAdmin.client.from("audit_log").select("id").eq("org_id", w.orgA), "admin read");
    expect(admin.length).toBeGreaterThan(0);
    const analyst = must(await w.users.aAnalyst1.client.from("audit_log").select("id").eq("org_id", w.orgA), "analyst read");
    expect(analyst).toHaveLength(0);
  });

  it("cannot be written, edited or deleted by any user, Admins included", async () => {
    const c = w.users.aAdmin.client;
    const [row] = await auditFor(w.a.reportDraft);

    const ins = await c.from("audit_log").insert({ org_id: w.orgA, action: "create", entity: "sites" });
    expect(ins.error).not.toBeNull();

    const upd = await c.from("audit_log").update({ action: "share" }).eq("id", (row as unknown as { id: string }).id).select("id");
    if (!upd.error) expect(upd.data).toHaveLength(0);

    const del = await c.from("audit_log").delete().eq("org_id", w.orgA).select("id");
    if (!del.error) expect(del.data).toHaveLength(0);

    const after = await auditFor(w.a.reportDraft);
    expect(after.length).toBeGreaterThan(0);
    expect(after[0]).toEqual(row);
  });
});
