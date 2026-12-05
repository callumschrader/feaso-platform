/**
 * Page-level access checks against a RUNNING app that uses STAGING:
 *   node scripts/dev-staging.mts build && node scripts/dev-staging.mts start --port 3100
 *   E2E_BASE_URL=http://localhost:3100 npm run test:db
 * Skipped when E2E_BASE_URL is not set.
 *
 * Sessions are real @supabase/ssr cookies for throwaway users. Pages stream
 * behind Suspense, so a redirect inside a page arrives in the body (status 200)
 * rather than as a 307; the checks look at what the page does or doesn't show.
 */
import { createServerClient } from "@supabase/ssr";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { totp } from "./totp";

const BASE = process.env.E2E_BASE_URL;
let w: World;

async function cookieFor(user: TestUser, opts: { mfa?: boolean } = {}) {
  const jar = new Map<string, string>();
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  must(await client.auth.signInWithPassword({ email: user.email, password: user.password }), "sign in");
  if (opts.mfa) {
    const factors = must(await client.auth.mfa.listFactors(), "factors");
    const factor = factors.totp.find((f) => f.status === "verified")!;
    must(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(user.totpSecret!) }), "verify");
  }
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

async function get(path: string, cookie?: string) {
  const res = await fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), body: await res.text() };
}

describe.skipIf(!BASE)("pages as each kind of user", () => {
  beforeAll(async () => {
    w = await createWorld();
  });

  afterAll(async () => {
    await destroyWorld(w);
  });

  it("Analyst: sees the app, not the Admin page or Admin link", async () => {
    const cookie = await cookieFor(w.users.aAnalyst1);
    const home = await get("/", cookie);
    expect(home.status).toBe(200);
    expect(home.body).toContain("Sites, most recently updated first");
    expect(home.body).not.toContain('href="/admin/users"');

    const admin = await get("/admin/users", cookie);
    expect(admin.body).not.toContain("Invite someone");
    expect(admin.body).not.toContain(w.users.aAnalyst2.email);
  });

  it("Viewer: cannot reach the Admin page", async () => {
    const admin = await get("/admin/users", await cookieFor(w.users.aViewer));
    expect(admin.body).not.toContain("Invite someone");
    expect(admin.body).not.toContain(w.users.aAnalyst1.email);
  });

  it("Admin without 2FA: sent to /auth/mfa and asked for a code", async () => {
    const cookie = await cookieFor(w.users.aAdmin);
    const home = await get("/", cookie);
    expect(home.body).toContain("/auth/mfa");
    expect(home.body).not.toContain("Sites, most recently updated first");

    const admin = await get("/admin/users", cookie);
    expect(admin.body).not.toContain("Invite someone");
    expect(admin.body).not.toContain(w.users.aAnalyst1.email);

    const mfa = await get("/auth/mfa", cookie);
    expect(mfa.body).toContain("Enter the current code");
  });

  it("Admin with 2FA: sees own org's members only, with emails and status", async () => {
    const cookie = await cookieFor(w.users.aAdmin, { mfa: true });
    const admin = await get("/admin/users", cookie);
    expect(admin.body).toContain("Invite someone");
    for (const u of [w.users.aAnalyst1, w.users.aAnalyst2, w.users.aViewer]) expect(admin.body).toContain(u.email);
    expect(admin.body).toContain("2FA on");
    expect(admin.body).not.toContain(w.users.bAnalyst.email);
    expect(admin.body).not.toContain(w.users.bAdmin.email);
    expect(admin.body).toContain('href="/admin/users"'); // Admin link in header
  });

  it("removed user (no membership): sent to /no-access", async () => {
    const membership = must(
      await w.admin.from("memberships").select("id").eq("user_id", w.users.aAnalyst2.id).single(),
      "membership",
    );
    const cookie = await cookieFor(w.users.aAnalyst2);
    ok(await w.admin.from("memberships").delete().eq("id", membership.id), "remove");
    const home = await get("/", cookie);
    expect(home.body).toContain("/no-access");
    expect(home.body).not.toContain("Sites, most recently updated first");
    const page = await get("/no-access", cookie);
    expect(page.body).toContain("isn&#x27;t part of an");
  });

  describe("Sites list", () => {
    const shows = (body: string, name: string) => body.includes(`>${name}<`);

    it("Analyst: own sites and shared sites in their org only", async () => {
      const home = await get("/", await cookieFor(w.users.aAnalyst1));
      expect(shows(home.body, "A private")).toBe(true);
      expect(shows(home.body, "A shared")).toBe(true);
      expect(shows(home.body, "A admin private")).toBe(false);
      expect(shows(home.body, "B site")).toBe(false);
      expect(home.body).toContain("Not calculated");
    });

    it("Viewer: shared sites only", async () => {
      const home = await get("/", await cookieFor(w.users.aViewer));
      expect(shows(home.body, "A shared")).toBe(true);
      expect(shows(home.body, "A private")).toBe(false);
      expect(shows(home.body, "A admin private")).toBe(false);
      expect(shows(home.body, "B site")).toBe(false);
    });

    it("Admin with 2FA: every site in their org, none from another org", async () => {
      const home = await get("/", await cookieFor(w.users.aAdmin, { mfa: true }));
      for (const name of ["A private", "A shared", "A admin private"]) expect(shows(home.body, name)).toBe(true);
      expect(shows(home.body, "B site")).toBe(false);
    });
  });

  it("signed-in user visiting /login is sent home", async () => {
    const res = await get("/login", await cookieFor(w.users.aViewer));
    expect(res.status).toBe(307);
    expect(new URL(res.location!, BASE).pathname).toBe("/");
  });
});
