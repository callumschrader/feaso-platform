/**
 * An Admin session that has not passed 2FA has no database access, and nor
 * has anyone else's once they've turned it on. STAGING only (npm run test:db).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createWorld, destroyWorld, enrollAndVerifyTotp, must, ok, signInFresh, verifyTotp, type World } from "./fixtures";

let w: World;

beforeAll(async () => {
  w = await createWorld();
});

afterAll(async () => {
  await destroyWorld(w);
});

async function aal(client: SupabaseClient) {
  const { data } = await client.auth.getClaims();
  return data?.claims.aal;
}

async function count(client: SupabaseClient, table: string, column: string, value: string) {
  const res = await client.from(table).select("*").eq(column, value);
  expect(res.error).toBeNull();
  return res.data!.length;
}

describe("Admin without 2FA", () => {
  let c: SupabaseClient;

  beforeAll(async () => {
    c = await signInFresh(w.users.aAdmin); // password only
  });

  it("has a password-only (aal1) session", async () => {
    expect(await aal(c)).toBe("aal1");
  });

  it("reads no organisation data", async () => {
    expect(await count(c, "organisations", "id", w.orgA)).toBe(0);
    for (const t of ["sites", "scenarios", "research_runs", "sales_evidence", "lender_terms", "reports", "audit_log", "api_spend"]) {
      expect(await count(c, t, "org_id", w.orgA), t).toBe(0);
    }
  });

  it("sees only its own membership row (so the app can ask for 2FA)", async () => {
    const rows = must(await c.from("memberships").select("user_id, role").eq("org_id", w.orgA), "memberships");
    expect(rows).toEqual([{ user_id: w.users.aAdmin.id, role: "admin" }]);
  });

  it("cannot write anything", async () => {
    const ins = await c.from("sites").insert({ org_id: w.orgA, name: "aal1 admin" }).select();
    expect(ins.error?.code).toBe("42501");

    const upd = await c.from("organisations").update({ name: "aal1 edit" }).eq("id", w.orgA).select("id");
    expect(upd.error).toBeNull();
    expect(upd.data).toHaveLength(0);

    const roles = await c.from("memberships").update({ role: "viewer" }).eq("user_id", w.users.aAnalyst1.id).select("id");
    expect(roles.data ?? []).toHaveLength(0);

    const log = await c.rpc("log_event", { p_org_id: w.orgA, p_action: "export", p_entity: "sites" });
    expect(log.error).not.toBeNull();
  });

  it("gets full Admin access once the session passes 2FA", async () => {
    const factors = must(await c.auth.mfa.listFactors(), "factors");
    const factor = factors.totp.find((f) => f.status === "verified")!;
    await verifyTotp(c, factor.id, w.users.aAdmin.totpSecret!, "aAdmin");
    expect(await aal(c)).toBe("aal2");

    expect(await count(c, "organisations", "id", w.orgA)).toBe(1);
    expect(await count(c, "sites", "org_id", w.orgA)).toBe(3);
    expect(await count(c, "audit_log", "org_id", w.orgA)).toBeGreaterThan(0);
  });
});

describe("a user promoted to Admin who has never set up 2FA", () => {
  it("loses access until they enrol, and the Analyst rules don't leak through", async () => {
    const membership = must(
      await w.admin.from("memberships").select("id").eq("user_id", w.users.aAnalyst2.id).single(),
      "analyst2 membership",
    );
    ok(await w.admin.from("memberships").update({ role: "admin" }).eq("id", membership.id), "promote");
    try {
      const c = await signInFresh(w.users.aAnalyst2);
      expect(await aal(c)).toBe("aal1");
      // As an Analyst they could read the shared site; as an Admin without 2FA, nothing.
      expect(await count(c, "sites", "org_id", w.orgA)).toBe(0);
      const own = must(await c.from("memberships").select("role").eq("user_id", w.users.aAnalyst2.id), "own");
      expect(own).toEqual([{ role: "admin" }]);
    } finally {
      ok(await w.admin.from("memberships").update({ role: "analyst" }).eq("id", membership.id), "restore");
    }
  });
});

describe("Analysts and Viewers without 2FA", () => {
  it("are unaffected by the 2FA rule (aal1 sessions keep their access)", async () => {
    expect(await aal(w.users.aAnalyst1.client)).toBe("aal1");
    expect(await count(w.users.aAnalyst1.client, "sites", "org_id", w.orgA)).toBe(2);
    expect(await aal(w.users.aViewer.client)).toBe("aal1");
    expect(await count(w.users.aViewer.client, "sites", "org_id", w.orgA)).toBe(1);
  });

  it("see only their own organisation's membership list", async () => {
    expect(await count(w.users.aViewer.client, "memberships", "org_id", w.orgA)).toBe(4);
    expect(await count(w.users.aViewer.client, "memberships", "org_id", w.orgB)).toBe(0);
  });
});

describe("an Analyst or Viewer who turned it on", () => {
  const id = crypto.randomUUID();
  const file = () => `${w.orgA}/${w.a.sharedSite}/${id}.pdf`;

  beforeAll(async () => {
    must(await w.admin.storage.from("site-documents").upload(file(), new Blob(["%PDF-1.4"], { type: "application/pdf" })), "file");
    must(await w.admin.from("site_documents").insert({ id, org_id: w.orgA, site_id: w.a.sharedSite, kind: "certificate", storage_path: file(), mime_type: "application/pdf", size_bytes: 8, status: "stored", uploaded_by: w.users.aAnalyst1.id }).select("id"), "row");
  });

  it.each(["aAnalyst1", "aViewer"] as const)("%s: a password alone reads and writes nothing, files included; the code gives everything back", async (name) => {
    const u = w.users[name];
    const secret = await enrollAndVerifyTotp(await signInFresh(u), `${name}-on`);
    const c = await signInFresh(u);
    expect(await aal(c)).toBe("aal1");
    for (const t of ["sites", "scenarios", "reports", "site_shares", "precedents"]) expect(await count(c, t, "org_id", w.orgA), t).toBe(0);
    expect(await count(c, "organisations", "id", w.orgA)).toBe(0);
    expect(must(await c.from("memberships").select("user_id").eq("org_id", w.orgA), "own row")).toEqual([{ user_id: u.id }]);
    expect((await c.from("sites").insert({ org_id: w.orgA, name: "no code" }).select()).error?.code).toBe("42501");
    expect((await c.from("sites").update({ name: "no code" }).eq("id", w.a.sharedSite).select("id")).data ?? []).toHaveLength(0);
    expect((await c.rpc("log_event", { p_org_id: w.orgA, p_action: "share", p_entity: "memberships" })).error).not.toBeNull();
    expect((await c.storage.from("site-documents").download(file())).error).not.toBeNull();

    const factor = must(await c.auth.mfa.listFactors(), "factors").totp[0];
    await verifyTotp(c, factor.id, secret, name);
    expect(await count(c, "sites", "org_id", w.orgA)).toBe(name === "aViewer" ? 1 : 2);
    if (name === "aAnalyst1") expect((await c.storage.from("site-documents").download(file())).error).toBeNull();
  });
});

describe("losing the authenticator, and signing someone out", () => {
  it("an Admin whose authenticator is removed loses data at once, in a session that used a code", async () => {
    const u = w.users.bAdmin;
    expect(await count(u.client, "sites", "org_id", w.orgB)).toBe(1);
    const factor = must(await u.client.auth.mfa.listFactors(), "factors").totp[0];
    must(await w.admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId: u.id }), "remove");
    expect(await aal(u.client)).toBe("aal2");
    expect(await count(u.client, "sites", "org_id", w.orgB)).toBe(0);
  });

  it("only the secret key can call end_sessions, and it ends that person's alone", async () => {
    const target = await signInFresh(w.users.bAnalyst);
    for (const c of [anonClient(), w.users.aAnalyst2.client, w.users.aAdmin.client, target]) expect((await c.rpc("end_sessions", { p_user: w.users.bAnalyst.id })).error?.code).toBe("42501");
    expect((await target.auth.getUser()).error).toBeNull();
    expect(must(await w.admin.rpc("end_sessions", { p_user: w.users.bAnalyst.id }), "end")).toBeGreaterThanOrEqual(1);
    expect((await target.auth.getUser()).error?.name).toBe("AuthSessionMissingError");
    expect((await target.auth.refreshSession()).error).not.toBeNull();
    expect((await w.users.aAnalyst2.client.auth.getUser()).error).toBeNull();
  });
});
