/** Feedback on STAGING: who can send, read and answer it, its screenshots, and the audit log. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decide, deleteMine, FEEDBACK_CONFLICT, finishScreenshot, loadFeedback, loadMine, markSeen, newestReply, openScreenshot, PICKED_UP, removeScreenshot, sendFeedback, startScreenshot, unreadReplies, countNew } from "@/lib/feedback/feedback-run";
import { FEEDBACK_BUCKET, parseFilters } from "@/lib/feedback/feedback";
import { loadSupportEmail, saveSupportEmail } from "@/lib/feedback/support";
import { createWorld, destroyWorld, must, signInFresh, type World } from "./fixtures";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const NONE = parseFilters({});
let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await destroyWorld(w);
});

type Who = keyof World["users"];
const db = (u: Who) => w.users[u].client;
const actor = (u: Who) => ({ orgId: u.startsWith("b") ? w.orgB : w.orgA, userId: w.users[u].id });
const form = (o: Record<string, unknown> = {}) => ({ type: "bug", importance: "blocks", description: "It broke", page: "/precedents", version: "abc1234 · engine 1.2.0", screen: "Screen 1 × 1, window 1 × 1", ...o });
async function send(u: Who, o: Record<string, unknown> = {}): Promise<string> {
  const r = await sendFeedback(db(u), actor(u), form(o), UA);
  if (!r.ok) throw new Error(r.error);
  return r.id;
}
const row = async (id: string) => must(await w.admin.from("feedback").select("*").eq("id", id).single(), "row") as Record<string, unknown>;
async function shoot(u: Who, id: string, body: Uint8Array<ArrayBuffer> = PNG) {
  const start = await startScreenshot(db(u), id, { mime: "image/png", size: body.length });
  if (!start.ok) return start;
  await fetch(start.url, { method: "PUT", headers: { "content-type": "image/png" }, body });
  return finishScreenshot(db(u), id);
}
const logged = async (id: string) => (must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "feedback").eq("entity_id", id).order("created_at"), "audit") as { action: string; user_id: string; detail: Record<string, unknown> }[]);

describe("sending", () => {
  it("every role can; the site's name and stage come from the database", async () => {
    for (const u of ["aAdmin", "aAnalyst1", "aViewer"] as const) {
      const id = await send(u, { page: `/sites/${w.a.sharedSite}/quick?q=typed#q-zone` });
      const site = must(await w.admin.from("sites").select("name, status").eq("id", w.a.sharedSite).single(), "site");
      expect(await row(id), u).toMatchObject({ created_by: w.users[u].id, org_id: w.orgA, status: "new", reply: null, page: `/sites/${w.a.sharedSite}/quick#q-zone`, step: "Quick screen", site_id: w.a.sharedSite, site_name: site.name, stage: site.status, browser: "Chrome 143, Windows" });
    }
  });
  it("a site the sender can't read is left off, and can't be named directly", async () => {
    const id = await send("aViewer", { page: `/sites/${w.a.privateSite}` });
    expect(await row(id)).toMatchObject({ site_id: null, site_name: null, stage: null });
    const raw = { org_id: w.orgA, type: "bug", importance: "nice", description: "x", page: "/" };
    expect((await db("aViewer").from("feedback").insert({ ...raw, site_id: w.a.privateSite })).error).not.toBeNull();
    for (const forged of [{ created_by: w.users.aAdmin.id }, { status: "done" }, { reply: "hi" }, { site_name: "x" }, { created_at: "2020-01-01" }, { page: "/a?b=c" }]) {
      expect((await db("aViewer").from("feedback").insert({ ...raw, ...forged })).error, JSON.stringify(forged)).not.toBeNull();
    }
    expect((await db("bAnalyst").from("feedback").insert(raw)).error).not.toBeNull();
    expect((await (await signInFresh(w.users.aAdmin)).from("feedback").insert(raw)).error, "Admin without 2FA").not.toBeNull();
  });
});

describe("reading and answering", () => {
  it("senders see their own; Admins with 2FA see all of their organisation's", async () => {
    const id = await send("aAnalyst1");
    const sees = async (c: ReturnType<typeof db>) => must(await c.from("feedback").select("id").eq("id", id), "read").length;
    expect([await sees(db("aAnalyst1")), await sees(db("aAdmin"))]).toEqual([1, 1]);
    for (const u of ["aAnalyst2", "aViewer", "bAdmin", "bAnalyst"] as const) expect(await sees(db(u)), u).toBe(0);
    expect(await sees(await signInFresh(w.users.aAdmin)), "Admin without 2FA").toBe(0);
    expect((await loadMine(db("aAdmin"), actor("aAdmin")))!.map((r) => r.id)).not.toContain(id);
  });

  it("only an Admin answers, and nobody rewrites what was sent", async () => {
    const id = await send("aAnalyst1");
    for (const u of ["aAnalyst1", "aAnalyst2", "aViewer", "bAdmin"] as const) expect((await db(u).from("feedback").update({ status: "done" }).eq("id", id).select("id")).data ?? [], u).toHaveLength(0);
    for (const change of [{ description: "x" }, { reply_by: w.users.aViewer.id }, { reply_seen_at: null }, { created_by: w.users.aAdmin.id }]) expect((await db("aAdmin").from("feedback").update(change).eq("id", id)).error).not.toBeNull();
    const seen = (await row(id)).updated_at as string;
    expect(await decide(db("aAdmin"), id, { status: "accepted", reply: "On it" }, seen)).toEqual({ ok: true });
    expect(await row(id)).toMatchObject({ status: "accepted", status_by: w.users.aAdmin.id, reply: "On it", reply_by: w.users.aAdmin.id, reply_seen_at: null });
    expect(await decide(db("aAdmin"), id, { status: "done", reply: "" }, seen)).toEqual({ ok: false, error: FEEDBACK_CONFLICT });
  });

  it("the badge: a reply is unread until its sender opens it; an edited one is unread again; a status alone isn't", async () => {
    const me = actor("aAnalyst2");
    const id = await send("aAnalyst2");
    const now = async () => (await row(id)).updated_at as string;
    const unread = () => unreadReplies(db("aAnalyst2"), me);
    await decide(db("aAdmin"), id, { status: "accepted", reply: "" }, await now());
    expect(await unread()).toBe(0);
    await decide(db("aAdmin"), id, { status: "accepted", reply: "One" }, await now());
    expect(await unread()).toBe(1);
    // A page loaded before the reply doesn't read it.
    await markSeen(db("aAnalyst2"), me, "2026-01-01T00:00:00Z");
    expect(await unread()).toBe(1);
    const before = await now();
    const shown = newestReply((await loadMine(db("aAnalyst2"), me))!)!;
    await markSeen(db("aAnalyst2"), me, shown);
    expect(await unread()).toBe(0);
    expect(await now(), "reading it doesn't refuse an Admin's open form").toBe(before);
    await decide(db("aAdmin"), id, { status: "accepted", reply: "Two" }, before);
    expect(await unread()).toBe(1);
  });

  it("filters: status, type, importance, person and Sydney dates; the count is of New items", async () => {
    const id = await send("aViewer", { type: "idea", importance: "nice" });
    const ids = async (f: Record<string, string>) => (await loadFeedback(db("aAdmin"), w.orgA, parseFilters(f)))!.rows.map((r) => r.id);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    expect(await ids({ status: "new", type: "idea", importance: "nice", user: w.users.aViewer.id, from: today, to: today })).toEqual([id]);
    const others: Record<string, string>[] = [{ status: "done" }, { type: "bug" }, { importance: "blocks" }, { user: w.users.aAdmin.id }, { to: "2026-01-01" }, { from: "2099-01-01" }];
    for (const f of others) expect(await ids(f), JSON.stringify(f)).not.toContain(id);
    const all = (await loadFeedback(db("aAdmin"), w.orgA, NONE))!;
    expect(await countNew(db("aAdmin"), w.orgA)).toBe(all.rows.filter((r) => r.status === "new").length);
  });
});

describe("screenshots", () => {
  const opens = async (c: ReturnType<typeof db>, p: string) => !!(await c.storage.from(FEEDBACK_BUCKET).download(p)).data;

  it("the sender uploads one; only they and Admins with 2FA open it, and opening is recorded", async () => {
    const id = await send("aViewer");
    expect(await startScreenshot(db("aAnalyst1"), id, { mime: "image/png", size: 5 })).toMatchObject({ ok: false });
    expect(await shoot("aViewer", id)).toEqual({ ok: true });
    const path = (await row(id)).screenshot_path as string;
    expect([await opens(db("aViewer"), path), await opens(db("aAdmin"), path)]).toEqual([true, true]);
    for (const u of ["aAnalyst1", "aAnalyst2", "bAdmin", "bAnalyst"] as const) expect(await opens(db(u), path), u).toBe(false);
    expect(await opens(await signInFresh(w.users.aAdmin), path), "Admin without 2FA").toBe(false);
    expect((await fetch(w.admin.storage.from(FEEDBACK_BUCKET).getPublicUrl(path).data.publicUrl)).ok).toBe(false);
    const link = await openScreenshot(db("aAdmin"), actor("aAdmin"), id);
    expect(link.ok && (await fetch(link.url)).status).toBe(200);
    expect(await openScreenshot(db("aAnalyst1"), actor("aAnalyst1"), id)).toMatchObject({ ok: false });
    expect((await logged(id)).filter((l) => l.action === "export")).toMatchObject([{ user_id: w.users.aAdmin.id, detail: { event: "open_screenshot" } }]);
  });

  it("a file that isn't what it says is removed, the text is kept, and another try works", async () => {
    const id = await send("aAnalyst1");
    expect(await shoot("aAnalyst1", id, new TextEncoder().encode("not an image"))).toMatchObject({ ok: false });
    expect(await row(id)).toMatchObject({ description: "It broke", screenshot_state: null, screenshot_path: null });
    expect(await shoot("aAnalyst1", id)).toEqual({ ok: true });
  });

  it("an Admin removes one; the feedback stays", async () => {
    const id = await send("aAnalyst1");
    await shoot("aAnalyst1", id);
    const path = (await row(id)).screenshot_path as string;
    expect(await removeScreenshot(db("aAnalyst2"), id)).toMatchObject({ ok: false });
    expect(await removeScreenshot(db("aAdmin"), id)).toEqual({ ok: true });
    expect(await row(id)).toMatchObject({ screenshot_state: "removed", screenshot_path: null });
    expect((await w.admin.storage.from(FEEDBACK_BUCKET).download(path)).data).toBeNull();
  });
});

describe("deleting and the audit log", () => {
  it("the sender deletes theirs while it's New, with its screenshot; not after", async () => {
    const id = await send("aViewer", { description: "Private words" });
    await shoot("aViewer", id);
    const path = (await row(id)).screenshot_path as string;
    expect(await deleteMine(db("aAdmin"), actor("aAdmin"), id)).toMatchObject({ ok: false });
    expect(await deleteMine(db("aViewer"), actor("aViewer"), id)).toEqual({ ok: true });
    expect((await w.admin.storage.from(FEEDBACK_BUCKET).download(path)).data).toBeNull();
    const log = await logged(id);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["create", "update", "delete"]));
    expect(JSON.stringify(log)).not.toContain("Private words");

    const kept = await send("aViewer");
    await decide(db("aAdmin"), kept, { status: "accepted", reply: "" }, (await row(kept)).updated_at as string);
    expect(await deleteMine(db("aViewer"), actor("aViewer"), kept)).toEqual({ ok: false, error: PICKED_UP });
    expect((await db("aViewer").from("feedback").delete().eq("id", kept).select("id")).data).toHaveLength(0);
  });

  it("outlives its site, keeping the name", async () => {
    const site = randomUUID();
    must(await w.admin.from("sites").insert({ id: site, org_id: w.orgA, created_by: w.users.aAnalyst1.id, name: "Short-lived", visibility: "organisation" }).select("id"), "site");
    const id = await send("aAnalyst1", { page: `/sites/${site}/quick` });
    must(await w.admin.from("sites").delete().eq("id", site).select("id"), "delete");
    expect(await row(id)).toMatchObject({ site_id: null, site_name: "Short-lived" });
  });
});

describe("the contact on the sign-in pages", () => {
  it("only an Admin with 2FA sets it, an old page is refused, and blank clears it", async () => {
    const seen = async () => must(await w.admin.from("organisations").select("updated_at, support_email").eq("id", w.orgA).single(), "org") as { updated_at: string; support_email: string | null };
    const first = (await seen()).updated_at;
    for (const c of [db("aAnalyst1"), db("aViewer"), db("bAdmin"), await signInFresh(w.users.aAdmin)]) expect(await saveSupportEmail(c, w.orgA, "x@example.com", first)).toMatchObject({ ok: false });
    expect(await saveSupportEmail(db("aAdmin"), w.orgA, "help@example.com", first)).toEqual({ ok: true, value: "help@example.com" });
    expect((await seen()).support_email).toBe("help@example.com");
    // JAC Projects' own comes first once it is set.
    expect(await loadSupportEmail(w.admin)).toContain("@");
    expect(await saveSupportEmail(db("aAdmin"), w.orgA, "", first)).toMatchObject({ ok: false });
    expect(await saveSupportEmail(db("aAdmin"), w.orgA, "", (await seen()).updated_at)).toEqual({ ok: true, value: null });
    expect((await seen()).support_email).toBeNull();
  });
});
