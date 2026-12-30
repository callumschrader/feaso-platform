/**
 * Documents on a site (Package C1), against STAGING with a replayed Claude:
 * checking uploads, opening, reading within the budget, review and apply,
 * who may do what, and removing files. Raw storage access: storage.test.ts.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROKEN } from "@/lib/documents/pdf";
import { CERTIFICATE_ANSWER, CONTRACT_ANSWER } from "@/lib/documents/test-documents";
import { replayFetch } from "@/lib/planning/test-fetch";
import { deleteSite, FILES_LEFT, listSitesForAdmin } from "@/lib/sites/delete";
import { oldFiles } from "@/lib/sites/document-files";
import { reviewOf, startingDecisions, type StepDocument } from "@/lib/sites/document-review";
import { applyReview, CONFIRM_PROPERTY, deleteDocument, executeRead, finishUpload, NO_FILE, openDocument, READING, startRead, startUpload, undoReview } from "@/lib/sites/document-run";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { CONFLICT, NOT_ALLOWED, NOT_FOUND, type Actor } from "@/lib/sites/save";
import { currencyOf } from "@/lib/sites/staleness";
import { blankPdf, count, replay, seedReadDocument, upload } from "./document-fixtures";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string;
let doc: string;
let run: string;
const actor = (u: TestUser, role: Actor["role"], org = w.orgA): Actor => ({ userId: u.id, orgId: org, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const row = async (id: string) => must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>;
const docRow = async (id: string) => (await w.admin.from("site_documents").select("*").eq("id", id).maybeSingle()).data as Record<string, unknown> | null;
const runRow = async (id: string) => must(await w.admin.from("research_runs").select("*").eq("id", id).single(), "run") as Record<string, unknown> & { step_document: StepDocument | null };
const usage = async (runId: string) => must(await w.admin.from("api_usage").select("kind, status, reserved_aud, cost_aud").eq("run_id", runId), "usage") as Record<string, unknown>[];
const token = async (id: string) => versionToken((await loadSiteBundle(db(), id, { includeResearch: false }))!);
const inFolder = async (id: string) => (await w.admin.storage.from("site-documents").list(`${w.orgA}/${id}`)).data!.length;
const newSite = async (name: string) => {
  const r = await createShared(db(), me(), { name, address: "43 Prince Edward Avenue, Earlwood" });
  if (!r.ok) throw new Error(r.error);
  return r.siteId;
};
/** What the review screen would send, with every difference decided the same way. */
const request = async (id: string, runId: string, differences = true, propertyConfirmed = false) => {
  const items = reviewOf((await loadSiteBundle(db(), id, { includeResearch: true }))!, (await runRow(runId)).step_document!.output!).items;
  const decisions = { ...startingDecisions(items), ...Object.fromEntries(items.filter((i) => i.group === "differs").map((i) => [i.id, { accept: differences }])) };
  return { decisions, propertyConfirmed };
};
const others = (): [TestUser, Actor["role"]][] => [
  [w.users.aAnalyst2, "analyst"],
  [w.users.aViewer, "viewer"],
];

beforeAll(async () => {
  w = await createWorld();
  site = await newSite("Documents");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("uploading", () => {
  it("a good PDF is checked, counted and stored without its file name", async () => {
    const u = await upload(db(), me(), site, await blankPdf(6));
    expect(u).toMatchObject({ ok: true, pages: 6 });
    doc = u.documentId!;
    expect(await docRow(doc)).toMatchObject({ status: "stored", page_count: 6, kind: "certificate", sha256: expect.stringMatching(/^[0-9a-f]{64}$/), uploaded_by: w.users.aAnalyst1.id });
  });

  it("a wrong, broken, repeated or missing file is refused and leaves nothing behind", async () => {
    const before = await inFolder(site);
    const text = new TextEncoder().encode("<script>not a pdf</script>");
    const cases: [Uint8Array, string | RegExp][] = [
      [text, /isn't a PDF/],
      [new TextEncoder().encode("%PDF-1.4 broken"), BROKEN],
      [await w.admin.storage.from("site-documents").download((await docRow(doc))!.storage_path as string).then(async (f) => new Uint8Array(await f.data!.arrayBuffer())), /already on the site/],
    ];
    for (const [bytes, error] of cases) {
      const u = await upload(db(), me(), site, bytes);
      expect(u.ok).toBe(false);
      expect((u as { error: string }).error).toMatch(error);
      expect(await docRow(u.documentId!)).toBeNull();
    }
    const s = await startUpload(db(), me(), site, { kind: "plan", mime: "image/png", size: 10 });
    expect(await finishUpload(db(), me(), site, (s as { documentId: string }).documentId)).toMatchObject({ ok: false });
    expect(await inFolder(site)).toBe(before);
    for (const bad of [{ kind: "plan", mime: "text/html", size: 10 }, { kind: "photo", mime: "image/png", size: 10 }, { kind: "plan", mime: "image/png", size: 8 * 1048576 }]) expect((await startUpload(db(), me(), site, bad)).ok).toBe(false);
  });

  it("nobody else may upload, open, read or delete", async () => {
    for (const [u, role] of others()) {
      for (const as of [role, "admin"] as const) {
        const a = actor(u, as);
        expect((await startUpload(u.client, a, site, { kind: "plan", mime: "image/png", size: 10 })).ok).toBe(false);
        expect((await openDocument(u.client, a, site, doc)).ok).toBe(false);
        expect((await startRead(u.client, w.admin, count, a, site, doc, "")).ok).toBe(false);
        expect((await deleteDocument(u.client, a, site, doc)).ok).toBe(false);
      }
    }
    expect(await openDocument(w.users.bAdmin.client, actor(w.users.bAdmin, "admin", w.orgB), site, doc)).toEqual({ ok: false, error: NOT_FOUND });
    expect(await openDocument(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, doc)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await inFolder(site)).toBe(1);
  });

  it("opening gives a working link and is in the audit log, for the owner and an Admin", async () => {
    for (const [u, role] of [[w.users.aAnalyst1, "analyst"], [w.users.aAdmin, "admin"]] as const) {
      const r = await openDocument(u.client, actor(u, role), site, doc);
      expect(r.ok && (await fetch(r.url)).status).toBe(200);
    }
    const log = must(await w.admin.from("audit_log").select("user_id, action").eq("entity_id", doc).eq("action", "export"), "audit") as { user_id: string }[];
    // A forged attempt that storage refused may be recorded too: the record comes before the link.
    expect(log.map((l) => l.user_id)).toEqual(expect.arrayContaining([w.users.aAnalyst1.id, w.users.aAdmin.id]));
  });
});

describe("reading", () => {
  it("a spent budget refuses before any call; the run says so", async () => {
    ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 0 }).eq("id", w.orgA), "cap");
    const r = await startRead(db(), w.admin, count, me(), site, doc, "");
    ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 100 }).eq("id", w.orgA), "cap back");
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).not.toMatch(/\$/); // No figures for Analysts.
    expect(must(await w.admin.from("research_runs").select("status").eq("document_id", doc), "runs")).toEqual([{ status: "failed" }]);
    expect((await startRead(db(), w.admin, count, me(), site, doc, "9")).ok).toBe(false);
  });

  it("a failed call releases the money and leaves the document to read again", async () => {
    const r = await startRead(db(), w.admin, count, me(), site, doc, "1-2");
    if (!r.ok) throw new Error(r.error);
    expect(await startRead(db(), w.admin, count, me(), site, doc, "")).toEqual({ ok: false, error: READING });
    expect(await executeRead(db(), w.admin, replay(), me(), site, r.runId, r.usageId)).toBe("failed");
    expect(await runRow(r.runId)).toMatchObject({ status: "failed", step_document: null, inputs: { pages: [1, 2] } });
    expect((await usage(r.runId))[0].status).not.toBe("reserved");
  });

  it("a read settles at its real cost, keeps costs out of the run, and changes nothing on the site", async () => {
    const before = await row(site);
    const r = await startRead(db(), w.admin, count, me(), site, doc, "");
    if (!r.ok) throw new Error(r.error);
    run = r.runId;
    expect(await executeRead(db(), w.admin, replay(CERTIFICATE_ANSWER), me(), site, run, r.usageId)).toBe("ok");
    const [u] = await usage(run);
    expect(u).toMatchObject({ kind: "document", status: "settled" });
    expect(Number(u.cost_aud)).toBeGreaterThan(0);
    expect(Number(u.cost_aud)).toBeLessThan(Number(u.reserved_aud));
    const saved = await runRow(run);
    expect(saved).toMatchObject({ status: "ok", kind: "document", document_id: doc, run_by: w.users.aAnalyst1.id, step_claude: null });
    expect(saved.step_document!.review).toBeNull();
    expect(saved.cost_aud).toBe(0);
    expect(JSON.stringify(saved.step_document)).not.toMatch(/token|cost|aud"/i);
    expect(await row(site)).toEqual(before);
    // The Sites list counts the findings.
    expect((await currencyOf(w.admin, [site])).get(site)).toEqual({ results: true, list: true });
  });

  it("an Analyst on the shared site sees the findings; a Viewer and the other organisation don't", async () => {
    const sees = async (u: TestUser) => (await u.client.from("research_runs").select("step_document").eq("id", run)).data?.length ?? 0;
    expect([await sees(w.users.aAnalyst2), await sees(w.users.aViewer), await sees(w.users.bAdmin)]).toEqual([1, 0, 0]);
  });
});

describe("review and apply", () => {
  it("refused: other people, an older page, a decision sent for nothing", async () => {
    const before = await row(site);
    const q = await request(site, run);
    for (const [u, role] of others()) {
      const t = versionToken((await loadSiteBundle(u.client, site, { includeResearch: false }))!);
      expect(await applyReview(u.client, actor(u, role), site, t, run, q)).toEqual({ ok: false, error: NOT_ALLOWED });
      expect((await applyReview(u.client, actor(u, "admin"), site, t, run, q)).ok).toBe(false);
    }
    expect(await applyReview(db(), me(), site, "old", run, q)).toEqual({ ok: false, error: CONFLICT });
    expect(await applyReview(db(), me(), site, await token(site), run, { decisions: {} })).toEqual({ ok: false, error: "Accept or reject a finding first." });
    expect(await row(site)).toEqual(before);
  });

  it("one row saves at once with its figures, and Undo puts the site back (D1)", async () => {
    const before = await row(site);
    const all = (await request(site, run)) as { decisions: Record<string, unknown> };
    const one = { decisions: { "value:zone": all.decisions["value:zone"] } };
    expect(await applyReview(db(), me(), site, await token(site), run, one)).toEqual({ ok: true });
    expect((await row(site)).zone).toBe("R2 Low Density Residential");
    const review = (await runRow(run)).step_document!.review as { left: number; items: { id: string; figures: { before: unknown; after: unknown } }[] };
    expect(review.items.map((i) => i.id)).toEqual(["value:zone"]);
    expect(review.items[0].figures).toEqual({ before: expect.any(Object), after: expect.any(Object) });
    expect(review.left).toBe(Object.keys(all.decisions).length - 1);
    expect((await currencyOf(w.admin, [site])).get(site)).toEqual({ results: true, list: true });
    // Only the site's editors may undo, and only from the current page.
    for (const [u, role] of others()) {
      const t = versionToken((await loadSiteBundle(u.client, site, { includeResearch: false }))!);
      expect(await undoReview(u.client, actor(u, role), site, t, run, "value:zone")).toEqual({ ok: false, error: NOT_ALLOWED });
    }
    expect(await undoReview(db(), me(), site, "old", run, "value:zone")).toEqual({ ok: false, error: CONFLICT });
    expect(await undoReview(db(), me(), site, await token(site), run, "value:zone")).toEqual({ ok: true });
    const after = await row(site);
    expect([after.zone, (after.field_meta as { zone?: unknown }).zone]).toEqual([before.zone, (before.field_meta as { zone?: unknown }).zone]);
    expect((await runRow(run)).step_document!.review).toMatchObject({ items: [], left: Object.keys(all.decisions).length });
  });

  it("applies once, confirmed and sourced, and recalculates", async () => {
    expect(await applyReview(db(), me(), site, await token(site), run, await request(site, run))).toEqual({ ok: true });
    expect(await row(site)).toMatchObject({
      zone: "R2 Low Density Residential",
      permissibility: "Permitted",
      lot_dp: "Lot 12 DP 34567",
      field_meta: { zone: { accepted: true, authority: "s10.7", source: expect.stringContaining("s10.7 certificate") } },
      checks: { "Flood planning area": { s: "Needs review" }, "Bushfire prone land": { s: "Clear / complies" } },
    });
    expect((await runRow(run)).step_document!.review).toMatchObject({ by: w.users.aAnalyst1.id });
    expect((await currencyOf(w.admin, [site])).get(site)).toEqual({ results: true, list: true });
    expect(await applyReview(db(), me(), site, await token(site), run, { decisions: { "value:zone": { accept: true } } })).toMatchObject({ ok: false, error: expect.stringContaining("already") });
  });

  it("a planning lookup afterwards doesn't replace what the certificate said", async () => {
    const l = await runPlanningLookup(db(), me(), site, replayFetch(["earlwood"]), { backoffMs: 0, attempts: 1 });
    expect(l.ok).toBe(true);
    const s = await row(site);
    expect(s).toMatchObject({ zone: "R2 Low Density Residential", lot_dp: "Lot 12 DP 34567", checks: { "Flood planning area": { s: "Needs review" } } });
    expect((s.field_meta as { zone: { authority: string } }).zone.authority).toBe("s10.7");
  });

  it("another property's document is blocked until someone confirms it", async () => {
    const other = await newSite("Other lot");
    ok(await w.admin.from("sites").update({ lot_dp: "Lot 9 DP 999" }).eq("id", other), "lot");
    const r = await seedReadDocument(w, other, CONTRACT_ANSWER);
    expect(await applyReview(db(), me(), other, await token(other), r, await request(other, r))).toEqual({ ok: false, error: CONFIRM_PROPERTY });
    expect((await row(other)).lot_dp).toBe("Lot 9 DP 999");
    expect(await applyReview(db(), me(), other, await token(other), r, await request(other, r, true, true))).toEqual({ ok: true });
  });
});

describe("removing files", () => {
  it("delete file, keep findings", async () => {
    expect(await deleteDocument(db(), me(), site, doc)).toEqual({ ok: true });
    expect(await inFolder(site)).toBe(0);
    expect(await docRow(doc)).toMatchObject({ status: "deleted", file_deleted_by: w.users.aAnalyst1.id });
    expect((await runRow(run)).step_document!.output).not.toBeNull();
    expect((await row(site)).zone).toBe("R2 Low Density Residential");
    expect(await openDocument(db(), me(), site, doc)).toEqual({ ok: false, error: NO_FILE });
    expect((await startRead(db(), w.admin, count, me(), site, doc, "")).ok).toBe(false);
  });

  it("files are offered for removal after 90 days Not proceeding, not before", async () => {
    const id = await newSite("Archived with a file");
    await upload(db(), me(), id, await blankPdf(1, 400));
    const admin = w.users.aAdmin;
    const closed = async (days: number) => {
      const at = new Date(Date.now() - days * 86_400_000).toISOString();
      ok(await w.admin.from("sites").update({ status: "not_proceeding", not_proceeding: { reason: "Sold elsewhere", from: "full", by: null, at } }).eq("id", id), "archive");
      return (await oldFiles(admin.client, w.orgA))!.find((o) => o.siteId === id);
    };
    expect(await closed(89)).toBeUndefined();
    expect(await closed(91)).toMatchObject({ files: 1, name: "Archived with a file" });
    expect(await inFolder(id)).toBe(1);
  });

  it("deleting a site deletes its files first; if they can't go, the site stays", async () => {
    const id = await newSite("Doomed with a file");
    await upload(db(), me(), id, await blankPdf(1, 500));
    const admin = w.users.aAdmin;
    expect((await listSitesForAdmin(admin.client, w.orgA))!.find((r) => r.id === id)!.counts.files).toBe(1);
    // Storage that refuses to delete.
    const broken = new Proxy(admin.client, {
      get(t, k) {
        if (k !== "storage") return typeof t[k as keyof SupabaseClient] === "function" ? (t[k as keyof SupabaseClient] as unknown as (...a: unknown[]) => unknown).bind(t) : t[k as keyof SupabaseClient];
        return { from: (b: string) => ({ list: (...a: [string]) => t.storage.from(b).list(...a), remove: async () => ({ data: null, error: new Error("down") }) }) };
      },
    });
    expect(await deleteSite(broken, actor(admin, "admin"), id)).toEqual({ ok: false, error: FILES_LEFT });
    expect((await row(id)).name).toBe("Doomed with a file");
    expect(await inFolder(id)).toBe(1);
    expect(await deleteSite(admin.client, actor(admin, "admin"), id)).toEqual({ ok: true });
    expect(await inFolder(id)).toBe(0);
    expect(must(await w.admin.from("site_documents").select("id").eq("site_id", id), "rows")).toEqual([]);
  });
});
