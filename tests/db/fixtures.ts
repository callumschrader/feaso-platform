/**
 * Throwaway organisations, users and rows for the RLS tests.
 * STAGING ONLY: every entry point re-checks the production guard.
 *
 * Users sign in with the publishable key, exactly like the browser, so the
 * tests exercise the real Data API + RLS path. Seeding and teardown use the
 * secret key.
 */
import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assertNotProduction } from "@/lib/supabase/project-ref";
import { totp } from "./totp";

function env() {
  const e = process.env;
  assertNotProduction({
    testUrl: e.NEXT_PUBLIC_SUPABASE_URL,
    declaredStagingRef: e.SUPABASE_STAGING_PROJECT_REF,
    productionRefs: [e.SUPABASE_PRODUCTION_PROJECT_REF_FROM_ENV_LOCAL, e.SUPABASE_PRODUCTION_PROJECT_REF],
  });
  const url = e.NEXT_PUBLIC_SUPABASE_URL!;
  const publishableKey = e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = e.SUPABASE_SECRET_KEY;
  if (!publishableKey || !secretKey) {
    throw new Error("Fill in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.test.local.");
  }
  return { url, publishableKey, secretKey };
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function adminClient(): SupabaseClient {
  const { url, secretKey } = env();
  return createClient(url, secretKey, noSession);
}

export function anonClient(): SupabaseClient {
  const { url, publishableKey } = env();
  return createClient(url, publishableKey, noSession);
}

/** Throws with the Supabase error message when a setup call fails. */
export function must<R extends { data: unknown; error: { message: string } | null }>(
  res: R,
  what: string,
): NonNullable<R["data"]> {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  if (res.data == null) throw new Error(`${what}: no data returned`);
  return res.data as NonNullable<R["data"]>;
}

/** Throws on error; for writes that return no rows. */
export function ok(res: { error: { message: string } | null }, what: string): void {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
}

export type Role = "admin" | "analyst" | "viewer";
export type TestUser = {
  id: string;
  email: string;
  password: string;
  /** Base32 TOTP secret (Admins only). */
  totpSecret?: string;
  client: SupabaseClient;
};

/** Enrols a TOTP factor for the signed-in client and verifies it (session → aal2). */
export async function enrollAndVerifyTotp(client: SupabaseClient, label: string): Promise<string> {
  const enrolled = must(
    await client.auth.mfa.enroll({ factorType: "totp", friendlyName: `test-${label}` }),
    `enrol TOTP ${label}`,
  );
  const secret = enrolled.totp.secret;
  await verifyTotp(client, enrolled.id, secret, label);
  return secret;
}

/** Challenges an existing verified TOTP factor (session → aal2). */
export async function verifyTotp(client: SupabaseClient, factorId: string, secret: string, label: string) {
  must(await client.auth.mfa.challengeAndVerify({ factorId, code: totp(secret) }), `verify TOTP ${label}`);
}

/** A fresh password-only session (aal1) for an existing test user. */
export async function signInFresh(user: TestUser): Promise<SupabaseClient> {
  const { url, publishableKey } = env();
  const client = createClient(url, publishableKey, noSession);
  must(await client.auth.signInWithPassword({ email: user.email, password: user.password }), "fresh sign in");
  return client;
}

const ACTORS = {
  aAdmin: { org: "A", role: "admin" },
  aAnalyst1: { org: "A", role: "analyst" },
  aAnalyst2: { org: "A", role: "analyst" },
  aViewer: { org: "A", role: "viewer" },
  bAdmin: { org: "B", role: "admin" },
  bAnalyst: { org: "B", role: "analyst" },
} as const satisfies Record<string, { org: "A" | "B"; role: Role }>;

type ActorName = keyof typeof ACTORS;

export type World = {
  runId: string;
  admin: SupabaseClient;
  orgA: string;
  orgB: string;
  users: Record<ActorName, TestUser>;
  /** Org A rows, all owned by aAnalyst1 unless noted. */
  a: {
    privateSite: string;
    sharedSite: string;
    adminPrivateSite: string; // owned by aAdmin
    scenarioShared: string;
    scenarioPrivate: string;
    researchShared: string;
    salesUnlicensed: string;
    salesLicensed: string;
    reportPublished: string;
    reportDraft: string;
    lenderOrgWide: string;
    lenderSite: string;
  };
  b: { site: string; scenario: string };
};

const RUN_PREFIX = /^rls-\d+-[0-9a-f]{6}/;

/** Deletes every uploaded file of these test organisations (deleting rows doesn't delete files). */
export async function removeOrgFiles(admin: SupabaseClient, orgIds: string[]) {
  for (const name of ["site-documents", "site-reports", "council-documents"]) {
    const bucket = admin.storage.from(name);
    for (const org of orgIds) {
      const sites = (await bucket.list(org, { limit: 1000 })).data ?? [];
      for (const s of sites) {
        const files = (await bucket.list(`${org}/${s.name}`, { limit: 1000 })).data ?? [];
        if (files.length) await bucket.remove(files.map((x) => `${org}/${s.name}/${x.name}`));
      }
    }
  }
  // Screenshots sit straight in the organisation's folder.
  const shots = admin.storage.from("feedback-screenshots");
  for (const org of orgIds) {
    const files = (await shots.list(org, { limit: 1000 })).data ?? [];
    if (files.length) await shots.remove(files.map((x) => `${org}/${x.name}`));
  }
}

/** Removes leftovers from earlier runs that crashed before teardown (staging only). */
export async function sweepStale() {
  const admin = adminClient();
  const old = await admin.from("organisations").select("id").like("name", "rls-%");
  await removeOrgFiles(admin, (old.data ?? []).map((o) => o.id as string));
  await admin.from("organisations").delete().like("name", "rls-%");
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data.users.length) break;
    for (const u of data.users) {
      if (u.email && RUN_PREFIX.test(u.email)) await admin.auth.admin.deleteUser(u.id);
    }
    if (data.users.length < 200) break;
  }
}

export async function createWorld(): Promise<World> {
  await sweepStale();
  const admin = adminClient();
  const runId = `rls-${Date.now()}-${randomBytes(3).toString("hex")}`;

  const orgs = must(
    await admin
      .from("organisations")
      // No practical limit per Analyst: only feedback.test.ts and limits.test.ts are about it.
      .insert([{ name: `${runId} org A`, analyst_monthly_limit_aud: 1000 }, { name: `${runId} org B`, analyst_monthly_limit_aud: 1000 }])
      .select("id, name"),
    "create orgs",
  );
  const orgA = orgs.find((o) => o.name.endsWith("org A"))!.id as string;
  const orgB = orgs.find((o) => o.name.endsWith("org B"))!.id as string;

  const { url, publishableKey } = env();
  const users = {} as Record<ActorName, TestUser>;

  for (const [name, spec] of Object.entries(ACTORS) as [ActorName, (typeof ACTORS)[ActorName]][]) {
    const email = `${runId}-${name.toLowerCase()}@example.com`;
    const password = randomBytes(18).toString("base64url");
    const created = must(
      await admin.auth.admin.createUser({ email, password, email_confirm: true }),
      `create user ${name}`,
    );
    const id = created.user!.id;

    ok(
      await admin.from("memberships").insert({
        org_id: spec.org === "A" ? orgA : orgB,
        user_id: id,
        role: spec.role,
        display_name: name,
      }),
      `membership ${name}`,
    );

    const client = createClient(url, publishableKey, noSession);
    must(await client.auth.signInWithPassword({ email, password }), `sign in ${name}`);
    // Admins have no database access until their session passes 2FA.
    const totpSecret = spec.role === "admin" ? await enrollAndVerifyTotp(client, name) : undefined;
    users[name] = { id, email, password, totpSecret, client };
  }

  // --- Org A content (inserted with the secret key, created_by set explicitly)
  const site = async (org: string, owner: string, name: string) =>
    must(
      await admin
        .from("sites")
        .insert({ org_id: org, created_by: owner, name, address: `${name} St` })
        .select("id")
        .single(),
      `site ${name}`,
    ).id as string;

  const privateSite = await site(orgA, users.aAnalyst1.id, "A private");
  const sharedSite = await site(orgA, users.aAnalyst1.id, "A shared");
  const adminPrivateSite = await site(orgA, users.aAdmin.id, "A admin private");
  const bSite = await site(orgB, users.bAnalyst.id, "B site");

  // "Shared" means with everyone in the organisation, to view.
  ok(
    await admin.from("site_shares").insert([
      { org_id: orgA, site_id: sharedSite, user_id: users.aAnalyst2.id, access: "view" },
      { org_id: orgA, site_id: sharedSite, user_id: users.aViewer.id, access: "view" },
    ]),
    "shares",
  );

  const scenario = async (org: string, siteId: string) =>
    must(
      await admin
        .from("scenarios")
        .insert({ org_id: org, site_id: siteId, name: "Duplex – sell both", dev_type: "duplex" })
        .select("id")
        .single(),
      "scenario",
    ).id as string;

  const scenarioShared = await scenario(orgA, sharedSite);
  const scenarioPrivate = await scenario(orgA, privateSite);
  const bScenario = await scenario(orgB, bSite);

  const researchShared = must(
    await admin
      .from("research_runs")
      .insert({ org_id: orgA, site_id: sharedSite, run_by: users.aAnalyst1.id, status: "ok", cost_aud: 1.5 })
      .select("id")
      .single(),
    "research run",
  ).id as string;

  const sales = must(
    await admin
      .from("sales_evidence")
      .insert([
        { org_id: orgA, site_id: sharedSite, address: "1 Open St", sold_date: "2026-06-01", price: 1_500_000, licensed: false, source: "manual" },
        { org_id: orgA, site_id: sharedSite, address: "2 Licensed St", sold_date: "2026-06-02", price: 1_600_000, licensed: true, source: "domain" },
      ])
      .select("id, licensed"),
    "sales evidence",
  );

  const reports = must(
    await admin
      .from("reports")
      .insert([
        { org_id: orgA, site_id: sharedSite, scenario_id: scenarioShared, version: 1, published: true },
        { org_id: orgA, site_id: sharedSite, scenario_id: scenarioShared, version: 2, published: false },
      ])
      .select("id, published"),
    "reports",
  );

  const lender = must(
    await admin
      .from("lender_terms")
      .insert([
        { org_id: orgA, site_id: null, lender: "Org-wide Bank" },
        { org_id: orgA, site_id: sharedSite, lender: "Site Bank" },
      ])
      .select("id, site_id"),
    "lender terms",
  );

  return {
    runId,
    admin,
    orgA,
    orgB,
    users,
    a: {
      privateSite,
      sharedSite,
      adminPrivateSite,
      scenarioShared,
      scenarioPrivate,
      researchShared,
      salesUnlicensed: sales.find((s) => !s.licensed)!.id,
      salesLicensed: sales.find((s) => s.licensed)!.id,
      reportPublished: reports.find((r) => r.published)!.id,
      reportDraft: reports.find((r) => !r.published)!.id,
      lenderOrgWide: lender.find((l) => l.site_id === null)!.id,
      lenderSite: lender.find((l) => l.site_id !== null)!.id,
    },
    b: { site: bSite, scenario: bScenario },
  };
}

/** Deletes the test orgs (cascades to all their rows) and the test users. */
export async function destroyWorld(world: World | undefined) {
  if (!world) return;
  const { admin, orgA, orgB, users } = world;
  await removeOrgFiles(admin, [orgA, orgB]);
  await admin.from("organisations").delete().in("id", [orgA, orgB]);
  for (const u of Object.values(users)) await admin.auth.admin.deleteUser(u.id);
}
