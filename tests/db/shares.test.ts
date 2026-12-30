/** Sharing a site, archived sites, and what a reset link gives, against staging. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createWorld, destroyWorld, must, ok, signInFresh, type World } from "./fixtures";
import { seedFeasoSites } from "./feaso-fixtures";
import { deleteDocument, openDocument } from "@/lib/sites/document-run";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { loadPipeline } from "@/lib/sites/pipeline";
import { ARCHIVED, moveStage, NOT_ALLOWED, NOT_FOUND, saveEdit, type Actor } from "@/lib/sites/save";
import { CANT_SHARE, loadMembers, setShare, VIEWER_ONLY_VIEW } from "@/lib/sites/shares";
import { startResearch } from "@/lib/sites/research-run";
import { cameFromLink, readResetFailure, recordResetFailure } from "@/lib/auth/reset";

let w: World;
type Name = keyof World["users"];
const as = (n: Name): Actor => ({ userId: w.users[n].id, orgId: n.startsWith("b") ? w.orgB : w.orgA, role: n.includes("Admin") ? "admin" : n.includes("Viewer") ? "viewer" : "analyst" });
const db = (n: Name) => w.users[n].client;
const share = (by: Name, to: Name, access: unknown, site = w.a.privateSite) => setShare(db(by), as(by), site, w.users[to].id, access);
const sees = async (n: Name) => must(await db(n).from("sites").select("id").eq("id", w.a.privateSite), "sites").length === 1;
const token = async () => versionToken((await loadSiteBundle(w.admin, w.a.privateSite, { includeResearch: false }))!);
const edit = async (n: Name, purchase: number) => saveEdit(db(n), as(n), w.a.privateSite, await token(), "costs", { inputs: { purchase } });

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
}, 120_000);
afterAll(() => destroyWorld(w), 60_000);

describe("sharing", () => {
  it("only an Admin with 2FA or the creator shares; a Viewer never gets edit", async () => {
    expect(await share("aAnalyst2", "aAnalyst2", "edit")).toEqual({ ok: false, error: "Site not found." });
    expect(await share("aAnalyst2", "aViewer", "view", w.a.sharedSite)).toEqual({ ok: false, error: CANT_SHARE });
    expect((await db("aAnalyst2").from("site_shares").insert({ org_id: w.orgA, site_id: w.a.sharedSite, user_id: w.users.aAnalyst1.id, access: "edit" })).error?.code).toBe("42501");
    expect((await share("bAdmin", "bAnalyst", "view")).ok).toBe(false);
    expect((await setShare(await signInFresh(w.users.aAdmin), as("aAdmin"), w.a.privateSite, w.users.aViewer.id, "view")).ok).toBe(false);
    expect((await share("aAnalyst1", "bAnalyst", "view")).ok).toBe(false);
    expect(await share("aAnalyst1", "aViewer", "edit")).toEqual({ ok: false, error: VIEWER_ONLY_VIEW });
    expect(await sees("aViewer")).toBe(false);
  });

  it("view reads and changes nothing; edit saves; removing it takes the site away", async () => {
    expect(await share("aAnalyst1", "aAnalyst2", "view")).toEqual({ ok: true });
    expect(await sees("aAnalyst2")).toBe(true);
    expect(await edit("aAnalyst2", 2_100_000)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(must(await db("aAnalyst2").from("sites").update({ name: "x" }).eq("id", w.a.privateSite).select("id"), "blocked")).toHaveLength(0);

    expect(await share("aAdmin", "aAnalyst2", "edit")).toEqual({ ok: true });
    expect(await edit("aAnalyst2", 2_150_000)).toEqual({ ok: true });
    expect(must(await db("aAnalyst2").from("sites").delete().eq("id", w.a.privateSite).select("id"), "no delete")).toHaveLength(0);
    const list = await loadPipeline(db("aAnalyst2"), w.admin, { orgId: w.orgA, role: "analyst", userId: w.users.aAnalyst2.id }, { stage: "active", sort: "stage", dir: "desc" });
    expect(list.rows.find((r) => r.id === w.a.privateSite)?.createdBy).toBe("aAnalyst1");

    expect(await share("aAnalyst1", "aAnalyst2", null)).toEqual({ ok: true });
    expect(await sees("aAnalyst2")).toBe(false);
    expect(await edit("aAnalyst2", 2_200_000)).toEqual({ ok: false, error: NOT_FOUND });
    const log = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("org_id", w.orgA).eq("entity", "site_shares").contains("detail", { site_id: w.a.privateSite }).order("created_at"), "audit");
    expect(log.map((l) => [l.action, l.user_id, (l.detail as { access: string }).access])).toEqual([
      ["create", w.users.aAnalyst1.id, "view"],
      ["update", w.users.aAdmin.id, "edit"],
      ["delete", w.users.aAnalyst1.id, "edit"],
    ]);
  });

  it("stored files follow edit access, not view", async () => {
    const id = crypto.randomUUID();
    const path = `${w.orgA}/${w.a.privateSite}/${id}.pdf`;
    must(await w.admin.storage.from("site-documents").upload(path, new Blob(["%PDF-1.4"], { type: "application/pdf" })), "file");
    must(await w.admin.from("site_documents").insert({ id, org_id: w.orgA, site_id: w.a.privateSite, kind: "certificate", storage_path: path, mime_type: "application/pdf", size_bytes: 8, status: "stored", uploaded_by: w.users.aAnalyst1.id }).select("id"), "row");
    const reads = async (n: Name) => (await db(n).storage.from("site-documents").download(path)).error === null;
    await share("aAnalyst1", "aAnalyst2", "view");
    expect([await reads("aAnalyst1"), await reads("aAnalyst2")]).toEqual([true, false]);
    await share("aAnalyst1", "aAnalyst2", "edit");
    expect(await reads("aAnalyst2")).toBe(true);
    expect((await openDocument(db("aAnalyst2"), as("aAnalyst2"), w.a.privateSite, id)).ok).toBe(true);

    // Archived: opened, not deleted.
    expect((await moveStage(db("aAnalyst2"), as("aAnalyst2"), w.a.privateSite, await token(), "not_proceeding", new Date(), "Sold")).ok).toBe(true);
    expect((await openDocument(db("aAdmin"), as("aAdmin"), w.a.privateSite, id)).ok).toBe(true);
    expect(await deleteDocument(db("aAdmin"), as("aAdmin"), w.a.privateSite, id)).toEqual({ ok: false, error: ARCHIVED });
  });

  it("archived: no edits or paid calls for anyone, until it's restored", async () => {
    expect(await edit("aAdmin", 2_300_000)).toEqual({ ok: false, error: ARCHIVED });
    expect(await edit("aAnalyst1", 2_300_000)).toEqual({ ok: false, error: ARCHIVED });
    expect(await startResearch(db("aAdmin"), w.admin, as("aAdmin"), w.a.privateSite)).toEqual({ ok: false, error: ARCHIVED });
    expect((await moveStage(db("aAnalyst1"), as("aAnalyst1"), w.a.privateSite, await token(), "screening")).ok).toBe(true);
    expect(await edit("aAnalyst1", 2_300_000)).toEqual({ ok: true });
  });

  it("a member with no name goes by the start of their email", async () => {
    ok(await w.admin.from("memberships").update({ display_name: null }).eq("user_id", w.users.aAnalyst2.id), "no name");
    const m = (await loadMembers(db("aViewer"), w.admin, w.orgA))!.find((x) => x.id === w.users.aAnalyst2.id);
    expect(m?.name).toBe(w.users.aAnalyst2.email.split("@")[0]);
  });
});

describe("password reset", () => {
  it("a reset link's session can set a password, and an Admin's still has no access until 2FA", async () => {
    const link = must(await w.admin.auth.admin.generateLink({ type: "recovery", email: w.users.aAdmin.email }), "link");
    const c = anonClient();
    must(await c.auth.verifyOtp({ token_hash: link.properties!.hashed_token, type: "recovery" }), "verify");
    const claims = (await c.auth.getClaims()).data!.claims;
    expect(cameFromLink(claims.amr), JSON.stringify(claims.amr)).toBe(true);
    expect(claims.aal).toBe("aal1");
    expect(must(await c.from("sites").select("id"), "sites")).toHaveLength(0);
    expect((await c.auth.updateUser({ password: "a new long password 1" })).error?.code).toBe("insufficient_aal");
    const again = await anonClient().auth.verifyOtp({ token_hash: link.properties!.hashed_token, type: "recovery" });
    expect(again.error).not.toBeNull();
    expect(cameFromLink((await db("aViewer").auth.getClaims()).data!.claims.amr)).toBe(false);
  });

  it("a failed send is kept for Admins, and cleared by the next that works", async () => {
    const user = async () => must(await w.admin.auth.admin.getUserById(w.users.aViewer.id), "user").user!;
    const f = { at: new Date().toISOString(), why: "Not sent" };
    await recordResetFailure(w.admin, await user(), f);
    expect(readResetFailure((await user()).app_metadata)).toEqual(f);
    await recordResetFailure(w.admin, await user(), null);
    expect(readResetFailure((await user()).app_metadata)).toBeNull();
  });
});
