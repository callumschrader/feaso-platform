/**
 * Page-level access checks against a RUNNING app that uses STAGING.
 * Run them with `npm run test:e2e` (builds, starts on :3100, runs, stops).
 * Under `npm run test:db` alone they're skipped, unless E2E_REQUIRED is set,
 * in which case a missing E2E_BASE_URL is a failure, not a skip.
 *
 * Sessions are real @supabase/ssr cookies for throwaway users. Pages stream
 * behind Suspense, so a redirect inside a page arrives in the body (status 200)
 * rather than as a 307; the checks look at what the page does or doesn't show.
 */
import { createServerClient } from "@supabase/ssr";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorld, destroyWorld, enrollAndVerifyTotp, must, ok, signInFresh, type TestUser, type World } from "./fixtures";
import type { Membership } from "@/lib/auth/member-run";
import { PATH_HEADER } from "@/lib/auth/paths";
import { PROMPT_FLAG } from "@/lib/auth/two-factor";
import { clearReset, resetTwoFactor } from "@/lib/auth/two-factor-run";
import { addNearMissSale, adoptPathway, moveStage, saveEdit, storeResults } from "@/lib/sites/save";
import { versionToken } from "@/lib/sites/edit";
import { saveApproval } from "@/lib/sites/approvals-run";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { replayFetch } from "@/lib/planning/test-fetch";
import { replayClaude } from "@/lib/research/test-claude";
import { executeResearch, startResearch } from "@/lib/sites/research-run";
import { releaseSpend, reserveSpend, settleSpend } from "@/lib/spend/ledger";
import { CSV_HEADER, fyLabel, fyOf, REPORT_LABEL, reportFilename } from "@/lib/spend/report";
import { FINDINGS, seedFeasoSites } from "./feaso-fixtures";
import { SEWER_BYDA } from "@/lib/documents/test-documents";
import { createDraft, executeCouncilRead, finishCouncilUpload, startCouncilRead, startCouncilUpload } from "@/lib/councils/draft-run";
import { LEP_ANSWER, rule } from "@/lib/councils/test-answers";
import { LEP_DOCUMENT, textPdf } from "@/lib/councils/test-documents";
import { count, replay, seedReadDocument } from "./document-fixtures";
import { applyQuote } from "@/lib/sites/money-run";
import { QUOTE_ANSWER } from "@/lib/documents/test-documents";
import { totp } from "./totp";
import { createShared } from "./share-fixtures";

const BASE = process.env.E2E_BASE_URL;
if (process.env.E2E_REQUIRED && !BASE) {
  throw new Error("E2E_REQUIRED is set but E2E_BASE_URL isn't: the page tests must run. Use `npm run test:e2e`.");
}
let w: World;

/** Site pages: the overview, the quick screen, the full feasibility steps (A2) and Research. */
const quick = (id: string) => `/sites/${id}/quick`;
const full = (id: string, tab = "site") => `/sites/${id}/full/${tab}`;

/**
 * One sign-in per user (and 2FA state) per run: Supabase Auth rate-limits
 * sign-ins per IP, and the sessions last an hour.
 */
const cookieCache = new Map<string, Promise<string>>();
async function cookieFor(user: TestUser, opts: { mfa?: boolean } = {}): Promise<string> {
  // Giving a code ends the person's sessions that haven't, so theirs comes after it.
  if (user.totpSecret && !opts.mfa) await cookieFor(user, { mfa: true });
  const key = `${user.email}|${opts.mfa ? "aal2" : "aal1"}`;
  if (!cookieCache.has(key)) cookieCache.set(key, signInCookie(user, opts));
  return cookieCache.get(key)!;
}

async function signInCookie(user: TestUser, opts: { mfa?: boolean }) {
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

async function get(path: string, cookie?: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, { headers: { ...headers, ...(cookie && { cookie }) }, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), cleared: res.headers.getSetCookie(), refresh: res.headers.get("refresh"), body: await res.text() };
}

describe.skipIf(!BASE)("pages as each kind of user", () => {
  beforeAll(async () => {
    w = await createWorld();
    await seedFeasoSites(w);
  });

  afterAll(async () => {
    await destroyWorld(w);
  });

  it("Analyst: sees the app, not the Admin page or Admin link", async () => {
    const cookie = await cookieFor(w.users.aAnalyst1);
    const home = await get("/", cookie);
    expect(home.status).toBe(200);
    expect(home.body).toContain("Sites by stage. Choose a column heading to sort.");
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
    expect(home.body).not.toContain("Sites by stage. Choose a column heading to sort.");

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
    try {
      const home = await get("/", cookie);
      expect(home.body).toContain("/no-access");
      expect(home.body).not.toContain("Sites by stage. Choose a column heading to sort.");
      const page = await get("/no-access", cookie);
      expect(page.body).toContain("isn&#x27;t part of an");
    } finally {
      // Put them back: later tests use aAnalyst2 as "another Analyst in the org".
      ok(
        await w.admin.from("memberships").insert({ org_id: w.orgA, user_id: w.users.aAnalyst2.id, role: "analyst", display_name: "aAnalyst2" }),
        "restore membership",
      );
      // Removing someone takes their shares with them.
      ok(await w.admin.from("site_shares").insert({ org_id: w.orgA, site_id: w.a.sharedSite, user_id: w.users.aAnalyst2.id, access: "view" }), "share again");
    }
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

  describe("Site page", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    // Match the rendered HTML attribute: the words alone could come from an RSC payload.
    const NOT_FOUND = 'data-testid="site-not-found"';

    it("Sites list links each site and shows its saved verdict, margin and To resolve count", async () => {
      const home = await get("/", await cookieFor(w.users.aAnalyst1));
      // Each opens on its overview, whatever its stage.
      for (const id of [w.a.sharedSite, w.a.privateSite]) {
        expect(home.body).toContain(`href="/sites/${id}"`);
        expect(home.body).not.toContain(`href="/sites/${id}/`);
      }
      expect(home.body).toContain(">Marginal<"); // shared: saved, minFront unconfirmed
      expect(home.body).toContain("26.4%");
      expect(home.body).toMatch(/data-to-resolve="\d+"/);
      expect(home.body).toContain("Not calculated"); // private: nothing saved yet
      // The Viewer sees the figures but not the count.
      const viewer = await get("/", await cookieFor(w.users.aViewer));
      expect(viewer.body).toContain("26.4%");
      expect(viewer.body).not.toContain("data-to-resolve");
    });

    it("Not proceeding: gone from the default list, in its own filter with its reason; the site offers Restore to editors only", async () => {
      const id = w.a.sharedSite;
      const was = must(await w.admin.from("sites").select("status").eq("id", id).single(), "stage").status as string;
      const not_proceeding = { reason: "Vendor sold it", from: "full", by: w.users.aAnalyst1.id, at: "2026-12-20T00:00:00Z" };
      ok(await w.admin.from("sites").update({ status: "not_proceeding", not_proceeding }).eq("id", id), "archive");
      try {
        const cookie = await cookieFor(w.users.aAnalyst1);
        const home = await get("/", cookie);
        expect(home.body).toContain(">A private<");
        expect(home.body).not.toContain(">A shared<");
        expect(home.body).toContain("Not proceeding · 1");
        const closed = await get("/?stage=not_proceeding", cookie);
        expect(closed.body).toContain(">A shared<");
        expect(closed.body).not.toContain(">A private<");
        expect(closed.body).toContain("Vendor sold it");
        const page = await get(`/sites/${id}`, cookie);
        expect(page.body).toContain("Restore to Full feasibility");
        expect(page.body).toContain("Vendor sold it");
        const viewer = await get(`/sites/${id}`, await cookieFor(w.users.aViewer));
        expect(viewer.body).toContain("Vendor sold it");
        expect(viewer.body).not.toContain('data-testid="restore"');
      } finally {
        ok(await w.admin.from("sites").update({ status: was, not_proceeding: null }).eq("id", id), "put back");
      }
    });

    it("the list sorts by a column from its address", async () => {
      const body = (await get("/?sort=site&dir=desc", await cookieFor(w.users.aAnalyst1))).body;
      expect(body).toContain('aria-sort="descending"');
      expect(body.indexOf(">A shared<")).toBeLessThan(body.indexOf(">A private<"));
    });

    it("Analyst (owner), full view: steps and saved results; research on its own page", async () => {
      const page = await get(full(w.a.sharedSite, "finance"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-view="full"');
      expect(page.body).not.toContain('data-view="quick"');
      expect(page.body).toContain("Full feasibility steps");
      expect((await get(site(w.a.sharedSite, "research"), await cookieFor(w.users.aAnalyst1))).body).toContain(FINDINGS);
      expect(page.body).toContain("Saved results, calculated");
      expect(page.body).toContain("Sensitivity: margin on cost");
      expect(page.body).toContain('data-verdict="marginal"');
      expect(page.body).toContain("Unconfirmed: Frontage ≥ min");
    });

    it("Site & planning tab flags the unconfirmed control and lists the standards", async () => {
      const page = await get(site(w.a.sharedSite, "site"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain("Standards test");
      expect(page.body).toContain(">Unconfirmed<");
      expect(page.body).toContain("Outside the flood map");
      expect(page.body).toContain("Proposed height");
      // One row per value (A2b): each value is a row with its own status word, and "Go to it" anchors stay on the rows.
      expect(page.body).toContain("data-own-status");
      expect(page.body).toMatch(/<details[^>]*id="field-minFront"/);
      expect(page.body).toContain(`id="standards"`);
    });

    it("checklist allowances: the choice on the checklist, and lines on Costs and Finance for editors and Viewers", async () => {
      const row = must(await w.admin.from("sites").select("checks").eq("id", w.a.sharedSite).single(), "checks");
      const checks = { ...(row.checks as object), "Acid sulfate soils": { s: "Issue", n: "Management plan", sev: "allow", cost: 41234, months: 2, phase: "construction" }, "Flood planning area": { s: "Issue", n: "Floodway", sev: "stop" } };
      must(await w.admin.from("sites").update({ checks }).eq("id", w.a.sharedSite).select("id"), "allowance");
      try {
        const analyst = await cookieFor(w.users.aAnalyst1);
        const viewer = await cookieFor(w.users.aViewer);
        const form = await get(site(w.a.sharedSite, "site"), analyst);
        expect(form.body.match(/data-testid="issue-fields"/g)).toHaveLength(2);
        expect(form.body).toContain("Floodway or high hazard → choose deal-breaker.");
        for (const cookie of [analyst, viewer]) {
          const checklist = await get(site(w.a.sharedSite, "site"), cookie);
          expect(checklist.body).toContain("Issue – allow for it");
          expect(checklist.body).toContain("Issue – deal-breaker");
          const costs = await get(site(w.a.sharedSite, "costs"), cookie);
          expect(costs.body).toContain('data-testid="risk-allowances-cost"');
          expect(costs.body).toContain("$41,234");
          expect(costs.body).toContain("#field-check-acid-sulfate-soils");
          expect((await get(site(w.a.sharedSite, "finance"), cookie)).body).toContain('data-testid="risk-allowances-months"');
        }
        expect((await get(site(w.a.sharedSite, "site"), viewer)).body).not.toContain('data-testid="issue-fields"');
      } finally {
        must(await w.admin.from("sites").update({ checks: row.checks }).eq("id", w.a.sharedSite).select("id"), "put back");
      }
      expect((await get(site(w.a.sharedSite, "costs"), await cookieFor(w.users.aViewer))).body).not.toContain("risk-allowances");
    });

    it("Sales tab: the Analyst sees licensed sales, the Viewer doesn't", async () => {
      const analyst = await get(site(w.a.sharedSite, "sales"), await cookieFor(w.users.aAnalyst1));
      expect(analyst.body).toContain("1 Open St");
      expect(analyst.body).toContain("2 Licensed St");
      const viewer = await get(site(w.a.sharedSite, "sales"), await cookieFor(w.users.aViewer));
      expect(viewer.body).toContain("1 Open St");
      expect(viewer.body).not.toContain("2 Licensed St");
      expect(viewer.body).toContain("Licensed sales data isn");
    });

    it("Viewer: saved results, but no research", async () => {
      const cookie = await cookieFor(w.users.aViewer);
      const page = await get(full(w.a.sharedSite, "finance"), cookie);
      expect(page.body).toContain("Saved results, calculated");
      expect(page.body).toContain("$1,151,913");
      expect(page.body).not.toContain(FINDINGS);
      const research = await get(site(w.a.sharedSite, "research"), cookie);
      expect(research.body).toContain("Research is visible to Analysts and Admins.");
      expect(research.body).not.toContain(FINDINGS);
    });

    it("quick view: only the quick screen, calculated live when nothing is saved", async () => {
      const page = await get(quick(w.a.privateSite), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-view="quick"');
      expect(page.body).not.toContain('data-view="full"');
      expect(page.body).not.toContain("Full feasibility steps");
      expect(page.body).toContain("Calculated just now");
      expect(page.body).toContain("Most you can pay for the site");
    });

    it("no access: another Analyst's private site, another org's site, a bad id", async () => {
      const analyst2 = await cookieFor(w.users.aAnalyst2);
      const priv = await get(site(w.a.privateSite), analyst2);
      expect(priv.body).toContain(NOT_FOUND);
      expect(priv.body).not.toContain("A private");
      const shared = await get(site(w.a.sharedSite), analyst2);
      expect(shared.body).not.toContain(NOT_FOUND);
      expect(shared.body).toContain('data-testid="site-overview"');

      const other = await get(site(w.a.sharedSite), await cookieFor(w.users.bAnalyst));
      expect(other.body).toContain(NOT_FOUND);
      expect(other.body).not.toContain("$1,151,913");

      const viewerPrivate = await get(site(w.a.privateSite), await cookieFor(w.users.aViewer));
      expect(viewerPrivate.body).toContain(NOT_FOUND);

      expect((await get("/sites/not-a-uuid", analyst2)).body).toContain(NOT_FOUND);
    });

    it("Admin with 2FA: sees a private site; without 2FA is sent to /auth/mfa", async () => {
      const page = await get(quick(w.a.privateSite), await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(page.body).toContain('data-view="quick"');
      const pending = await get(quick(w.a.privateSite), await cookieFor(w.users.aAdmin));
      expect(pending.body).toContain("/auth/mfa");
      expect(pending.body).not.toContain('data-view="quick"');
    });

    it("signed out: sent to sign in", async () => {
      const res = await get(site(w.a.sharedSite));
      expect(res.status).toBe(307);
      expect(new URL(res.location!, BASE).pathname).toBe("/login");
    });

    it("overview (A1): summary card, pathway, risks, actions, collapsed sections and To resolve", async () => {
      const page = await get(site(w.a.sharedSite), await cookieFor(w.users.aAnalyst1));
      for (const id of ["site-overview", "summary-card", "pathway", "top-risks", "next-actions", "detail-sections", "to-resolve"]) {
        expect(page.body, id).toContain(`data-testid="${id}"`);
      }
      expect(page.body).toContain('data-verdict="marginal"');
      expect(page.body).toContain("Held at Marginal by 1 unconfirmed value");
      expect(page.body).toContain("$1,151,913");
      expect(page.body).toContain("Max offer at 20%");
      expect(page.body).toContain("Dual occupancy");
      // Nothing to adopt without a lookup (P4).
      expect(page.body).not.toContain('data-testid="pathway-adopt"');
      expect(page.body).not.toContain(">Duplex<");
      // The unconfirmed minimum frontage is in To resolve, linking to its field.
      const box = page.body.slice(page.body.indexOf('data-testid="to-resolve"'));
      expect(box).toContain('data-group="unconfirmed"');
      expect(box).toContain(`href="/sites/${w.a.sharedSite}/full/site#field-minFront"`);
      for (const title of ["Planning and controls", "Product", "Sales", "Costs", "Finance and programme", "Research"]) expect(page.body).toContain(`>${title}<`);
      expect(page.body).toMatch(/<details[^>]*data-section="planning"/);
      expect(page.body).not.toMatch(/<details[^>]*open/);
      // Site menu: Research for Analysts.
      expect(page.body).toContain(`href="/sites/${w.a.sharedSite}/research"`);
    });

    it("overview (A1): the Viewer gets the overview without research items, links or the Research menu", async () => {
      const page = await get(site(w.a.sharedSite), await cookieFor(w.users.aViewer));
      expect(page.body).toContain('data-testid="site-overview"');
      expect(page.body).not.toContain('data-group="differences"');
      expect(page.body).not.toContain(`href="/sites/${w.a.sharedSite}/research"`);
      expect(page.body).toContain("Research details are available to Analysts and Admins.");
      expect(page.body).not.toContain("2 Licensed St");
    });

    it("old ?tab= links (before A1) go to their new page", async () => {
      const cookie = await cookieFor(w.users.aAnalyst1);
      const sales = await get(`/sites/${w.a.sharedSite}?tab=sales`, cookie);
      expect(sales.body).toContain(`/sites/${w.a.sharedSite}/full/sales`);
      const research = await get(`/sites/${w.a.sharedSite}?tab=research`, cookie);
      expect(research.body).toContain(`/sites/${w.a.sharedSite}/research`);
    });

    it("Research page (A1): Analysts get the lookup and research panels; a bad id is not found", async () => {
      const cookie = await cookieFor(w.users.aAnalyst1);
      const page = await get(site(w.a.sharedSite, "research"), cookie);
      expect(page.body).toContain('data-testid="research-page"');
      expect(page.body).toContain('data-testid="planning-panel"');
      expect(page.body).toContain('data-testid="research-panel"');
      expect((await get("/sites/not-a-uuid/research", cookie)).body).toContain(NOT_FOUND);
      expect((await get(`/sites/${w.a.privateSite}/research`, await cookieFor(w.users.aAnalyst2))).body).toContain(NOT_FOUND);
    });
  });

  describe("App shell (A1)", () => {
    it("JACulator header with Sites and Precedents; Admin only for Admins; a phone Account menu", async () => {
      const analyst = await get("/", await cookieFor(w.users.aAnalyst1));
      expect(analyst.body).toContain(">JACulator<");
      expect(analyst.body).toContain(">JAC Projects<");
      expect(analyst.body).toContain('href="/precedents"');
      expect(analyst.body).not.toContain('href="/admin/users"');
      expect(analyst.body).toContain(">Account<");
      expect((await get("/", await cookieFor(w.users.aAdmin, { mfa: true }))).body).toContain('href="/admin/users"');
    });

    it("Precedents: the log for signed-in members (Viewers read, can't add); signed out goes to sign in", async () => {
      const page = await get("/precedents", await cookieFor(w.users.aViewer));
      expect(page.body).toContain('data-testid="precedents"');
      expect(page.body).not.toContain("Add a precedent");
      expect((await get("/precedents", await cookieFor(w.users.aAnalyst1))).body).toContain("Add a precedent");
      const out = await get("/precedents");
      expect(out.status).toBe(307);
      expect(new URL(out.location!, BASE).pathname).toBe("/login");
    });
  });

  describe("Admin → Sites (A1)", () => {
    it("Admin with 2FA: every org site with what it holds, and a Delete button", async () => {
      const page = await get("/admin/sites", await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(page.body).toContain('data-testid="admin-sites"');
      for (const name of ["A private", "A shared", "A admin private"]) expect(page.body).toContain(`>${name}<`);
      expect(page.body).not.toContain(">B site<");
      expect(page.body).toContain('data-testid="delete-site"');
      expect(page.body).toContain("Holds ");
      expect(page.body).toContain('href="/admin/sites"');
      // The dialog names the site, lists what goes with counts, says it can't be undone; no typed name.
      expect(page.body).toContain('data-testid="delete-dialog"');
      expect(page.body).toContain('data-testid="delete-list"');
      expect(page.body).toMatch(/Delete (<!-- -->)?A shared(<!-- -->)?\?/);
      expect(page.body).toContain("Research runs");
      expect(page.body).toContain("can&#x27;t be undone");
      expect(page.body).toContain("Delete permanently");
      expect(page.body).toContain(">Cancel<");
      expect(page.body).not.toContain("delete-confirm-name");
    });

    it("Analysts, Viewers and an Admin without 2FA don't get it", async () => {
      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer)]) {
        const page = await get("/admin/sites", cookie);
        expect(page.body).not.toContain('data-testid="admin-sites"');
        expect(page.body).not.toContain('data-testid="delete-site"');
      }
      const pending = await get("/admin/sites", await cookieFor(w.users.aAdmin));
      expect(pending.body).toContain("/auth/mfa");
      expect(pending.body).not.toContain('data-testid="admin-sites"');
    });
  });

  describe("Editing (4b-2)", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    const EDITOR = 'data-testid="save-bar"';
    const STAGE_MOVES = 'data-testid="gate-count"';

    it("the owner Analyst and an Admin get the editor; a Viewer and another Analyst don't", async () => {
      const owner = await get(site(w.a.sharedSite, "costs"), await cookieFor(w.users.aAnalyst1));
      expect(owner.body).toContain(EDITOR);
      expect(owner.body).toContain(STAGE_MOVES);
      expect(owner.body).toContain("Change stage");
      expect(owner.body).toMatch(/<input[^>]*\bid="cost-purchase"/);

      const admin = await get(site(w.a.sharedSite, "costs"), await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(admin.body).toContain(EDITOR);

      for (const u of [w.users.aViewer, w.users.aAnalyst2]) {
        const page = await get(site(w.a.sharedSite, "costs"), await cookieFor(u));
        expect(page.body).toContain('data-view="full"');
        expect(page.body).not.toContain(EDITOR);
        expect(page.body).toContain('data-testid="stage-tracker"');
        expect(page.body).not.toContain(STAGE_MOVES);
        expect(page.body).not.toContain("Change stage");
        // The read-only row keeps the anchor (so "Go to it" lands), but there's no input.
        expect(page.body).toContain('id="cost-purchase"');
        expect(page.body).not.toMatch(/<input[^>]*\bid="cost-purchase"/);
      }
    });

    it("quick screen editor offers the move to Full feasibility, through the gate", async () => {
      ok(await w.admin.from("sites").update({ status: "screening" }).eq("id", w.a.privateSite), "screening");
      const page = await get(quick(w.a.privateSite), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-view="quick"');
      expect(page.body).toContain("Move to Full feasibility…");
      expect(page.body).toMatch(/\d+ to unlock Full feasibility/);
      for (const id of ["q-address", "q-zone", "q-purchase", "planning"]) expect(page.body).toContain(`id="${id}"`);
    });

    it("New site: Analysts get the form and the button; Viewers don't", async () => {
      const analyst = await cookieFor(w.users.aAnalyst1);
      expect((await get("/sites/new", analyst)).body).toContain('name="siteArea"');
      expect((await get("/sites/new", analyst)).body).toContain("until you share it");
      expect((await get("/", analyst)).body).toContain('href="/sites/new"');

      const viewer = await cookieFor(w.users.aViewer);
      const v = await get("/sites/new", viewer);
      expect(v.body).toContain("Only Analysts and Admins can add sites.");
      expect(v.body).not.toContain('name="siteArea"');
      expect((await get("/", viewer)).body).not.toContain('href="/sites/new"');

      const out = await get("/sites/new");
      expect(out.status).toBe(307);
    });

    it("a variation sought shows with its note, to the Viewer too", async () => {
      ok(
        await w.admin
          .from("sites")
          .update({
            frontage_m: 10,
            variations: { frontage: { clause: "cl 4.6", note: "Neighbouring lots share the frontage", setBy: w.users.aAnalyst1.id, setAt: "2026-12-06T00:00:00Z" } },
          })
          .eq("id", w.a.sharedSite),
        "variation",
      );
      expect(await storeResults(w.admin, w.a.sharedSite)).toBe(true);
      for (const u of [w.users.aViewer, w.users.aAnalyst1]) {
        const page = await get(site(w.a.sharedSite, "site"), await cookieFor(u));
        expect(page.body).toContain("Fails: variation sought");
        expect(page.body).toContain("Neighbouring lots share the frontage");
      }
      const owner = await get(site(w.a.sharedSite, "site"), await cookieFor(w.users.aAnalyst1));
      expect(owner.body).toContain("Clear variation");
    });

    it("Results out of date: shown to the Viewer on the page and the list; licensed sales stay hidden", async () => {
      const viewer = await cookieFor(w.users.aViewer);
      const OUT = 'data-testid="results-out-of-date"';
      expect((await get(full(w.a.sharedSite, "finance"), viewer)).body).not.toContain(OUT);

      const inputs = must(await w.admin.from("scenarios").select("inputs").eq("id", w.a.scenarioShared).single(), "inputs").inputs as Record<string, unknown>;
      ok(await w.admin.from("scenarios").update({ inputs: { ...inputs, demo: 61000 } }).eq("id", w.a.scenarioShared), "change inputs");

      const page = await get(site(w.a.sharedSite, "finance"), viewer);
      expect(page.body).toContain(OUT);
      expect(page.body).toContain("Saved results, calculated");
      expect(page.body).not.toContain("2 Licensed St");
      expect((await get("/", viewer)).body).toContain(OUT);

      // The owner sees a fresh calculation, also marked.
      const owner = await get(full(w.a.sharedSite, "finance"), await cookieFor(w.users.aAnalyst1));
      expect(owner.body).toContain(OUT);
      expect(owner.body).toContain('data-results-source="live"');
    });
  });

  describe("Stages and steps (A2)", () => {
    const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

    it("six steps with a rail, Back and Next; the old ?tab= links and the bare /full go to a step", async () => {
      const cookie = await cookieFor(w.users.aAnalyst1);
      const page = await get(full(w.a.sharedSite, "sales"), cookie);
      expect(page.body).toContain('data-testid="step-rail"');
      expect(page.body).toContain('data-testid="summary-bar"');
      expect(text(page.body)).toContain("Step 4 of 6");
      for (const s of ["pathway", "site", "product", "sales", "costs", "finance"]) expect(page.body).toContain(`data-step="${s}"`);
      expect(page.body).toContain(`href="/sites/${w.a.sharedSite}/full/product"`);
      expect(text(page.body)).toContain("Next: Costs");
      expect(text(page.body)).toContain("Sites›A shared›Full feasibility›Sales");
      expect((await get(`/sites/${w.a.sharedSite}/full?tab=costs`, cookie)).body).toContain(`/sites/${w.a.sharedSite}/full/costs`);
      expect((await get(`/sites/${w.a.sharedSite}/full`, cookie)).body).toContain(`/sites/${w.a.sharedSite}/full/site`);
      const last = await get(full(w.a.sharedSite, "finance"), cookie);
      expect(text(last.body)).toContain("Review the gate");
      const bad = await get(`/sites/${w.a.sharedSite}/full/research`, cookie);
      expect(bad.body).not.toContain('data-testid="step-rail"');
    });

    it("near misses: on the Sales step with Add as sale… and on the Research page; once added, both pages say so; context sales on file and wrong links never show", async () => {
      const run = must(
        await w.admin
          .from("research_runs")
          .insert({
            org_id: w.orgA,
            site_id: w.a.sharedSite,
            kind: "research",
            status: "ok",
            started_at: new Date().toISOString(),
            step_claude: { output: { nearMisses: [{ address: "37B Pagetest Ave, Testville", reason: "price not published", note: "Price withheld", soldDate: "2026-09-25", url: "https://www.example.com/sold/37b-pagetest-ave" }], context: [
              { address: "37B Pagetest Ave, Testville", soldDate: "2026-09-25", precision: "day", price: 2582500, why: "ctx-on-file", url: "https://www.example.com/sold/37b-pagetest-ave" },
              { address: "44 Pagetest Ave, Testville", soldDate: "2025-03-27", precision: "day", price: 2975000, why: "ctx-wrong-link", url: "https://www.domain.com.au/sold-listings/testville-nsw-2206/duplex/" },
            ] } },
          })
          .select("id")
          .single(),
        "run",
      ) as { id: string };
      try {
        const cookie = await cookieFor(w.users.aAnalyst1);
        const sales = await get(full(w.a.sharedSite, "sales"), cookie);
        expect(sales.body).toContain('data-testid="near-misses"');
        expect(text(sales.body)).toContain("37B Pagetest Ave, Testville");
        expect(text(sales.body)).toContain("Price not published");
        expect(text(sales.body)).toContain("Add as sale…");
        expect(sales.body).toContain('data-testid="near-miss-ignore"');
        const research = await get(`/sites/${w.a.sharedSite}/research`, cookie);
        expect(research.body).toContain('data-testid="research-near-misses"');
        expect(research.body).toContain(`/sites/${w.a.sharedSite}/full/sales#near-misses`);
        const viewer = await get(full(w.a.sharedSite, "sales"), await cookieFor(w.users.aViewer));
        expect(viewer.body).not.toContain("37B Pagetest Ave");
        // The wrong link is dropped and says so; the sale itself stays.
        expect(text(research.body)).toContain("44 Pagetest Ave, Testville");
        expect(text(research.body)).toContain("no link: link didn");
        expect(research.body).not.toContain("sold-listings/testville");
        expect(text(research.body)).toContain("ctx-on-file");
        expect(text(research.body)).not.toContain("Added as sale");

        const db = w.users.aAnalyst1.client;
        const bundle = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
        const noMatch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ features: [] }) });
        expect(await addNearMissSale(db, { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" }, w.a.sharedSite, versionToken(bundle), { runId: run.id, index: 0, address: "37B Pagetest Ave, Testville", price: 2582500, soldDate: "2026-09-25" }, noMatch)).toEqual({ ok: true });
        const added = must(await w.admin.from("sales_evidence").select("id").eq("site_id", w.a.sharedSite).eq("address", "37B Pagetest Ave, Testville").single(), "added") as { id: string };
        const sales2 = await get(full(w.a.sharedSite, "sales"), cookie);
        expect(sales2.body).not.toContain('data-testid="near-misses"');
        expect(sales2.body).toContain(`id="sale-${added.id}"`);
        const research2 = await get(`/sites/${w.a.sharedSite}/research`, cookie);
        expect(research2.body).toContain(`href="/sites/${w.a.sharedSite}/full/sales#sale-${added.id}"`);
        expect(text(research2.body)).toContain("Added as sale");
        expect(text(research2.body)).not.toContain("Add one as a sale on the Sales step");
        expect(text(research2.body)).not.toContain("ctx-on-file");
      } finally {
        await w.admin.from("sales_evidence").delete().eq("site_id", w.a.sharedSite).eq("address", "37B Pagetest Ave, Testville");
        await w.admin.from("research_runs").delete().eq("id", run.id);
      }
    });

    it("the rail counts To resolve items per step: Site and planning has the unconfirmed frontage control", async () => {
      const page = await get(full(w.a.sharedSite, "pathway"), await cookieFor(w.users.aAnalyst1));
      const link = page.body.slice(page.body.indexOf('data-step="site"')).split("</a>")[0];
      expect(link).toMatch(/data-open="[1-9]/);
    });

    it("each step opens with a 'To close out' list: the rail's count, one plain line per item, each with Go to it", async () => {
      const cookie = await cookieFor(w.users.aAnalyst1);
      const page = await get(full(w.a.sharedSite, "site"), cookie);
      const railCount = Number(/data-step="site"[^>]*data-open="(\d+)"|data-open="(\d+)"[^>]*data-step="site"/.exec(page.body)!.slice(1).find(Boolean));
      expect(railCount).toBeGreaterThan(0);
      const list = page.body.slice(page.body.indexOf('data-testid="close-out"'));
      expect(list).toMatch(new RegExp(`^data-testid="close-out" data-count="${railCount}"`));
      expect(text(list)).toContain(`To close out (${railCount})`);
      expect(text(list)).toContain("— unconfirmed");
      expect(list).toContain(`href="/sites/${w.a.sharedSite}/full/site#field-`);
      expect(text(list)).toContain("Go to it");
      // A step with nothing open says so.
      const product = await get(full(w.a.sharedSite, "product"), cookie);
      expect(text(product.body)).toContain("Nothing to close out on this step.");
    });

    it("the Viewer's read-only steps show the same list, to read", async () => {
      const viewer = await get(full(w.a.sharedSite, "site"), await cookieFor(w.users.aViewer));
      expect(viewer.body).toContain('data-testid="step-rail"');
      expect(viewer.body).toContain('data-testid="close-out"');
    });

    it("the Viewer gets the steps read-only, with the stage line but no moves or gate", async () => {
      const page = await get(full(w.a.sharedSite, "costs"), await cookieFor(w.users.aViewer));
      expect(page.body).toContain('data-testid="step-rail"');
      expect(page.body).toContain('data-testid="stage-tracker"');
      expect(page.body).not.toContain('data-testid="gate-count"');
      expect(page.body).not.toContain('data-testid="save-bar"');
      expect(text(page.body)).toContain("Next: Finance and review");
    });

    it("the overview says what's needed to unlock the next stage (editors only)", async () => {
      ok(await w.admin.from("sites").update({ status: "full" }).eq("id", w.a.sharedSite), "full");
      const owner = await get(`/sites/${w.a.sharedSite}`, await cookieFor(w.users.aAnalyst1));
      expect(text(owner.body)).toMatch(/To unlock Prior to offer: \d+ items?|Ready for Prior to offer/);
      expect(owner.body).toContain('data-stage="full"');
      expect(owner.body).toContain("to unlock Prior to offer");
      const viewer = await get(`/sites/${w.a.sharedSite}`, await cookieFor(w.users.aViewer));
      expect(viewer.body).not.toContain('data-testid="unlock-line"');
    });

    it("one navigation: the header has Overview and Research links and the stage tracker; no menu row", async () => {
      const id = w.a.sharedSite;
      const owner = await get(full(id, "costs"), await cookieFor(w.users.aAnalyst1));
      const links = owner.body.slice(owner.body.indexOf('data-testid="site-links"')).split("</nav>")[0];
      expect(links).toContain(`href="/sites/${id}"`);
      expect(links).toContain(`href="/sites/${id}/research"`);
      expect(links).not.toContain("/quick");
      expect(links).not.toContain("/full");
      expect(owner.body).not.toContain('aria-label="Site"');
      expect(owner.body).not.toContain("Full analysis");
      // The tracker opens the stages reached: here Quick screen and Full feasibility (you're on it).
      const tracker = owner.body.slice(owner.body.indexOf('data-testid="stage-tracker"')).split('data-testid="gate-count"')[0];
      expect(tracker).toContain(`href="/sites/${id}/quick"`);
      const fullLink = tracker.match(new RegExp(`<a[^>]*href="/sites/${id}/full/site"[^>]*>`))![0];
      expect(fullLink).toContain('aria-current="page"');
      // A Viewer gets Overview only (no Research), and the stage links but no moves.
      const viewer = await get(`/sites/${id}`, await cookieFor(w.users.aViewer));
      const vlinks = viewer.body.slice(viewer.body.indexOf('data-testid="site-links"')).split("</nav>")[0];
      expect(vlinks).not.toContain("/research");
      expect(viewer.body).not.toContain('data-testid="move-forward"');
    });

    it("after a stage move every page shows the new stage straight away, and a later save doesn't change it", async () => {
      const id = w.a.privateSite;
      const me = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const db = w.users.aAnalyst1.client;
      const tok = async () => versionToken((await loadSiteBundle(db, id, { includeResearch: false }))!);
      ok(await w.admin.from("sites").update({ status: "screening", gate_waivers: { "quick.lookup": { reason: "Lookup down", by: me.userId, at: "2026-12-15T00:00:00Z" } } }).eq("id", id), "ready");
      const cookie = await cookieFor(w.users.aAnalyst1);
      expect((await get(quick(id), cookie)).body).toContain('data-stage="screening"');
      expect(await moveStage(db, me, id, await tok(), "full")).toEqual({ ok: true });
      for (const path of [`/sites/${id}`, quick(id), full(id, "costs"), `/sites/${id}/prior`]) {
        expect((await get(path, cookie)).body, path).toContain('data-stage="full"');
      }
      expect(await saveEdit(db, me, id, await tok(), "costs", { inputs: { demo: 42000 } })).toEqual({ ok: true });
      expect((await get(full(id, "costs"), cookie)).body).toContain('data-stage="full"');
      expect((await get("/", cookie)).body).toContain("Full feasibility");
      ok(await w.admin.from("sites").update({ status: "screening", gate_waivers: {} }).eq("id", id), "reset");
      ok(await w.admin.from("scenarios").update({ mode: "quick" }).eq("site_id", id), "reset mode");
    });

    it("Documents (C1): the owner and Admins get the files, an Analyst on a shared site the findings, a Viewer neither", async () => {
      const me = w.users.aAnalyst1;
      const made = await createShared(me.client, { userId: me.id, orgId: w.orgA, role: "analyst" }, { name: "A documents", address: "43 Prince Edward Avenue, Earlwood" });
      if (!made.ok) throw new Error(made.error);
      const id = made.siteId;
      const runId = await seedReadDocument(w, id);
      const prior = `/sites/${id}/prior`;
      const review = `${prior}/${runId}`;
      const owner = await cookieFor(me);
      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      const reader = await cookieFor(w.users.aAnalyst2);
      const viewer = await cookieFor(w.users.aViewer);

      for (const cookie of [owner, admin]) {
        const page = (await get(prior, cookie)).body;
        expect(page).toContain('data-document-status="8 to review"');
        expect(page).toContain('type="file"');
        expect(text(page)).toContain("Delete file, keep findings");
        expect(page).toContain(`href="${review}"`);
        const r = (await get(review, cookie)).body;
        expect(r).toContain('data-testid="apply-review"');
        expect(text(r)).toContain("The land is subject to flood related development controls");
      }
      const shared = (await get(prior, reader)).body;
      expect(shared).toContain('data-document-status="8 to review"');
      expect(shared).not.toContain('type="file"');
      expect(text(shared)).not.toContain("Get file link");
      const findings = (await get(review, reader)).body;
      expect(findings).toContain('data-review="value:lep"');
      expect(findings).not.toContain('data-testid="apply-review"');

      expect((await get(prior, viewer)).body).not.toContain('data-testid="documents-certificate"');
      const none = (await get(review, viewer)).body;
      expect(text(none)).toContain("There are no findings here.");
      expect(text(none)).not.toContain("flood related development controls");

      // To resolve on the overview links to the review.
      expect((await get(`/sites/${id}`, owner)).body).toContain(review);
      // Admin → Sites: the usage line, for this project only.
      const sites = await get("/admin/sites", admin);
      expect(sites.body).toContain('data-testid="storage-used"');
      expect(text(sites.body)).toContain("shared by every project in the same Supabase organisation");
    });

    it("An old count: — on the Sites list; a prefetch leaves it, opening the site refreshes it", async () => {
      const id = w.a.sharedSite;
      const cookie = await cookieFor(w.users.aAnalyst1);
      const saved = async () => must(await w.admin.from("scenarios").select("id, results").eq("site_id", id).single(), "scenario") as { id: string; results: { list?: { version: number } } };
      await get(`/sites/${id}`, cookie);
      const was = await saved();
      ok(await w.admin.from("scenarios").update({ results: { ...was.results, list: { ...was.results.list, version: 1 } } }).eq("id", was.id), "age");
      expect((await get("/", cookie)).body).toContain('data-testid="count-out-of-date"');
      // What the browser sends for a link on screen (it follows the redirect that adds _rsc).
      const pre = await fetch(`${BASE}/sites/${id}`, { headers: { cookie, rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" } });
      await pre.text();
      expect(pre.status).toBe(200);
      expect((await saved()).results.list!.version).toBe(1);
      await get(`/sites/${id}`, cookie);
      expect((await saved()).results.list!.version).toBeGreaterThan(1);
    });

    it("Money (C2a): contributions for everyone, editable by the owner; quotes and terms for authors; a quote reading has its form", async () => {
      const me = w.users.aAnalyst1;
      const made = await createShared(me.client, { userId: me.id, orgId: w.orgA, role: "analyst" }, { name: "A money", address: "43 Prince Edward Avenue, Earlwood" });
      if (!made.ok) throw new Error(made.error);
      const id = made.siteId;
      const prior = `/sites/${id}/prior`;
      const owner = (await get(prior, await cookieFor(me))).body;
      expect(owner).toContain('id="contributions"');
      expect(owner).toContain('data-testid="save-contributions"');
      expect(owner).toContain('id="quotes"');
      expect(owner).toContain('id="lender-terms"');
      for (const s of ["build", "demolition", "allowance"]) {
        expect(owner).toContain(`data-testid="quote-section-${s}"`);
        expect(owner).toContain(`data-testid="enter-${s}"`);
        expect(owner).toContain(`id="upload-${s}"`);
      }
      expect(owner).toContain('data-testid="enter-terms"');
      expect(owner).toContain('id="upload-terms"');
      expect(text(owner)).toContain("None yet");
      // The Documents section keeps only the certificate and the contract.
      expect(owner).not.toContain('data-testid="documents-quotes"');
      expect(owner).toContain('data-contribution="hpc"');
      const reader = (await get(prior, await cookieFor(w.users.aAnalyst2))).body;
      expect(reader).toContain('id="quotes"');
      expect(reader).not.toContain('data-testid="save-contributions"');
      expect(reader).not.toContain('data-testid="enter-build"');
      expect(reader).not.toContain('id="upload-build"');
      const viewer = (await get(prior, await cookieFor(w.users.aViewer))).body;
      expect(viewer).toContain('id="contributions"');
      expect(viewer).not.toContain('id="quotes"');
      expect(viewer).not.toContain('id="lender-terms"');

      const runId = await seedReadDocument(w, id, QUOTE_ANSWER, "quote");
      const page = (await get(prior, await cookieFor(me))).body;
      expect(text(page)).toContain("Read: review it, then apply it or set it aside");
      const review = (await get(`${prior}/${runId}`, await cookieFor(me))).body;
      expect(review).toContain('data-testid="money-review"');
      expect(review).toContain('data-testid="quote-form"');
      expect(text(review)).toContain("Demolition and removal $30,000");
      expect(text(review)).not.toMatch(/Testperson|0400 111 222|12 345 678 901/);
      expect(text(review)).toContain("From: Made-Up Demolitions Pty Ltd");
      const viewerReview = (await get(`${prior}/${runId}`, await cookieFor(w.users.aViewer))).body;
      expect(viewerReview).not.toContain('data-testid="money-review"');

      // An applied quote: Amend, Undo and its history for the owner; history only for another Analyst.
      const tok = versionToken((await loadSiteBundle(me.client, id, { includeResearch: true }))!);
      const demo = { scope: "demolition", amount: 22000, gst: "ex", floorArea: null, issued: null, expires: null, includes: [], hazmat: { mode: "allowance", cost: 15000 }, allowance: null };
      const applied = await applyQuote(me.client, { userId: me.id, orgId: w.orgA, role: "analyst" }, id, tok, { draft: demo });
      expect(applied).toEqual({ ok: true });
      const withQuote = (await get(prior, await cookieFor(me))).body;
      expect(withQuote).toContain('data-testid="amend-quote-');
      expect(withQuote).toContain('data-testid="quote-history-');
      expect(withQuote).toContain('data-testid="undo-quote"');
      // The asbestos allowance it made shows under it, with the sum, Amend, the checklist link and Firm up.
      expect(text(withQuote)).toContain("Demolition $22,000 + $15,000 asbestos allowance = $37,000 ex GST");
      expect(text(withQuote)).toContain("Asbestos / hazmat: $15,000 allowance · Construction · Not yet firmed up");
      expect(text(withQuote)).toContain("Asbestos / hazmat: $15,000 allowance · Construction");
      for (const t of ["amend-allowance-", "checklist-link", "firm-up-"]) expect(withQuote).toContain(`data-testid="${t}`);
      const readerQuote = (await get(prior, await cookieFor(w.users.aAnalyst2))).body;
      expect(readerQuote).toContain('data-testid="quote-history-');
      expect(readerQuote).not.toContain('data-testid="amend-quote-');
      expect(readerQuote).toContain('data-testid="linked-allowance"');
      expect(readerQuote).not.toContain('data-testid="amend-allowance-');
      expect(readerQuote).not.toContain('data-testid="firm-up-');
    });

    it("Prior to offer: the offer pack (C3) for the owner to edit, Analysts to read, and never in a Viewer's page", async () => {
      const at = `/sites/${w.a.sharedSite}/prior`;
      const owner = (await get(at, await cookieFor(w.users.aAnalyst1))).body;
      for (const id of ['id="offer-pack"', 'data-testid="offer-conditions"', 'data-testid="offer-risks"', 'data-testid="save-offer"', 'id="offer-target"']) expect(owner).toContain(id);
      const reader = (await get(at, await cookieFor(w.users.aAnalyst2))).body;
      expect(reader).toContain('id="offer-pack"');
      for (const id of ['data-testid="save-offer"', 'id="offer-target"', 'data-testid="check-pack"']) expect(reader).not.toContain(id);
      const viewer = (await get(at, await cookieFor(w.users.aViewer))).body;
      expect(viewer).not.toContain('id="offer-pack"');
      // Nothing of it in the page's data either.
      expect(viewer).not.toMatch(/walk-away|Walk-away|offer\.verdict/);
    });

    it("Services and easements (D4): the owner uploads several files, a reader sees findings, a Viewer only the item", async () => {
      const me = w.users.aAnalyst1;
      const made = await createShared(me.client, { userId: me.id, orgId: w.orgA, role: "analyst" }, { name: "A services", address: "43 Prince Edward Avenue, Earlwood" });
      if (!made.ok) throw new Error(made.error);
      const runId = await seedReadDocument(w, made.siteId, SEWER_BYDA, "byda");
      const prior = `/sites/${made.siteId}/prior`;
      const [owner, reader, viewer] = await Promise.all([me, w.users.aAnalyst2, w.users.aViewer].map(async (u) => (await get(prior, await cookieFor(u))).body));
      for (const page of [owner, reader, viewer]) expect(page).toContain('data-testid="services-item"');
      expect(owner).toMatch(/href="https:\/\/www\.byda\.com\.au\/?" target="_blank"/);
      expect(owner).toMatch(/<input[^>]*id="upload-byda"[^>]*multiple/);
      for (const page of [owner, reader]) expect(text(page)).toContain("Sydney Water: Sewer (225 VC) in the site (rear)");
      expect(reader).not.toContain('id="upload-byda"');
      expect(viewer).not.toContain('data-testid="service-rows"');
      expect(viewer).not.toMatch(/225 VC|BYDA response: /);
      const review = (await get(`${prior}/${runId}`, await cookieFor(me))).body;
      expect(review).toContain('data-review="check:Easements / Sydney Water sewer or stormwater assets"');
      expect(review).not.toMatch(/Testperson|123456789/);
    });

    it("Prior to offer: site evidence (C2b) and the checklist, for every role", async () => {
      for (const u of [w.users.aAnalyst1, w.users.aViewer]) {
        const page = await get(`/sites/${w.a.sharedSite}/prior`, await cookieFor(u));
        for (const id of ['id="precedents"', 'id="street-lots"', 'id="proposed-lots"', 'id="flood"', 'data-testid="flood-lines"']) expect(page.body).toContain(id);
        expect(page.body).toContain('data-testid="prior-items"');
        expect(text(page.body)).toContain("Sites›A shared›Prior to offer");
      }
    });
  });

  describe("Settings, flags and phone layout (4b-3)", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    const FORM = 'id="target-margin"';

    it("Councils (D5c): only an Admin with 2FA sees the drafts, and a draft with one open can't be published; and each council's rules have a page (D5d)", async () => {
      const me = w.users.aAdmin;
      const actor = { userId: me.id, orgId: w.orgA, role: "admin" as const };
      const made = await createDraft(me.client, actor, { council: "Madeup", areaMethod: "none" });
      if (!made.ok) throw new Error(made.error);
      const bytes = await textPdf(LEP_DOCUMENT);
      const up = await startCouncilUpload(me.client, actor, made.id, { type: "lep", title: "Madeup LEP 2020", mime: "application/pdf", size: bytes.length });
      if (!up.ok) throw new Error(up.error);
      await fetch(up.url, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Uint8Array(bytes) });
      expect(await finishCouncilUpload(me.client, actor, made.id, up.documentId)).toMatchObject({ ok: true });
      const read = await startCouncilRead(me.client, w.admin, count, actor, made.id, up.documentId, "7, 9", 99);
      if (!read.ok) throw new Error(read.error);
      const answer = { ...LEP_ANSWER, rules: [...LEP_ANSWER.rules, rule({ slot: "height", value: { type: "number", value: 9 }, quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }] })] };
      expect(await executeCouncilRead(me.client, w.admin, replay(answer), actor, made.id, read.id, read.usageId)).toBe("ok");
      const update = await createDraft(me.client, actor, { packId: "IW" });
      if (!update.ok) throw new Error(update.error);

      const paths = ["/admin/councils", `/admin/councils/${made.id}`];
      const admin = await cookieFor(me, { mfa: true });
      const [list, page, updating] = await Promise.all([...paths, `/admin/councils/${update.id}`].map((p) => get(p, admin)));
      for (const t of ['data-testid="council-drafts"', `data-draft="${made.id}"`, 'data-testid="new-council"', 'data-testid="update-council"', 'aria-current="page"']) expect(list.body, t).toContain(t);
      for (const t of ['id="setup"', 'id="find"', "Find documents for", 'data-testid="council-documents"', 'data-testid="council-upload"', 'data-testid="read-all"', 'data-testid="decided-pages"', 'data-area-answer="rules"', 'data-area-answer="contributions"', 'data-fold="open"', 'data-exceptions="tested"', 'data-testid="auto"', 'data-testid="ready"', 'data-ready="false"']) expect(page.body, t).toContain(t);
      expect(page.body.match(/data-exception="r:/g)).toHaveLength(1);
      expect(page.body).not.toMatch(/data-testid="publish-panel"/);
      // Every council's rules, with their versions and the check for updates (D5d).
      for (const t of ['data-testid="council-packs"', 'data-pack="IW"', 'data-pack="RANDWICK"', 'data-testid="state-packs"']) expect(list.body, t).toContain(t);
      const pack = await get("/admin/councils/pack/RANDWICK", admin);
      for (const t of ['data-testid="versions"', 'data-version="built-in"', "In use", 'data-testid="recheck"', 'data-due="false"', "Check for updates", 'data-testid="mark-checked"']) expect(pack.body, t).toContain(t);
      expect(pack.body).not.toContain('data-testid="withdraw"');
      const file = await get("/admin/councils/pack/RANDWICK/export?version=1", admin);
      expect(JSON.parse(file.body)).toMatchObject({ id: "RANDWICK", version: 1 });
      expect((await get("/admin/councils/pack/RANDWICK/export?version=99", admin)).status).toBe(404);
      // A version waiting for its day: shown, and can be cancelled. Far enough off to touch no other test.
      ok(await me.client.from("rule_pack_versions").insert({ org_id: w.orgA, pack_id: "RANDWICK", version: 2, starts_on: "2028-03-01", pack: { ...JSON.parse(file.body), version: 2 } }), "schedule");
      const waiting = await get("/admin/councils/pack/RANDWICK", admin);
      for (const t of ['data-version="2"', "Starts on 1 Mar 2028", 'data-testid="cancel-scheduled"', "Version 1 in use, built into the app"]) expect(waiting.body.replaceAll("<!-- -->", ""), t).toContain(t);
      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer), await cookieFor(w.users.aAdmin)]) {
        expect((await get("/admin/councils/pack/RANDWICK", cookie)).body).not.toContain('data-testid="versions"');
        expect((await get("/admin/councils/pack/RANDWICK/export?version=1", cookie)).body).not.toContain('"rules"');
      }
      // Finding documents is only for a new council; the comparison only once something has been read.
      expect(updating.body).toContain('id="documents"');
      expect(updating.body).not.toContain('id="find"');

      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer), await cookieFor(w.users.aAdmin), await cookieFor(w.users.bAdmin, { mfa: true })]) expect((await get(paths[1], cookie)).body).not.toContain('data-testid="council-documents"');
      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer), await cookieFor(w.users.aAdmin)]) expect((await get(paths[0], cookie)).body).not.toContain('data-testid="new-council"');
      expect((await get(paths[1])).status).toBe(307);
    });

    it("Settings: only an Admin with 2FA gets the form; Analysts, Viewers and an Admin without 2FA don't", async () => {
      const admin = await get("/admin/settings", await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(admin.body).toContain(FORM);
      expect(admin.body).toContain("Save and recalculate");
      expect(admin.body).toContain('data-testid="default-allowances"');
      expect(admin.body).toContain('href="/admin/settings"');
      expect((await get("/admin/users", await cookieFor(w.users.aAdmin, { mfa: true }))).body).toContain('href="/admin/settings"');

      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer)]) {
        const page = await get("/admin/settings", cookie);
        expect(page.body).not.toContain(FORM);
      }
      const noMfa = await get("/admin/settings", await cookieFor(w.users.aAdmin));
      expect(noMfa.body).not.toContain(FORM);
      expect(noMfa.body).toContain("/auth/mfa");

      expect((await get("/admin/settings")).status).toBe(307);
    });

    it("an unconfirmed frontage shows its source and the Unconfirmed pill, to the Viewer too; the owner gets an unticked Confirmed box", async () => {
      ok(await w.admin.from("sites").update({ frontage_accepted: false, frontage_source: "Placeholder frontage" }).eq("id", w.a.sharedSite), "unconfirm frontage");
      expect(await storeResults(w.admin, w.a.sharedSite)).toBe(true);

      // One row per value (A2b): the status word in the row's line, the source inside it.
      const rowOf = (html: string) => {
        const at = html.indexOf('data-confirmable="frontage"');
        expect(at).toBeGreaterThan(-1);
        return html.slice(at, html.indexOf("</details>", at));
      };
      const viewer = await get(site(w.a.sharedSite, "site"), await cookieFor(w.users.aViewer));
      const viewerRow = rowOf(viewer.body);
      expect(viewerRow).toContain("Placeholder frontage");
      expect(viewerRow).toContain(">Unconfirmed<");
      expect(viewerRow).not.toContain('type="checkbox"');

      const owner = await get(site(w.a.sharedSite, "site"), await cookieFor(w.users.aAnalyst1));
      const rowHtml = rowOf(owner.body);
      expect(rowHtml).toContain(">Unconfirmed<");
      expect(rowHtml).toContain("Placeholder frontage");
      expect(rowHtml).toContain('type="checkbox"');
      expect(rowHtml).not.toMatch(/type="checkbox"[^>]*checked/);
    });

    it("phone layout: the verdict summary is on the page, and sales come as cards too, without licensed sales for the Viewer", async () => {
      const viewer = await get(site(w.a.sharedSite, "sales"), await cookieFor(w.users.aViewer));
      // Full feasibility steps (A2): the summary bar, linking to the results on Finance and review.
      expect(viewer.body).toContain('data-testid="summary-bar"');
      expect(viewer.body).toContain(`href="/sites/${w.a.sharedSite}/full/finance#results"`);
      const cards = viewer.body.slice(viewer.body.indexOf('data-testid="sales-cards"'));
      expect(viewer.body).toContain('data-testid="sales-cards"');
      expect(cards).toContain("1 Open St");
      expect(viewer.body).not.toContain("2 Licensed St");

      const owner = await get(site(w.a.sharedSite, "sales"), await cookieFor(w.users.aAnalyst1));
      expect(owner.body).toContain('data-testid="summary-bar"');
    });
  });

  describe("Townhouses (4c)", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    let th: string;

    beforeAll(async () => {
      const r = await createShared(
        w.users.aAnalyst1.client,
        { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" },
        { name: `${w.runId} TH page`, address: "9 Terrace St", siteArea: 1000, frontage: 20, devType: "townhouses", dwellings: 5 },
      );
      if (!r.ok) throw new Error(`create townhouse site: ${r.error}`);
      th = r.siteId;
    });

    it("New site offers the development type and the dwelling count", async () => {
      const page = await get("/sites/new", await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-testid="new-site-type"');
      expect(page.body).toContain('value="townhouses"');
      expect(page.body).toContain("Townhouses (3 to 12 dwellings)");
    });

    it("the Sites list shows Townhouses as the pathway", async () => {
      const home = await get("/", await cookieFor(w.users.aViewer));
      const row = home.body.slice(home.body.indexOf(`href="/sites/${th}"`));
      expect(row.slice(0, 2000)).toContain("Townhouses");
    });

    it("Viewer, quick screen: the townhouse wording and dwellings, no editor", async () => {
      const page = await get(quick(th), await cookieFor(w.users.aViewer));
      expect(page.body).toContain('data-view="quick"');
      expect(page.body).toContain('data-testid="site-type"');
      expect(page.body).toContain("Multi dwelling housing permitted in the zone");
      expect(page.body).not.toContain("Dual occupancy permitted");
      expect(page.body).not.toContain('data-testid="save-bar"');
    });

    it("owner Analyst, quick screen editor: dwellings select and the townhouse permissibility question", async () => {
      const page = await get(quick(th), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('id="q-dwellings"');
      expect(page.body).toContain("Multi dwelling housing permitted in the zone");
    });

    it("owner Analyst, full analysis: townhouse product, sales timing, site area per dwelling and the cost notes", async () => {
      ok(await w.admin.from("scenarios").update({ mode: "full" }).eq("site_id", th), "full mode");
      const cookie = await cookieFor(w.users.aAnalyst1);
      const product = await get(site(th, "product"), cookie);
      expect(product.body).toContain('id="product-dwellings"');
      expect(product.body).toContain('id="product-layout"');
      expect(product.body).not.toContain('id="product-pool"');
      const sales = await get(site(th, "sales"), cookie);
      expect(sales.body).toContain('id="exit-timing"');
      expect(sales.body).toContain("Sell all");
      expect(sales.body).not.toContain("Sell both");
      const planning = await get(site(th, "site"), cookie);
      expect(planning.body).toContain("Min site area per dwelling");
      expect(planning.body).toContain("Multi dwelling housing permitted in the zone");
      const costs = await get(site(th, "costs"), cookie);
      expect(costs.body).toContain("company vs trust");
      expect(costs.body).toContain("contributions plan");
    });

    it("Viewer, full analysis panels: townhouse product and sales timing, read-only", async () => {
      const cookie = await cookieFor(w.users.aViewer);
      const product = await get(site(th, "product"), cookie);
      expect(product.body).toContain("Terraces facing street");
      expect(product.body).not.toContain('id="product-dwellings"');
      const sales = await get(site(th, "sales"), cookie);
      expect(sales.body).toContain("At the end (all settle together)");
    });

    it("Settings: an Admin with 2FA gets the townhouse target form too", async () => {
      const admin = await get("/admin/settings", await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(admin.body).toContain('id="target-margin-townhouses"');
      expect(admin.body).toContain("Townhouse target margin on cost (%)");
    });
  });

  describe("Planning lookup (5a)", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    let pl: string;

    beforeAll(async () => {
      const a = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const r = await createShared(w.users.aAnalyst1.client, a, { name: `${w.runId} Planning page`, address: "43 Prince Edward Ave, Earlwood", siteArea: 619 });
      if (!r.ok) throw new Error(`create planning site: ${r.error}`);
      pl = r.siteId;
      // Recorded NSW responses: the page tests never call the real services.
      const run = await runPlanningLookup(w.users.aAnalyst1.client, a, pl, replayFetch(["earlwood"]), { backoffMs: 0, attempts: 1 });
      if (!run.ok) throw new Error(`lookup: ${run.error}`);
    });

    it("New site offers address suggestions and the lookup, ticked", async () => {
      const page = await get("/sites/new", await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('role="combobox"');
      expect(page.body).toContain('data-testid="new-site-lookup"');
      expect(page.body).toMatch(/name="lookup"[^>]*checked/);
    });

    it("owner Analyst, quick screen: the lookup panel with the button, the filled values and the site area difference", async () => {
      const page = await get(quick(pl), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-testid="planning-panel"');
      expect(page.body).toContain("Look up planning again");
      expect(page.body).toContain('data-testid="planning-differences"');
      expect(page.body).toContain("Accept (unconfirmed)");
      expect(page.body).toContain("Canterbury-Bankstown LEP 2023");
      expect(page.body).toContain('data-testid="planning-findings"');
      expect(page.body).toContain("Found on map");
      expect(page.body).toContain("Not affected per map (confirm via s10.7)");
      expect(page.body).toContain("Not on the map — check the LEP/DCP or council");
      // FSR isn't mapped at Earlwood: it must read as "not on the map", not as clear.
      const fsr = page.body.slice(page.body.indexOf('data-finding="maxFSR"'));
      expect(fsr.slice(0, 600)).toContain('data-state="unmapped"');
      expect(page.body).toContain("CC BY 4.0");
    });

    it("Site & planning (P1): Site facts with Confirmed ticks, the LMR answer, and Measured from", async () => {
      const page = await get(site(pl, "site"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain("Site facts");
      expect(page.body).toContain('data-fact="localProvisions"');
      expect(page.body).toContain("Area 2");
      expect(page.body).toContain('data-fact="siteType"');
      expect(page.body).toContain("Mid-block (one street frontage)");
      expect(page.body).toContain('id="fact-siteType-ok"');
      expect(page.body).toContain('data-fact="lmr"');
      expect(page.body).toContain('id="site-siteArea-authority"');
      expect(page.body).toContain("Deposited plan or survey");
      const research = await get(site(pl, "research"), await cookieFor(w.users.aAnalyst1));
      expect(research.body).toContain('data-finding="frontage"');
      expect(research.body).toContain('data-finding="lmr"');
    });

    it("council rules (P2): the pack, its clauses and dates, and Unconfirmed where not checked", async () => {
      const research = await get(site(pl, "research"), await cookieFor(w.users.aAnalyst1));
      expect(research.body).toContain('data-testid="rule-pack"');
      expect(research.body).toContain("Canterbury-Bankstown, Area 2 (former Canterbury)");
      const row = (id: string) => research.body.slice(research.body.indexOf(`data-rule="${id}"`)).split("</li>")[0];
      expect(row("CB-Area2:subdiv_lot_min")).toContain("300 m²");
      expect(row("CB-Area2:subdiv_lot_min")).toContain("cl 4.1A(5)");
      expect(row("CB-Area2:subdiv_lot_min")).not.toContain("Unconfirmed");
      expect(row("CB-Area2:hpc")).toContain("Unconfirmed");
      const planning = await get(site(pl, "site"), await cookieFor(w.users.aAnalyst1));
      expect(planning.body).toContain("From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.1A(5), checked 12 Dec 2026");
    });

    it("59 Neville St (P2): the FSR control says whole site, and Council rules works out the semi-detached FSR per lot", async () => {
      const a = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const r = await createShared(w.users.aAnalyst1.client, a, { name: `${w.runId} Neville page`, address: "59 Neville Street Marrickville", siteArea: 551.3 });
      if (!r.ok) throw new Error(`create Neville site: ${r.error}`);
      ok(await w.admin.from("sites").update({ site_area_accepted: true }).eq("id", r.siteId), "confirm area");
      ok(await w.admin.from("scenarios").update({ mode: "full" }).eq("site_id", r.siteId), "full mode");
      const run = await runPlanningLookup(w.users.aAnalyst1.client, a, r.siteId, replayFetch(["neville"]), { backoffMs: 0, attempts: 1 });
      if (!run.ok) throw new Error(`lookup: ${run.error}`);
      const research = await get(site(r.siteId, "research"), await cookieFor(w.users.aAnalyst1));
      expect(research.body).toContain("This site, per lot (2 equal lots of 275.65 m²): 0.8:1, about 441 m² in total");
      expect(research.body).toContain("This site, whole site (551.3 m²): 0.6:1, about 331 m² in total");
      const planning = await get(site(r.siteId, "site"), await cookieFor(w.users.aAnalyst1));
      expect(planning.body).toContain("Max FSR (dual occupancy, whole site)");
      // Both results sit inside the FSR row itself, with the pathway line (P3) in place of the old higher-yield flag.
      const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
      const row = planning.body.slice(planning.body.indexOf('data-confirmable="maxFSR"')).split('data-confirmable="')[1];
      expect(text(row)).toContain("Dual occupancy (whole site): 0.6:1 · ~331 m² — cl 4.4(2)");
      expect(text(row)).toContain("Semi-detached (Torrens, per lot 2 × 275.65 m²): 0.8:1 · ~441 m² — cl 4.4(2C)");
      expect(text(row)).not.toContain("higher yield");
      // No sale price yet, so nothing is ranked: never decided by the FSR alone.
      expect(text(row)).toContain("Pathway not ranked – ");
      const overview = await get(site(r.siteId), await cookieFor(w.users.aAnalyst1));
      expect(text(overview.body)).toContain("semi-detached (per lot) FSR 0.8:1, ~441 m² · ");
      expect(text(overview.body)).toContain("Pathway not ranked – ");

      // With a price and costs, the tests and the RLV decide.
      const scen = must(await w.admin.from("scenarios").select("id, inputs").eq("site_id", r.siteId).single(), "scenario");
      ok(await w.admin.from("scenarios").update({ inputs: { ...(scen.inputs as object), priceOverride: 2900000, gfaEach: 156, buildRate: 4200 }, sale_price: { choice: "typed", price: 2900000, gfa: 156, reason: "Agent's advice", by: null, at: null } }).eq("id", scen.id), "price");
      // The Lot Size Map sets no minimum and the street isn't surveyed, so nothing is recommended (owner, 2 Jan 2027).
      const before = await get(site(r.siteId, "pathway"), await cookieFor(w.users.aAnalyst1));
      expect(text(before.body)).toContain("No recommendation yet. Semi-detached (DA) is worth the most, but its new lots aren");
      expect(before.body).not.toContain('data-testid="pathway-adopt"');
      expect(before.body).toContain('data-testid="approval-lots"');
      // With evidence for the lots, the tests and the RLV decide.
      const seenAt = versionToken((await loadSiteBundle(w.users.aAnalyst1.client, r.siteId, { includeResearch: true }))!);
      expect(await saveApproval(w.users.aAnalyst1.client, a, r.siteId, seenAt, "lotEvidence", { kind: "comparable", date: "2026-12-01", note: "Two lots this size approved in the same street" })).toEqual({ ok: true });
      const line = "Recommended: Semi-detached (DA), Marginal.";
      for (const page of [site(r.siteId, "site"), site(r.siteId), site(r.siteId, "research")]) expect(text((await get(page, await cookieFor(w.users.aAnalyst1))).body)).toContain(line);
      const tested = await get(site(r.siteId, "research"), await cookieFor(w.users.aAnalyst1));
      expect(tested.body).toContain('data-testid="pathways"');
      const option = (k: string) => tested.body.slice(tested.body.indexOf(`data-option="${k}"`)).split("<summary")[0];
      expect(option("semi_torrens:DA")).toContain('data-rank="1"');
      expect(option("dual_occ_torrens:CDC")).toContain('data-state="no-go"');
      expect(option("dual_occ_torrens:LMR")).toContain('data-state="no');
      // The Pathway step (A2): the switch and the options, best first.
      const step = await get(site(r.siteId, "pathway"), await cookieFor(w.users.aAnalyst1));
      expect(step.body).toContain('data-testid="pathway-step"');
      expect(step.body.match(/data-option="([^"]+)"/)![1]).toBe("semi_torrens:DA");
      expect(step.body).toMatch(/aria-current="step"[^>]*data-step="pathway"/);
      // Prior to offer: the best option here (a DA) leaves no checks of its own, so only the due diligence list shows.
      const prior = await get(`/sites/${r.siteId}/prior`, await cookieFor(w.users.aAnalyst1));
      expect(prior.body).toContain('data-testid="prior-items"');
      expect(prior.body).not.toContain('data-testid="pathway-checks"');
      expect(prior.body).toContain('data-testid="document-checks"');
      // Viewers can't read the lookup, so they get no pathway line.
      const viewer = await get(site(r.siteId), await cookieFor(w.users.aViewer));
      expect(text(viewer.body)).not.toContain("Recommended:");

      // Adopt (P4): for editors, beside the figures at both prices, wherever the recommendation is.
      for (const page of [site(r.siteId, "site"), site(r.siteId, "pathway"), site(r.siteId)]) {
        const owner = await get(page, await cookieFor(w.users.aAnalyst1));
        expect(owner.body, page).toContain('data-testid="pathway-adopt"');
        for (const t of ["Keep my price", "At the assumed price", "Assumed, from $2,900,000 at 156 m²", "$2,900,000"]) expect(text(owner.body).replace(/&#x27;|'/g, "’"), page).toContain(t);
        const other = await get(page, await cookieFor(w.users.aAnalyst2));
        expect(text(other.body), page).toContain(line);
        expect(other.body, page).not.toContain('data-testid="pathway-adopt"');
      }
      const now = versionToken((await loadSiteBundle(w.users.aAnalyst1.client, r.siteId, { includeResearch: true }))!);
      expect(await adoptPathway(w.users.aAnalyst1.client, a, r.siteId, now, "semi_torrens:DA", null)).toEqual({ ok: true });
      const adopted = await get(site(r.siteId), await cookieFor(w.users.aAnalyst1));
      expect(text(adopted.body)).toContain("Adopted: Semi-detached (DA)");
      expect(adopted.body).toContain('data-testid="pathway-undo"');
      expect(adopted.body).not.toContain('data-testid="pathway-adopt"');
      expect(text(adopted.body)).toMatch(/Price for the adopted product \(≈\d+ m²\) needs sales evidence/);
      const planningStep = await get(site(r.siteId, "site"), await cookieFor(w.users.aAnalyst1));
      expect(text(planningStep.body)).toContain("Max FSR (semi-detached, per lot)");
      expect(planningStep.body).toContain('id="site-gfa-ok"');
      // Permissibility from the pack, with its clause.
      expect(text(planningStep.body)).toContain("Semi-detached permitted in the zone");
      expect(planningStep.body).toMatch(/From rule pack IW: [^<]*Land Use Table, Zone R2/);
      // A Viewer sees what's adopted, without the recommendation or any button.
      const seen = await get(site(r.siteId), await cookieFor(w.users.aViewer));
      expect(text(seen.body)).toContain("Adopted: Semi-detached (DA)");
      for (const id of ["pathway-adopt", "pathway-undo", "adopt-figures"]) expect(seen.body).not.toContain(`data-testid="${id}"`);
    });

    it("a layer that didn't load shows Couldn't check, never clear", async () => {
      const a = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const r = await createShared(w.users.aAnalyst1.client, a, { name: `${w.runId} Partial page`, address: "43 Prince Edward Ave, Earlwood" });
      if (!r.ok) throw new Error(`create partial site: ${r.error}`);
      const fail = () => ({ status: 502, body: "<html>" });
      const run = await runPlanningLookup(w.users.aAnalyst1.client, a, r.siteId, replayFetch(["earlwood"], { "Planning/Hazard/MapServer/1/": fail }), { backoffMs: 0, attempts: 1 });
      expect(run).toMatchObject({ ok: true, status: "partial" });
      const page = await get(quick(r.siteId), await cookieFor(w.users.aAnalyst1));
      const flood = page.body.slice(page.body.indexOf('data-finding="check:Flood planning area"'));
      expect(flood.slice(0, 800)).toContain('data-state="unread"');
      expect(flood.slice(0, 800)).not.toContain('data-state="clear"');
      expect(page.body).toMatch(/Couldn(&#x27;|')t check — the map didn(&#x27;|')t load. Look up again./);
    });

    it("owner Analyst, Site & planning: researched values show their source and an unticked Confirmed box", async () => {
      ok(await w.admin.from("scenarios").update({ mode: "full" }).eq("site_id", pl), "full mode");
      const page = await get(site(pl, "site"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('id="site-zone-ok"');
      expect(page.body).toContain("NSW Planning Portal, Land Zoning (Canterbury-Bankstown LEP 2023");
      const research = await get(site(pl, "research"), await cookieFor(w.users.aAnalyst1));
      expect(research.body).toContain('data-testid="planning-panel"');
    });

    it("another Analyst sees the lookup read-only; a Viewer sees the values with Unconfirmed but no lookup", async () => {
      const other = await get(site(pl, "research"), await cookieFor(w.users.aAnalyst2));
      expect(other.body).toContain('data-testid="planning-panel"');
      expect(other.body).not.toContain("Look up planning again");
      expect(other.body).not.toContain("Accept (unconfirmed)");
      const viewer = await get(site(pl, "site"), await cookieFor(w.users.aViewer));
      expect(viewer.body).not.toContain('data-testid="planning-panel"');
      expect(viewer.body).toMatch(/Source: (<!-- -->)?NSW Planning Portal, Land Zoning/);
      expect(viewer.body).toContain("Unconfirmed");
    });
  });

  describe("Spend cap (5c-1)", () => {
    const NOTICE = 'data-testid="spend-notice"';

    it("Spend page: only an Admin with 2FA gets the panel and run log; the Admin menu links it", async () => {
      const admin = await get("/admin/spend", await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(admin.body).toContain('data-testid="spend-panel"');
      expect(admin.body).toContain('data-testid="spend-log"');
      expect(admin.body).toContain("monthly research budget");
      expect((await get("/admin/users", await cookieFor(w.users.aAdmin, { mfa: true }))).body).toContain('href="/admin/spend"');

      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer)]) {
        const page = await get("/admin/spend", cookie);
        expect(page.body).not.toContain('data-testid="spend-panel"');
        expect(page.body).not.toContain('data-testid="spend-log"');
      }
      const noMfa = await get("/admin/spend", await cookieFor(w.users.aAdmin));
      expect(noMfa.body).not.toContain('data-testid="spend-panel"');
      expect(noMfa.body).toContain("/auth/mfa");
      expect((await get("/admin/spend")).status).toBe(307);
    });

    it("usage report: FY selector, monthly totals, the label, the run log and Export CSV, for the Admin only", async () => {
      const now = new Date();
      const fy = fyOf(now);
      const r = await reserveSpend(w.admin, { orgId: w.orgA, siteId: w.a.sharedSite, runId: null, userId: w.users.aAnalyst1.id, kind: "research", amountAud: 12 });
      if (!r.ok) throw new Error("reserve for the report test failed");
      const s = await settleSpend(
        w.admin,
        r.usageId,
        "claude-opus-5-5",
        { byModel: [{ model: "claude-opus-5-5", inputTokens: 200_000, outputTokens: 15_000, cacheReadTokens: 50_000, cacheWriteTokens: 0 }], searches: 18, fetches: 9 },
        1.55,
      );
      if (!s.ok) throw new Error("settle for the report test failed");

      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      const page = await get(`/admin/spend?fy=${fy}`, admin);
      expect(page.body).toContain('data-testid="spend-report"');
      expect(page.body).toContain('id="fy"');
      expect(page.body).toContain(`Usage report: financial year ${fyLabel(fy)}`);
      expect(page.body).toContain("Not a tax invoice; use your Anthropic invoices for tax records.");
      expect(page.body).toContain('data-testid="fy-total"');
      expect(page.body).toContain("A$2.00"); // the settled call (A$1.9995) in the month and the total
      expect(page.body).toContain(`href="/admin/spend/export?fy=${fy}"`);
      // An unknown year falls back to the current one.
      expect((await get("/admin/spend?fy=1999", admin)).body).toContain(`Usage report: financial year ${fyLabel(fy)}`);

      const res = await fetch(`${BASE}/admin/spend/export?fy=${fy}`, { headers: { cookie: admin }, redirect: "manual" });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
      expect(res.headers.get("content-disposition")).toContain(reportFilename(fy));
      expect(res.headers.get("cache-control")).toContain("no-store");
      const csv = (await res.text()).replace(/^\uFEFF/, "");
      const lines = csv.split("\r\n");
      expect(lines[0]).toBe(REPORT_LABEL);
      expect(lines).toContain(CSV_HEADER.join(","));
      expect(lines.some((l) => l.includes(",Research,") && l.includes(",claude-opus-5-5,200000,15000,50000,0,18,9,1.29,1.55,1.9995,Settled,"))).toBe(true);
      expect(lines).toContain("Monthly summary");
      expect(lines.some((l) => l.startsWith(`Total ${fyLabel(fy)},`))).toBe(true);

      const audit = must(
        await w.admin.from("audit_log").select("action, user_id, entity, detail").eq("org_id", w.orgA).eq("action", "export").eq("entity", "api_usage"),
        "audit",
      ) as { user_id: string; detail: { report?: string; fy?: string; rows?: number } }[];
      expect(audit.some((a) => a.user_id === w.users.aAdmin.id && a.detail.report === "usage" && a.detail.fy === fyLabel(fy) && (a.detail.rows ?? 0) >= 1)).toBe(true);
    });

    it("Export CSV: Analysts and Viewers are sent away, an Admin without 2FA is sent to 2FA, signed out to sign in; none of them is audited", async () => {
      const before = (must(await w.admin.from("audit_log").select("id").eq("org_id", w.orgA).eq("action", "export").eq("entity", "api_usage"), "audit") as unknown[]).length;
      for (const cookie of [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aViewer)]) {
        const res = await fetch(`${BASE}/admin/spend/export`, { headers: { cookie }, redirect: "manual" });
        expect(res.status).toBe(307);
        expect(new URL(res.headers.get("location")!, BASE).pathname).toBe("/");
        expect(res.headers.get("content-type") ?? "").not.toContain("text/csv");
      }
      const noMfa = await fetch(`${BASE}/admin/spend/export`, { headers: { cookie: await cookieFor(w.users.aAdmin) }, redirect: "manual" });
      expect(noMfa.status).toBe(307);
      expect(new URL(noMfa.headers.get("location")!, BASE).pathname).toBe("/auth/mfa");
      const out = await fetch(`${BASE}/admin/spend/export`, { redirect: "manual" });
      expect(out.status).toBe(307);
      expect(new URL(out.headers.get("location")!, BASE).pathname).toBe("/login");
      const after = (must(await w.admin.from("audit_log").select("id").eq("org_id", w.orgA).eq("action", "export").eq("entity", "api_usage"), "audit") as unknown[]).length;
      expect(after).toBe(before);
    });

    it("Settings: the Admin gets the budget and rate form", async () => {
      const page = await get("/admin/settings", await cookieFor(w.users.aAdmin, { mfa: true }));
      expect(page.body).toContain('id="spend-cap"');
      expect(page.body).toContain('id="usd-aud-rate"');
      expect(page.body).toContain("Save budget");
      expect((await get("/admin/settings", await cookieFor(w.users.aAnalyst1))).body).not.toContain('id="spend-cap"');
    });

    it("near budget: Analysts see the notice (no figures) on the Sites list; Viewers don't; none when the budget is fine", async () => {
      const analyst = await cookieFor(w.users.aAnalyst1);
      expect((await get("/", analyst)).body).not.toContain(NOTICE);

      // Earlier tests' replayed reads count towards the month, so the cap follows what's spent.
      const used = must(await w.admin.from("api_usage").select("cost_aud").eq("org_id", w.orgA), "spent") as { cost_aud: number | null }[];
      const spent = used.reduce((t, u) => t + Number(u.cost_aud ?? 0), 0);
      ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: Math.ceil(spent) + 13 }).eq("id", w.orgA), "small cap");
      const r = await reserveSpend(w.admin, { orgId: w.orgA, siteId: null, runId: null, userId: w.users.aAnalyst1.id, kind: "research", amountAud: 12 });
      if (!r.ok) throw new Error(`reserve for the notice test failed: ${JSON.stringify(r)}, spent ${spent}`);
      try {
        for (const path of ["/"]) {
          const page = await get(path, analyst);
          expect(page.body).toContain(NOTICE);
          expect(page.body).toContain("Near this month");
          expect(page.body).not.toContain("spend-panel");
          expect(page.body).not.toContain('href="/admin/spend"');
        }
        expect((await get("/", await cookieFor(w.users.aViewer))).body).not.toContain(NOTICE);
        const admin = await get("/", await cookieFor(w.users.aAdmin, { mfa: true }));
        expect(admin.body).toContain(NOTICE);
        expect(admin.body).toContain('href="/admin/spend"');
      } finally {
        await releaseSpend(w.admin, r.usageId);
        ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 100 }).eq("id", w.orgA), "restore cap");
      }
    });
  });

  describe("Feedback", () => {
    const BUTTON = 'data-testid="feedback-button"';

    it("the button is on every signed-in page, for every role; not on the sign-in or 2FA pages", async () => {
      const site = w.a.sharedSite;
      const all = ["/", "/precedents", "/feedback", "/auth/set-password", `/sites/${site}`, quick(site), full(site, "costs"), `/sites/${site}/prior`];
      for (const [cookie, pages] of [
        [await cookieFor(w.users.aViewer), all],
        [await cookieFor(w.users.aAnalyst1), [...all, "/sites/new", `/sites/${site}/research`]],
        [await cookieFor(w.users.aAdmin, { mfa: true }), ["/", "/admin/users", "/admin/sites", "/admin/councils", "/admin/feedback", "/admin/settings", "/admin/spend"]],
      ] as const) {
        for (const p of pages) expect((await get(p, cookie)).body, p).toContain(BUTTON);
      }
      const pending = await cookieFor(w.users.aAdmin);
      for (const [p, c] of [["/login", undefined], ["/auth/confirm", undefined], ["/auth/mfa", pending], ["/auth/set-password", pending]] as const) expect((await get(p, c)).body, p).not.toContain(BUTTON);
    });

    it("Admin → Feedback: the New count, filters and a link back; Analysts, Viewers and an Admin without 2FA don't get it", async () => {
      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      expect((await get("/admin/users", admin)).body).not.toContain('data-testid="new-feedback"');
      const me = w.users.aViewer;
      const row = must(await me.client.from("feedback").insert({ org_id: w.orgA, type: "idea", importance: "annoying", description: "Sort by suburb please", page: `/sites/${w.a.sharedSite}/quick#q-zone`, site_id: w.a.sharedSite, step: "Quick screen" }).select("id").single(), "feedback");
      expect((await get("/admin/users", admin)).body).toContain('data-testid="new-feedback"');
      const page = (await get("/admin/feedback", admin)).body;
      expect(page).toContain("Sort by suburb please");
      expect(page).toMatch(/aViewer(<!-- -->)? · /);
      expect(page).toContain(`href="/sites/${w.a.sharedSite}/quick#q-zone"`);
      expect((await get("/admin/feedback?status=new&type=idea&importance=annoying", admin)).body).toContain("Sort by suburb please");
      expect((await get("/admin/feedback?type=bug", admin)).body).not.toContain("Sort by suburb please");
      for (const c of [await cookieFor(w.users.aAnalyst1), await cookieFor(me), await cookieFor(w.users.aAdmin)]) expect((await get("/admin/feedback", c)).body).not.toContain("Sort by suburb please");

      // The reply reaches its sender, with a badge, and nobody else.
      const viewer = await cookieFor(me);
      expect((await get("/", viewer)).body).not.toContain('data-testid="reply-badge"');
      must(await w.users.aAdmin.client.from("feedback").update({ status: "accepted", reply: "Coming next month" }).eq("id", row.id).select("id"), "reply");
      expect((await get("/", viewer)).body).toContain('data-testid="reply-badge"');
      const mine = (await get("/feedback", viewer)).body;
      expect(mine).toContain("Coming next month");
      expect(mine).toContain("New reply");
      const other = await cookieFor(w.users.aAnalyst1);
      expect((await get("/feedback", other)).body).not.toContain("Sort by suburb please");
      expect((await get("/", other)).body).not.toContain('data-testid="reply-badge"');
    });

    it("Settings has the Analysts' limit and the contact; Users has each person's limit; the contact shows on the sign-in pages", async () => {
      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      const settings = (await get("/admin/settings", admin)).body;
      expect(settings).toContain('name="analystLimitAud"');
      expect(settings).toContain('name="supportEmail"');
      expect((await get("/admin/users", admin)).body).toContain('data-testid="user-limit"');
      const jac = must(await w.admin.from("organisations").select("support_email").not("support_email", "is", null).order("created_at").limit(1), "contact") as { support_email: string }[];
      if (!jac.length) expect((await get("/login")).body).not.toContain("Trouble signing in?");
      ok(await w.admin.from("organisations").update({ support_email: "help@example.com" }).eq("id", w.orgA), "contact");
      try {
        for (const [p, c] of [["/login", undefined], ["/auth/confirm", undefined], ["/auth/mfa", await cookieFor(w.users.aAdmin)]] as const) {
          const body = (await get(p, c)).body;
          expect(body, p).toContain("Trouble signing in?");
          expect(body, p).toContain(`mailto:${jac[0]?.support_email ?? "help@example.com"}`);
        }
      } finally {
        ok(await w.admin.from("organisations").update({ support_email: null }).eq("id", w.orgA), "contact back");
      }
    });
  });

  describe("Sharing and view only", () => {
    const line = (body: string) => body.match(/data-testid="view-only">([^<]*)</)?.[1] ?? null;

    it("every page says whose site it is to someone who can't change it; nobody else sees the line", async () => {
      const site = w.a.sharedSite;
      const pages = [`/sites/${site}`, quick(site), full(site, "site"), full(site, "sales"), full(site, "finance"), `/sites/${site}/prior`];
      const [analyst, viewer, owner, admin] = [await cookieFor(w.users.aAnalyst2), await cookieFor(w.users.aViewer), await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aAdmin, { mfa: true })];
      for (const p of [...pages, `/sites/${site}/research`]) expect(line((await get(p, analyst)).body), p).toBe("View only — this site belongs to aAnalyst1");
      for (const p of pages) expect(line((await get(p, viewer)).body), p).toBe("View only — this site belongs to aAnalyst1");
      for (const c of [owner, admin]) {
        const body = (await get(`/sites/${site}`, c)).body;
        expect(line(body)).toBeNull();
        expect(body).toContain("Created by aAnalyst1");
        expect(body).toContain('data-testid="share"');
      }
      const shared = (await get(`/sites/${site}`, analyst)).body;
      expect(shared).not.toContain('data-testid="share"');
      expect(shared).toContain("Shared with you");
      expect((await get("/", analyst)).body).toContain("Created by aAnalyst1");
    });

    it("edit access opens the editor without the line or the Share button; removing it closes the site", async () => {
      const [id, me] = [w.a.privateSite, w.users.aAnalyst2];
      const c = await cookieFor(me);
      expect((await get(`/sites/${id}`, c)).body).not.toContain("A private St");
      ok(await w.admin.from("site_shares").insert({ org_id: w.orgA, site_id: id, user_id: me.id, access: "edit" }), "share");
      try {
        const body = (await get(quick(id), c)).body;
        expect(line(body)).toBeNull();
        expect(body).toMatch(/<input[^>]*id="q-purchase"/);
        expect(body).not.toContain('data-testid="share"');
      } finally {
        ok(await w.admin.from("site_shares").delete().eq("site_id", id), "unshare");
      }
      expect((await get(`/sites/${id}`, c)).body).not.toContain("A private St");
    });

    it("an archived site is view only for everyone, Admins included; its editors can still restore it", async () => {
      const id = w.a.sharedSite;
      const was = must(await w.admin.from("sites").select("status").eq("id", id).single(), "status").status;
      ok(await w.admin.from("sites").update({ status: "not_proceeding", not_proceeding: { reason: "Sold", from: "full", by: null, at: "2026-12-20T00:00:00Z" } }).eq("id", id), "archive");
      try {
        for (const c of [await cookieFor(w.users.aAdmin, { mfa: true }), await cookieFor(w.users.aAnalyst1)]) {
          const body = (await get(quick(id), c)).body;
          expect(line(body)).toBe("View only — archived");
          expect(body).not.toMatch(/<input[^>]*id="q-purchase"/);
          expect(body).toContain('data-testid="restore"');
        }
        const body = (await get(quick(id), await cookieFor(w.users.aAnalyst2))).body;
        expect(line(body)).toBe("View only — archived, and this site belongs to aAnalyst1");
        expect(body).not.toContain('data-testid="restore"');
      } finally {
        ok(await w.admin.from("sites").update({ status: was, not_proceeding: null }).eq("id", id), "put back");
      }
    });
  });

  it("Admin → Users: Edit for everyone; Send password reset for those who have signed in", async () => {
    const body = (await get("/admin/users", await cookieFor(w.users.aAdmin, { mfa: true }))).body;
    expect(body.match(/data-testid="edit-member"/g)).toHaveLength(4);
    expect(body.match(/data-testid="send-reset"/g)).toHaveLength(4);
    expect(body).toContain("You can&#x27;t change your own email here. Ask another Admin.");
  });

  it("Forgot password: linked from sign-in and open signed out; a dead link says so; a password session goes to the Password page", async () => {
    expect((await get("/login")).body).toContain('href="/auth/forgot"');
    expect((await get("/login")).body).toContain('<meta name="robots" content="noindex, nofollow"');
    expect((await get("/auth/forgot")).body).toContain("Send reset link");
    expect((await get("/auth/reset?token_hash=abc&type=recovery")).body).toContain("Continue to choose a new password");
    for (const p of ["/auth/reset", "/auth/reset?error=access_denied&error_code=otp_expired"]) expect((await get(p)).body, p).toContain("Get a new link");
    expect((await get("/auth/reset?ready=1")).body).toContain("Get a new link");
    const signedIn = (await get("/auth/reset?ready=1", await cookieFor(w.users.aViewer))).body;
    expect(signedIn).toContain("/auth/set-password");
    expect(signedIn).not.toContain("Any other device");
  });

  describe("Optional 2FA", () => {
    let u: TestUser;
    const mfaFor = (next: string) => `/auth/mfa?next=${encodeURIComponent(next)}`;

    // Someone of their own: turning 2FA on ends their other sessions, and the others' cookies are shared.
    beforeAll(async () => {
      const email = `${w.runId}-optional@example.com`;
      const password = `${w.runId}-Passw0rd`;
      const made = must(await w.admin.auth.admin.createUser({ email, password, email_confirm: true }), "user").user!;
      ok(await w.admin.from("memberships").insert({ org_id: w.orgA, user_id: made.id, role: "analyst", display_name: "Optional" }), "member");
      u = { id: made.id, email, password, client: w.admin };
    });
    afterAll(async () => void (await w.admin.auth.admin.deleteUser(u.id)));

    it("Account settings for each role: the header link, the status and the right button", async () => {
      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      for (const c of [await signInCookie(u, {}), await cookieFor(w.users.aViewer)]) {
        const body = (await get("/account", c)).body;
        expect(body.match(/href="\/account"/g)).toHaveLength(2); // the bar, and the phone's Account menu
        expect(body).toContain('href="/auth/set-password"');
        expect(body).toContain('data-testid="two-factor-status" data-on="false"');
        expect(body).toContain("Turn on two-factor authentication");
        expect((await get("/", c)).body).toContain('data-testid="two-factor-banner"');
      }
      const mine = (await get("/account", admin)).body;
      expect(mine).toContain("Required for Admins.");
      expect(mine).not.toMatch(/Turn (on|off) two-factor authentication/);
      expect((await get("/", admin)).body).not.toContain('data-testid="two-factor-banner"');
    });

    it("off, on, reset: the banner, the code at sign-in, back to the page asked for, and no loop for a session that ended", async () => {
      const before = await signInCookie(u, {});
      ok(await (await signInFresh(u)).auth.updateUser({ data: { [PROMPT_FLAG]: "dismissed" } }), "not now");
      expect((await get("/", before)).body).not.toContain('data-testid="two-factor-banner"');

      u.totpSecret = await enrollAndVerifyTotp(await signInFresh(u), "optional");
      // The other browser: its session has ended, though its token looks valid.
      const dead = await get("/precedents", before);
      expect(dead.body).toContain("/auth/signed-out?next=%2Fprecedents");
      const out = await get("/auth/signed-out?next=%2Fprecedents", before);
      // A real page load, never a redirect the app's router could follow with the old screens still there.
      expect([out.status, out.refresh]).toEqual([200, "0;url=/login?next=%2Fprecedents"]);
      expect(out.cleared.some((c) => /^sb-.+-auth-token[^=]*=;/.test(c))).toBe(true);

      const coded = await signInCookie(u, { mfa: true });
      const pending = await signInCookie(u, {});
      for (const [path, headers] of [["/precedents?street=ab&n=1", {}], ["/account", { [PATH_HEADER]: "/admin/users" }]] as const) {
        const page = await get(path, pending, headers);
        expect(page.body, path).toContain(mfaFor(path));
        expect(page.body).not.toContain(mfaFor("/admin/users"));
      }
      // Moving between pages in the app asks for the same page with a marker on the end, which isn't kept.
      const moved = await get("/precedents?_rsc=abc12", pending, { rsc: "1" });
      expect(`${moved.location ?? ""}${moved.body}`).not.toContain("_rsc%3D");
      expect((await get(mfaFor("/precedents"), pending)).body).toContain("Enter the current code");
      expect((await get("/auth/set-password", pending)).body).toContain(mfaFor("/auth/set-password"));
      const on = (await get("/account", coded)).body;
      expect(on).toContain('data-on="true"');
      expect(on).toContain("Turn off two-factor authentication");
      // A session that's fine is left alone.
      const fine = await get("/auth/signed-out?next=%2Fprecedents", coded);
      expect(fine.refresh).toBe("0;url=/precedents");
      expect((await get("/auth/signed-out?next=https%3A%2F%2Fevil.example")).refresh).toBe("0;url=/login");
      expect(fine.cleared.some((c) => /auth-token[^=]*=;/.test(c))).toBe(false);

      const admin = await cookieFor(w.users.aAdmin, { mfa: true });
      const users = (await get("/admin/users", admin)).body;
      expect(users.match(/data-testid="two-factor-status"/g)).toHaveLength(5);
      expect(users).toContain("2FA off (optional)");
      expect(users.match(/data-testid="reset-2fa"/g)).toHaveLength(1); // theirs; never the Admin's own
      expect((await get("/admin/users", coded)).body).not.toContain("reset-2fa");

      const m = must(await w.admin.from("memberships").select("id, user_id, role, display_name").eq("user_id", u.id).single(), "member") as Membership;
      expect(await resetTwoFactor(w.users.aAdmin.client, w.admin, { id: w.users.aAdmin.id, orgId: w.orgA }, m, totp(w.users.aAdmin.totpSecret!))).toMatchObject({ ok: true });
      // At once, even where a code was given.
      expect((await get("/", coded)).body).toContain("/auth/signed-out");
      expect((await get("/admin/users", admin)).body).toContain("2FA reset, not set up again yet");
      const back = await signInCookie(u, {});
      expect((await get("/precedents", back)).body).toContain(mfaFor("/precedents"));
      const offer = (await get(mfaFor("/precedents"), back)).body;
      expect(offer).toContain("Leave it off");
      expect(offer).toContain("An Admin reset your two-factor authentication");
      expect(await clearReset(w.admin, u.id)).toBe(true);
      expect((await get("/precedents", back)).body).not.toContain("/auth/mfa");
    });
  });

  it("signed-in user visiting /login is sent home", async () => {
    const res = await get("/login", await cookieFor(w.users.aViewer));
    expect(res.status).toBe(307);
    expect(new URL(res.location!, BASE).pathname).toBe("/");
  });

  describe("Claude research (5c-2)", () => {
    const site = (id: string, tab?: string) => (tab === "research" ? `/sites/${id}/research` : tab ? `/sites/${id}/full/${tab}` : `/sites/${id}`);
    let rs: string;
    /** Townhouses: no rule pack covers them, so research looks for the LEP standards (5c-2.8). */
    let noPack: string;

    beforeAll(async () => {
      const a = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const r = await createShared(w.users.aAnalyst1.client, a, { name: `${w.runId} Research page`, address: "43 Prince Edward Ave, Earlwood" });
      if (!r.ok) throw new Error(`create research site: ${r.error}`);
      rs = r.siteId;
      ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 100 }).eq("id", w.orgA), "cap");
      // 44 and 44A Bayview: possibly the two halves of one duplex, so kept apart and flagged (owner, 9 Dec 2026).
      ok(
        await w.admin.from("sales_evidence").insert([
          { org_id: w.orgA, site_id: rs, address: "44A Bayview Ave, Earlwood – luxury duplex", sold_date: "2025-04-01", price: 3000000, source: "manual", included: false, source_url: "https://www.domain.com.au/44a-bayview", source_urls: ["https://www.raineandhorne.com.au/44a-bayview"] },
          { org_id: w.orgA, site_id: rs, address: "44 Bayview Avenue, Earlwood", sold_date: "2025-03-27", price: 2975000, source: "manual", included: false, source_urls: [] },
        ]),
        "bayview",
      );
      // Replayed Claude and NSW responses: the page tests never call a paid API or the real services.
      const s = await startResearch(w.users.aAnalyst1.client, w.admin, a, rs);
      if (!s.ok) throw new Error(`start research: ${s.error}`);
      await executeResearch(w.users.aAnalyst1.client, w.admin, a, rs, s.runId, s.usageId, { claude: replayClaude("earlwood"), fetchFn: replayFetch(["earlwood"]) });
      ok(await w.admin.from("scenarios").update({ mode: "full" }).eq("site_id", rs), "full mode");

      const t = await createShared(w.users.aAnalyst1.client, a, { name: `${w.runId} Research no pack`, address: "43 Prince Edward Ave, Earlwood", devType: "townhouses", dwellings: 4 });
      if (!t.ok) throw new Error(`create no-pack site: ${t.error}`);
      noPack = t.siteId;
      const ts = await startResearch(w.users.aAnalyst1.client, w.admin, a, noPack);
      if (!ts.ok) throw new Error(`start no-pack research: ${ts.error}`);
      await executeResearch(w.users.aAnalyst1.client, w.admin, a, noPack, ts.runId, ts.usageId, { claude: replayClaude("earlwood"), fetchFn: replayFetch(["earlwood"]) });
    });

    it("no rule pack: LEP values from research, with the Portal difference and what matches it (5c-2.8)", async () => {
      const page = await get(site(noPack, "research"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain("Differs from the Planning Portal (Portal: 8.5 m)");
      expect(page.body).toContain('data-testid="matches-portal"');
      expect(page.body).not.toContain("LEP standards weren");
    });

    it("owner Analyst: the run, its differences, what was filled, the rule pack's part, the listing (context only) and no costs", async () => {
      const page = await get(site(rs, "research"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-testid="research-panel"');
      expect(page.body).toContain('data-status="partial"');
      expect(page.body).toContain('data-testid="research-steps"');
      expect(page.body).toContain('data-testid="research-differences"');
      // The rule pack covers this site: no LEP values from research, and what it lacks is listed to confirm (5c-2.8).
      expect(page.body).toMatch(/LEP standards weren’t researched: they come from rule pack (<!-- -->)?CB-Area2/);
      expect(page.body).toContain('data-testid="research-document-checks"');
      expect(page.body).toContain("Council flood and overland flow mapping (not on the Planning Portal)");
      expect(page.body).toContain("Parking and landscaping (DCP, information only)");
      expect(page.body).toContain("Building form (DCP, information only)");
      expect(page.body).toContain("This product, 4 bedrooms each: 2 spaces per dwelling");
      expect(page.body).toContain("Not found on the maps (confirm via s10.7)");
      expect(page.body).toContain("The NSW road network classes Prince Edward Ave as a local road");
      expect(page.body).not.toContain("never filled from a rule pack"); // the lookup works permissibility out (D3)
      expect(page.body).not.toContain("Differs from the Planning Portal (Portal: 8.5 m)");
      expect(page.body).toContain('data-testid="research-filled"');
      expect(page.body).toContain('data-testid="research-listing"');
      expect(page.body).toContain("never used as the purchase price");
      expect(page.body).toContain('data-testid="research-sales"');
      // 5c-2.3: established stock shown as context only.
      expect(page.body).toContain('data-testid="research-context"');
      expect(page.body).toContain("14 Wolli Creek Rd, Earlwood");
      // The app under test has no Anthropic key: the button is there but can't start a paid run.
      expect(page.body).toContain('data-testid="run-research"');
      expect(page.body).toMatch(/Claude research isn(&#x27;|')t set up on this server/);
      expect(page.body).not.toMatch(/US\$|0\.4256|cost_usd|input_tokens/i);
    });

    it("owner Analyst, Sales tab: research sales arrive unconfirmed, not used, with their details", async () => {
      const page = await get(site(rs, "sales"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain("2/12 Banks St, Earlwood");
      expect(page.body).toContain("from research");
      expect(page.body).toContain("Confirmed (checked against the source)");
      expect(page.body).toContain("Seen in search only (page not opened)");
      expect(page.body).toContain('data-testid="sale-research-info"');
      // 5c-2.3: product, title and build year lead the description; established stock never reaches Sales.
      expect(page.body).toContain("Duplex half, Torrens title, built 2025.");
      expect(page.body.match(/data-testid="sale-research-info"/g)).toHaveLength(2); // the two Banks St halves only
    });

    it("each source is one chip named after the website (new tab, noopener noreferrer, URL only as the tooltip); 44 and 44A are flagged, not merged", async () => {
      const page = await get(site(rs, "sales"), await cookieFor(w.users.aAnalyst1));
      expect(page.body).toMatch(/<a href="https:\/\/www\.domain\.com\.au\/44a-bayview" target="_blank" rel="noopener noreferrer"[^>]*data-testid="source-link"><span class="truncate">Domain<\/span><svg aria-hidden="true"/);
      expect(page.body).toMatch(/title="https:\/\/www\.domain\.com\.au\/44a-bayview" class="inline-flex min-h-11 [^"]*rounded-full/);
      // Several sources: one row of chips.
      expect(page.body).toMatch(/data-testid="sale-sources">.*?data-testid="source-links">.*?>Domain<.*?>Raine &amp; Horne</);
      // The URL is editable only inside the "Edit link" disclosure, never shown as text.
      expect(page.body).toMatch(/<details[^>]*data-testid="sale-link-edit"><summary[^>]*>Edit link<\/summary>/);
      expect(page.body).not.toMatch(/>https?:\/\//);
      expect(page.body).not.toContain("Open: ");
      expect(page.body).toMatch(/Possible duplicate of (<!-- -->)?44 Bayview Avenue, Earlwood/);
      expect(page.body).toMatch(/Possible duplicate of (<!-- -->)?44A Bayview Ave, Earlwood/);
      // A2b: the flagged pair side by side, with "Same sale – merge", for the editor only.
      const pairs = page.body.slice(page.body.indexOf('data-testid="duplicate-pairs"'));
      expect(page.body).toContain('data-testid="duplicate-pairs"');
      expect(pairs).toContain("Same sale – merge");
      expect(pairs).toContain('data-testid="merge-sales"');
      expect(pairs).toContain('data-testid="keep-both-sales"');
      expect(pairs).toContain("Not a duplicate – keep both");
      // Read-only Sales rows: the same links and flag, and no merge.
      const viewer = await get(site(rs, "sales"), await cookieFor(w.users.aViewer));
      expect(viewer.body).toContain('data-testid="possible-duplicate"');
      expect(viewer.body).not.toContain('data-testid="duplicate-pairs"');
      expect(viewer.body).toMatch(/data-testid="source-link"><span class="truncate">Raine &amp; Horne</);
      expect(viewer.body).not.toMatch(/>https?:\/\//);
      // Research panel sources are links too, never raw URLs as text.
      const research = await get(site(rs, "research"), await cookieFor(w.users.aAnalyst1));
      expect(research.body).toContain('rel="noopener noreferrer" title="https://legislation.nsw.gov.au');
      expect(research.body).not.toMatch(/>https?:\/\//);
    });

    it("another Analyst sees the run read-only; a Viewer sees no run and no research sales", async () => {
      const other = await get(site(rs, "research"), await cookieFor(w.users.aAnalyst2));
      expect(other.body).toContain('data-testid="research-panel"');
      expect(other.body).not.toContain('data-testid="run-research"');
      expect(other.body).not.toContain("Accept (unconfirmed)");
      const viewer = await get(site(rs, "research"), await cookieFor(w.users.aViewer));
      expect(viewer.body).not.toContain('data-testid="research-panel"');
      expect(viewer.body).toContain("Research is visible to Analysts and Admins.");
      const sales = await get(site(rs, "sales"), await cookieFor(w.users.aViewer));
      expect(sales.body).not.toContain("Banks St");
    });

    it("New site has the free lookup and no research", async () => {
      const page = await get("/sites/new", await cookieFor(w.users.aAnalyst1));
      expect(page.body).toContain('data-testid="new-site-lookup"');
      expect(page.body).not.toContain('name="research"');
      expect(page.body).not.toContain("Run research");
    });

    it("the tabs, Continue and the research banner by stage and role; a refused re-run hides nothing", async () => {
      const a = { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" as const };
      const made = await createShared(w.users.aAnalyst1.client, a, { address: "45 Prince Edward Ave, Earlwood" });
      if (!made.ok) throw new Error(made.error);
      const id = made.siteId;
      const stage = async (status: string, mode: string) => {
        ok(await w.admin.from("sites").update({ status }).eq("id", id), "stage");
        ok(await w.admin.from("scenarios").update({ mode }).eq("site_id", id), "mode");
      };
      const [owner, reader, viewer] = [await cookieFor(w.users.aAnalyst1), await cookieFor(w.users.aAnalyst2), await cookieFor(w.users.aViewer)];
      const BANNER = 'data-testid="research-banner"';
      const pagesOf = [site(id), quick(id), full(id, "costs"), `/sites/${id}/prior`];

      // Quick screen: no banner; the Research tab has the early button.
      const first = (await get(site(id), owner)).body;
      expect(first).not.toContain(BANNER);
      expect(first).toMatch(/data-testid="research-badge" data-state="not-run"/);
      expect(first).toContain("Continue: Quick screen");
      expect((await get(site(id, "research"), owner)).body).toContain("Run research early");

      // Full feasibility: the banner on every page but Research, for those who can run it.
      await stage("full", "full");
      for (const p of pagesOf) {
        expect((await get(p, owner)).body, p).toContain(BANNER);
        for (const c of [reader, viewer]) expect((await get(p, c)).body, p).not.toContain(BANNER);
      }
      const overview = (await get(site(id), owner)).body;
      expect(overview).toContain(">Continue: Full feasibility → ");
      const count = overview.match(/data-testid="to-resolve" data-count="(\d+)"/)![1];
      expect(overview).toContain(`data-testid="overview-badge" data-count="${count}"`);
      expect((await get(site(id, "research"), owner)).body).not.toContain(BANNER);
      expect((await get(site(id), viewer)).body).not.toContain('data-testid="research-badge"');

      // Over the person's own limit: greyed out, with no figures.
      ok(await w.admin.from("user_spend_limits").upsert({ org_id: w.orgA, user_id: w.users.aAnalyst1.id, monthly_limit_aud: 0 }, { onConflict: "org_id,user_id" }), "limit");
      try {
        const limited = (await get(site(id), owner)).body;
        expect(limited).toContain("reached your monthly research limit");
        expect(limited).not.toContain('href="/admin/spend"');
      } finally {
        ok(await w.admin.from("user_spend_limits").delete().eq("org_id", w.orgA).eq("user_id", w.users.aAnalyst1.id), "limit off");
      }

      // Run: one line instead.
      const s = await startResearch(w.users.aAnalyst1.client, w.admin, a, id);
      if (!s.ok) throw new Error(s.error);
      expect((await get(site(id), owner)).body).toContain('data-testid="research-running"');
      await executeResearch(w.users.aAnalyst1.client, w.admin, a, id, s.runId, s.usageId, { claude: replayClaude("earlwood"), fetchFn: replayFetch(["earlwood"]) });
      const after = (await get(site(id), owner)).body;
      expect(after).not.toContain(BANNER);
      expect(after).toMatch(/Research run on \d+ \w+ \d{4}/);
      expect(after).toContain(">Re-run<");
      const read = (await get(site(id), reader)).body;
      expect(read).toMatch(/Research run on \d+ \w+ \d{4}/);
      expect(read).not.toContain(">Re-run<");
      expect((await get(site(id), viewer)).body).not.toContain("Research run on");

      // A refused re-run: the research stays, and says when the last try was.
      ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 0 }).eq("id", w.orgA), "no budget");
      try {
        expect((await startResearch(w.users.aAnalyst1.client, w.admin, a, id)).ok).toBe(false);
      } finally {
        ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 100 }).eq("id", w.orgA), "budget back");
      }
      const kept = (await get(site(id, "research"), owner)).body;
      expect(kept.replace(/<!-- -->/g, "")).toMatch(/The last try on [^.]*: Research budget used\. What/);
      expect(kept).toContain('data-testid="research-listing"');
    });
  });
});
