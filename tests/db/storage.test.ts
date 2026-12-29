/**
 * The private bucket site-documents on the real Supabase storage service
 * (Package C1, STAGING): upload by one-time link, the 60-second open link,
 * access by role, and deleting. The app's own functions are tested in
 * documents.test.ts.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorld, destroyWorld, must, ok, signInFresh, type World } from "./fixtures";

const BUCKET = "site-documents";
const PDF = new TextEncoder().encode("%PDF-1.4\n% storage test\n%%EOF");
let w: World;
let path: string;
let id: string;

beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await destroyWorld(w);
});

async function row(db: SupabaseClient, by: string, site: string, org = w.orgA) {
  const doc = randomUUID();
  const p = `${org}/${site}/${doc}.pdf`;
  const r = await db.from("site_documents").insert({ id: doc, org_id: org, site_id: site, uploaded_by: by, kind: "certificate", mime_type: "application/pdf", size_bytes: PDF.length, storage_path: p });
  return { id: doc, path: p, error: r.error };
}
const opens = async (db: SupabaseClient, p: string) => {
  const signed = await db.storage.from(BUCKET).createSignedUrl(p, 60);
  const direct = await db.storage.from(BUCKET).download(p);
  return { signed: !!signed.data?.signedUrl, direct: !!direct.data };
};

describe("uploading", () => {
  it("the owner uploads through a one-time link, once its row exists", async () => {
    const me = w.users.aAnalyst1;
    const early = await me.client.storage.from(BUCKET).createSignedUploadUrl(`${w.orgA}/${w.a.sharedSite}/${randomUUID()}.pdf`);
    expect(early.error).not.toBeNull();
    const r = await row(me.client, me.id, w.a.sharedSite);
    expect(r.error).toBeNull();
    ({ id, path } = r);
    const link = must(await me.client.storage.from(BUCKET).createSignedUploadUrl(path), "upload link");
    // As the browser does it: a plain PUT, no session.
    const put = await fetch(link.signedUrl, { method: "PUT", headers: { "content-type": "application/pdf" }, body: PDF });
    expect(put.status).toBe(200);
    const again = await fetch(link.signedUrl, { method: "PUT", headers: { "content-type": "application/pdf" }, body: PDF });
    expect(again.ok).toBe(false);
    ok(await me.client.from("site_documents").update({ status: "stored" }).eq("id", id), "stored");
  });

  it("the bucket refuses other file types", async () => {
    const me = w.users.aAnalyst1;
    const r = await row(me.client, me.id, w.a.sharedSite);
    const link = must(await me.client.storage.from(BUCKET).createSignedUploadUrl(r.path), "upload link");
    const put = await fetch(link.signedUrl, { method: "PUT", headers: { "content-type": "text/html" }, body: "<p>no</p>" });
    expect(put.ok).toBe(false);
  });

  it("nobody else can upload to the site", async () => {
    for (const u of ["aAnalyst2", "aViewer", "bAnalyst", "bAdmin"] as const) {
      expect((await row(w.users[u].client, w.users[u].id, w.a.sharedSite)).error, u).not.toBeNull();
      expect((await w.users[u].client.storage.from(BUCKET).createSignedUploadUrl(path)).error, u).not.toBeNull();
    }
  });
});

describe("opening", () => {
  it("the 60-second link works without a session, then expires", async () => {
    const signed = must(await w.users.aAnalyst1.client.storage.from(BUCKET).createSignedUrl(path, 60), "link");
    const res = await fetch(signed.signedUrl);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
    await new Promise((r) => setTimeout(r, 65_000));
    expect((await fetch(`${signed.signedUrl}&t=${Date.now()}`)).ok).toBe(false);
  }, 150_000);

  it("only the site's owner and an Admin with 2FA can open it", async () => {
    expect(await opens(w.users.aAnalyst1.client, path)).toEqual({ signed: true, direct: true });
    expect(await opens(w.users.aAdmin.client, path)).toEqual({ signed: true, direct: true });
    for (const u of ["aAnalyst2", "aViewer", "bAnalyst", "bAdmin"] as const) {
      expect(await opens(w.users[u].client, path), u).toEqual({ signed: false, direct: false });
    }
    expect(await opens(await signInFresh(w.users.aAdmin), path), "Admin without 2FA").toEqual({ signed: false, direct: false });
  });

  it("there is no public address, and the list is empty for everyone else", async () => {
    const pub = w.admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    expect((await fetch(pub)).ok).toBe(false);
    const folder = `${w.orgA}/${w.a.sharedSite}`;
    expect((await w.users.aAnalyst1.client.storage.from(BUCKET).list(folder)).data).toHaveLength(1);
    for (const u of ["aAnalyst2", "aViewer", "bAnalyst"] as const) expect((await w.users[u].client.storage.from(BUCKET).list(folder)).data ?? [], u).toEqual([]);
  });

  it("rows: an Analyst on the shared site sees them, a Viewer and the other organisation don't", async () => {
    const n = async (u: keyof World["users"]) => (await w.users[u].client.from("site_documents").select("id").eq("id", id)).data?.length ?? 0;
    expect([await n("aAnalyst1"), await n("aAdmin"), await n("aAnalyst2"), await n("aViewer"), await n("bAnalyst")]).toEqual([1, 1, 1, 0, 0]);
  });

  it("the storage total is for the secret key only", async () => {
    expect(Number(must(await w.admin.rpc("storage_usage_bytes"), "usage"))).toBeGreaterThanOrEqual(PDF.length);
    expect((await w.users.aAdmin.client.rpc("storage_usage_bytes")).error).not.toBeNull();
  });
});

describe("deleting", () => {
  it("only the owner or an Admin; afterwards the file is gone", async () => {
    for (const u of ["aAnalyst2", "aViewer", "bAnalyst"] as const) {
      await w.users[u].client.storage.from(BUCKET).remove([path]);
      expect((await w.admin.storage.from(BUCKET).download(path)).data, u).not.toBeNull();
    }
    const gone = await w.users.aAnalyst1.client.storage.from(BUCKET).remove([path]);
    expect(gone.data).toHaveLength(1);
    expect((await w.admin.storage.from(BUCKET).download(path)).data).toBeNull();
  });
});
