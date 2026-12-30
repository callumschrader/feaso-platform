/**
 * The offer pack (Package C3), against STAGING: who may read and write its
 * settings, packs and PDFs; saving, versions, opening (audited); the gate into
 * Offer made, where a ticked condition never clears a deal-breaker; and
 * deleting a site takes the PDFs with it.
 */
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteSite } from "@/lib/sites/delete";
import { GATE_OPEN, siteGates } from "@/lib/sites/gates";
import { loadSiteBundle } from "@/lib/sites/load";
import { offerConditions } from "@/lib/sites/offer-conditions";
import { NOTHING_NEW, offerToken, openPack, saveOffer, savePack } from "@/lib/sites/offer-run";
import { evaluateSite, requestHash } from "@/lib/sites/results";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { versionToken } from "@/lib/sites/edit";
import { CONFLICT, moveStage, NOT_ALLOWED, setWaiver, type Actor } from "@/lib/sites/save";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

const BUCKET = "site-reports";
let w: World;
let site: string;
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const bundle = async (c = db()) => (await loadSiteBundle(c, site, { includeResearch: true }))!;
const token = async () => offerToken(await bundle());
const siteToken = async () => versionToken(await bundle());
const conditions = async () => {
  const b = await bundle();
  const g = siteGates(b, evaluateSite(b));
  return offerConditions(b, g.resolve, g.evaluation, new Date().toISOString().slice(0, 10));
};
const saveTicked = async (margins: { target?: string; min?: string } = {}) =>
  saveOffer(db(), me(), site, await token(), { ...margins, conditions: (await conditions()).map((c) => ({ key: c.key, text: c.text, include: true })), mitigations: {} });
const packs = async () => must(await w.admin.from("reports").select("id, version, pdf_path, published, kind, snapshot, created_by").eq("site_id", site).eq("kind", "offer_pack").order("version"), "packs") as { id: string; version: number; pdf_path: string; published: boolean; snapshot: { basis: string }; created_by: string }[];
const files = async (id = site) => (await w.admin.storage.from(BUCKET).list(`${w.orgA}/${id}`)).data!.length;

beforeAll(async () => {
  w = await createWorld();
  const r = await createShared(db(), me(), { name: "Offer", address: "43 Prince Edward Avenue, Earlwood" });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
  const s = must(await w.admin.from("scenarios").select("id, inputs").eq("site_id", site).single(), "scenario") as { id: string; inputs: object };
  must(await w.admin.from("scenarios").update({ mode: "full", inputs: { ...s.inputs, purchase: 1_500_000, priceOverride: 2_650_000 } }).eq("id", s.id).select("id"), "inputs");
  must(await w.admin.from("sites").update({ status: "prior_to_offer", zone: "R2", permissibility: "Permitted", site_area_m2: 600, frontage_m: 15 }).eq("id", site).select("id"), "site");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("settings", () => {
  it("the owner saves margins and conditions; nothing about the site's figures moves; audited", async () => {
    const before = await bundle();
    expect(await saveTicked({ target: "22", min: "12.5" })).toEqual({ ok: true });
    const after = await bundle();
    expect(after.offer).toMatchObject({ target_margin_pct: 22, min_margin_pct: 12.5 });
    // Suggested wording isn't stored, so it keeps following the site.
    expect((after.offer!.conditions as { text: string | null }[]).every((c) => c.text === null)).toBe(true);
    expect(requestHash(buildEngineRequest(after))).toBe(requestHash(buildEngineRequest(before)));
    expect(after.scenario!.results).toEqual(before.scenario!.results);
    const log = must(await w.admin.from("audit_log").select("action, user_id").eq("entity", "site_offers").eq("entity_id", after.offer!.id), "audit");
    expect(log).toEqual([{ action: "create", user_id: w.users.aAnalyst1.id }]);
  });

  it("refuses an older page, a minimum above the target, and people who can't edit", async () => {
    const old = await token();
    expect(await saveTicked()).toEqual({ ok: true });
    expect(await saveOffer(db(), me(), site, old, {})).toEqual({ ok: false, error: CONFLICT });
    expect(await saveOffer(db(), me(), site, await token(), { target: "15", min: "16" })).toMatchObject({ ok: false, errors: [expect.stringContaining("Minimum margin")] });
    expect(await saveOffer(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, await token(), {})).toEqual({ ok: false, error: NOT_ALLOWED });
    expect((await saveOffer(w.users.bAnalyst.client, actor(w.users.bAnalyst, "analyst", w.orgB), site, "x", {})).ok).toBe(false);
  });

  it("RLS: Analysts on a shared site read, Viewers and other organisations don't, and only the owner and Admins write, whatever role is claimed", async () => {
    const read = async (u: TestUser) => ((await u.client.from("site_offers").select("id").eq("site_id", site)).data ?? []).length;
    expect([await read(w.users.aAnalyst1), await read(w.users.aAnalyst2), await read(w.users.aAdmin), await read(w.users.aViewer), await read(w.users.bAnalyst)]).toEqual([1, 1, 1, 0, 0]);
    expect((await bundle(w.users.aViewer.client)).offer).toBeNull();
    for (const u of [w.users.aAnalyst2, w.users.aViewer, w.users.bAnalyst]) {
      expect((await u.client.from("site_offers").update({ min_margin_pct: 1 }).eq("site_id", site).select("id")).data ?? []).toEqual([]);
      expect((await u.client.from("site_offers").delete().eq("site_id", site).select("id")).data ?? []).toEqual([]);
      expect((await u.client.from("site_offers").insert({ org_id: w.orgA, site_id: w.a.sharedSite })).error).not.toBeNull();
    }
    // A forged "admin" gets no further than the database lets them.
    expect((await saveOffer(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "admin"), site, await token(), {})).ok).toBe(false);
  });
});

describe("packs", () => {
  let first: string;

  it("saves version 1 with its PDF, refuses the same again, then version 2 once something changes", async () => {
    const r = await savePack(db(), me(), site, await token());
    expect(r).toMatchObject({ ok: true, version: 1 });
    first = (r as { id: string }).id;
    expect(await savePack(db(), me(), site, await token())).toEqual({ ok: false, error: NOTHING_NEW });
    expect(await files()).toBe(1);
    expect(await saveTicked({ min: "10" })).toEqual({ ok: true });
    expect(await savePack(db(), me(), site, await token())).toMatchObject({ ok: true, version: 2 });
    const all = await packs();
    expect(all.map((p) => [p.version, p.published, p.created_by])).toEqual([[1, false, w.users.aAnalyst1.id], [2, false, w.users.aAnalyst1.id]]);
    expect((await bundle()).packs!.map((p) => p.version)).toEqual([2, 1]);
  });

  it("two saves at once give one version, not two", async () => {
    expect(await saveTicked({ min: "11" })).toEqual({ ok: true });
    const t = await token();
    const both = await Promise.all([savePack(db(), me(), site, t), savePack(db(), me(), site, t)]);
    expect(both.some((r) => r.ok)).toBe(true);
    const versions = (await packs()).map((p) => p.version);
    expect(new Set(versions).size).toBe(versions.length);
    expect(await files()).toBe(versions.length);
  });

  it("the owner and Admins open the PDF through a link, audited; nobody else gets the file", async () => {
    const r = await openPack(db(), me(), site, first);
    expect(r.ok).toBe(true);
    const pdf = await fetch((r as { url: string }).url);
    expect(pdf.headers.get("content-type")).toContain("application/pdf");
    expect((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount()).toBeGreaterThan(1);
    expect((await openPack(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), site, first)).ok).toBe(true);
    const log = must(await w.admin.from("audit_log").select("user_id, detail").eq("entity", "reports").eq("entity_id", first).eq("action", "export"), "audit") as { user_id: string; detail: object }[];
    expect(log.map((l) => l.user_id).sort()).toEqual([w.users.aAnalyst1.id, w.users.aAdmin.id].sort());
    expect(await openPack(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, first)).toEqual({ ok: false, error: NOT_ALLOWED });
    const path = (await packs())[0].pdf_path;
    for (const u of [w.users.aAnalyst2, w.users.aViewer, w.users.bAnalyst]) {
      const s = u.client.storage.from(BUCKET);
      expect((await s.createSignedUrl(path, 60)).data?.signedUrl).toBeFalsy();
      expect((await s.download(path)).data).toBeNull();
      await s.remove([path]);
    }
    expect((await fetch(w.admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl)).ok).toBe(false);
    expect((await w.admin.storage.from(BUCKET).download(path)).data).not.toBeNull();
  });

  it("pack rows: Analysts who can read the site read them, Viewers and other organisations don't", async () => {
    const n = async (u: TestUser) => ((await u.client.from("reports").select("id").eq("site_id", site)).data ?? []).length;
    expect(await n(w.users.aAnalyst2)).toBeGreaterThan(0);
    expect([await n(w.users.aViewer), await n(w.users.bAnalyst)]).toEqual([0, 0]);
  });

  it("the database keeps a pack as saved, unpublished, and its file where its ids say; no file without a row, none replaced", async () => {
    const p = (await packs())[0];
    for (const patch of [{ published: true }, { public_token: randomUUID() }]) expect((await db().from("reports").update(patch).eq("id", p.id).select("id")).error, JSON.stringify(patch)).not.toBeNull();
    // Locked columns: refused, or put back.
    for (const patch of [{ snapshot: {} }, { version: 99 }, { kind: "report" }]) {
      await db().from("reports").update(patch).eq("id", p.id).select("id");
      expect((await packs())[0], JSON.stringify(patch)).toEqual(p);
    }
    expect((await db().from("reports").insert({ org_id: w.orgA, site_id: site, version: 50, snapshot: {}, kind: "offer_pack", pdf_path: `${w.orgA}/${site}/other.pdf` })).error?.code).toBe("23514");
    const s = db().storage.from(BUCKET);
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF");
    expect((await s.upload(`${w.orgA}/${site}/${randomUUID()}.pdf`, pdf, { contentType: "application/pdf" })).error).not.toBeNull();
    expect((await s.upload(p.pdf_path, pdf, { contentType: "application/pdf", upsert: true })).error).not.toBeNull();
  });
});

describe("the gate into Offer made", () => {
  const HERITAGE = "Heritage item or conservation area";

  it("a ticked condition doesn't clear a deal-breaker; a waiver with a reason does, for what it was given for", async () => {
    must(await w.admin.from("sites").update({ checks: { [HERITAGE]: { s: "Issue", sev: "stop", n: "Listed item" } } }).eq("id", site).select("id"), "deal-breaker");
    expect(await saveTicked()).toEqual({ ok: true });
    const r = await moveStage(db(), me(), site, await siteToken(), "offer");
    expect(r).toMatchObject({ ok: false, error: GATE_OPEN });
    const verdict = (r as { errors: string[] }).errors.find((e) => e.startsWith("The verdict isn't a No-go"));
    expect(verdict).toContain("A ticked condition doesn't clear it");
    expect(await setWaiver(db(), me(), site, await siteToken(), "offer.verdict", "")).toMatchObject({ ok: false });
    expect(await setWaiver(db(), me(), site, await siteToken(), "offer.verdict", "Heritage advice in hand")).toEqual({ ok: true });
    const waiver = ((await bundle()).site.gate_waivers as Record<string, { covers: string[]; by: string }>)["offer.verdict"];
    expect(waiver).toMatchObject({ by: w.users.aAnalyst1.id, covers: [`flags:check:${HERITAGE}`] });
    // Another deal-breaker isn't covered.
    must(await w.admin.from("sites").update({ checks: { [HERITAGE]: { s: "Issue", sev: "stop", n: "Listed item" }, "Flood planning area": { s: "Issue", sev: "stop", n: "Floodway" } } }).eq("id", site).select("id"), "second");
    const again = await moveStage(db(), me(), site, await siteToken(), "offer");
    expect((again as { errors: string[] }).errors.some((e) => e.includes("Not covered by the earlier waiver"))).toBe(true);
    expect((await bundle()).site.status).toBe("prior_to_offer");
  });

  it("the prices can't be waived, by the app or the database; with everything else waived and a pack saved, it moves", async () => {
    expect(await setWaiver(db(), me(), site, await siteToken(), "offer.result", "Because")).toEqual({ ok: false, error: "This item can't be waived." });
    expect((await w.admin.from("sites").update({ gate_waivers: { "offer.result": { reason: "x" } } }).eq("id", site).select("id")).error?.code).toBe("23514");
    const saved = await savePack(db(), me(), site, await token());
    expect(saved.ok).toBe(true);
    const b = await bundle();
    const open = siteGates(b, evaluateSite(b)).gates.offer.items.filter((i) => i.state === "open");
    expect(open.map((i) => i.id)).not.toContain("offer.pack");
    for (const i of open) expect(await setWaiver(db(), me(), site, await siteToken(), i.id, "Accepted for the test"), i.id).toEqual({ ok: true });
    expect(await moveStage(db(), me(), site, await siteToken(), "offer")).toEqual({ ok: true });
    // Offer made to Acquired has no gate.
    expect(await moveStage(db(), me(), site, await siteToken(), "acquired")).toEqual({ ok: true });
  });
});

describe("deleting the site", () => {
  it("takes the offer packs' PDFs with it", async () => {
    expect(await files()).toBeGreaterThan(0);
    expect(await deleteSite(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), site)).toEqual({ ok: true });
    expect(await files()).toBe(0);
  });
});
