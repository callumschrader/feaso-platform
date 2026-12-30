/**
 * Services and easements (D4) against STAGING with a replayed Claude: BYDA
 * files read one by one and applied with Undo, who may do what, the council's
 * pole check, Before You Dig, a blank checklist item checked later, and the
 * default allowances in Admin → Settings.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POWER_BYDA, SEWER_BYDA } from "@/lib/documents/test-documents";
import type { ClaudeRequest } from "@/lib/research/call";
import { SERVICES_ITEM } from "@/lib/sites/default-allowances";
import type { StepDocument } from "@/lib/sites/document-review";
import { applyReview, executeRead, startRead, undoReview } from "@/lib/sites/document-run";
import { versionToken } from "@/lib/sites/edit";
import { previewPole, saveBydaDone, savePole } from "@/lib/sites/evidence-run";
import { loadSiteBundle } from "@/lib/sites/load";
import { evaluateSite } from "@/lib/sites/results";
import { NOT_CHECK_LATER, setCheckLater, type Actor } from "@/lib/sites/save";
import { BYDA_ITEM } from "@/lib/sites/services";
import { saveDefaultAllowances, SETTINGS_CONFLICT, SETTINGS_NOT_ALLOWED } from "@/lib/sites/settings";
import { toResolve } from "@/lib/sites/to-resolve";
import { count, replay, upload } from "./document-fixtures";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string;
const runs: string[] = [];
const ID = `check:${SERVICES_ITEM}`;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
const actor = (u: TestUser, role: Actor["role"]): Actor => ({ userId: u.id, orgId: w.orgA, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const bundle = async (c: SupabaseClient = db()) => (await loadSiteBundle(c, site, { includeResearch: true }))!;
const token = async (c: SupabaseClient = db()) => versionToken(await bundle(c));
const row = async () => must(await w.admin.from("sites").select("*").eq("id", site).single(), "site") as { checks: Record<string, Record<string, unknown>>; facts: Record<string, unknown>; lot_dp: string | null; check_later: Record<string, unknown> };
const later = async () => {
  const b = await bundle();
  const r = toResolve(b, evaluateSite(b));
  return { open: r.items.map((i) => i.id), later: r.checkLater.map((i) => i.id) };
};
const others = (): [TestUser, Actor["role"]][] => [[w.users.aAnalyst2, "analyst"], [w.users.aViewer, "viewer"], [w.users.aViewer, "admin"]];

beforeAll(async () => {
  w = await createWorld();
  const r = await createShared(db(), me(), { name: "Services", address: "43 Prince Edward Avenue, Earlwood" });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("a BYDA enquiry", () => {
  it("each file is read on its own, its plan pages sent as images, and nothing personal is kept", async () => {
    for (const [n, answer] of [SEWER_BYDA, POWER_BYDA].entries()) {
      const d = await PDFDocument.create();
      for (let i = 0; i < 2; i++) d.addPage([600 + n, 842]);
      const u = await upload(db(), me(), site, await d.save(), "byda");
      if (!u.ok) throw new Error(u.error);
      const s = await startRead(db(), w.admin, count, me(), site, u.documentId!, "");
      if (!s.ok) throw new Error(s.error);
      const sent: ClaudeRequest[] = [];
      const claude = replay(answer);
      const end = await executeRead(db(), w.admin, async (r) => (sent.push(r), claude(r)), me(), site, s.runId, s.usageId);
      expect(end).toBe(n ? "ok" : "partial"); // The first answer has an unprinted distance.
      expect((sent[0].messages[0].content as { type: string }[]).filter((c) => c.type === "image")).toHaveLength(2);
      runs.push(s.runId);
    }
    const step = must(await w.admin.from("research_runs").select("step_document").eq("id", runs[0]).single(), "run").step_document as unknown as StepDocument;
    expect(step).toMatchObject({ kind: "byda", promptVersion: "d4.1" });
    expect(JSON.stringify(step)).not.toMatch(/Testperson|123456789/);
    expect((await row()).checks ?? {}).not.toHaveProperty(SERVICES_ITEM);
  });

  it("nobody else can upload, apply or read one", async () => {
    for (const [u, role] of others()) {
      const a = actor(u, role);
      expect((await upload(u.client, a, site, new Uint8Array([1]), "byda").catch(() => ({ ok: false }))).ok).toBe(false);
      expect((await applyReview(u.client, a, site, await token(u.client), runs[0], { decisions: { [ID]: { accept: true } }, propertyConfirmed: true })).ok).toBe(false);
      expect((await savePole(u.client, a, site, await token(u.client), { answer: "no", date: today })).ok).toBe(false);
      expect((await saveBydaDone(u.client, a, site, await token(u.client))).ok).toBe(false);
    }
    expect((await w.users.aViewer.client.from("research_runs").select("id").eq("site_id", site)).data).toEqual([]);
  });

  it("a cost closes the item: it leaves To resolve for the Check later list, and Undo reopens the finding", async () => {
    const accept = { decisions: { [ID]: { accept: true, severity: "allow", cost: 18000, months: 2, phase: "approval", note: "Sewer at the rear" } }, propertyConfirmed: true };
    expect(await applyReview(db(), me(), site, await token(), runs[0], accept)).toEqual({ ok: true });
    expect(await row()).toMatchObject({ lot_dp: null, checks: { [SERVICES_ITEM]: { s: "Issue", sev: "allow", cost: 18000, months: 2 } } });
    const l = await later();
    expect(l.open).not.toContain(`flags:allowance:${SERVICES_ITEM}`);
    expect(l.later).toContain(`flags:allowance:${SERVICES_ITEM}`);
    expect(await undoReview(db(), me(), site, await token(), runs[0], ID)).toEqual({ ok: true });
    expect((await row()).checks[SERVICES_ITEM]).toBeUndefined();
    expect(await applyReview(db(), me(), site, await token(), runs[0], accept)).toEqual({ ok: true });
  });

  it("Before You Dig is ticked off only once every file is reviewed", async () => {
    expect((await saveBydaDone(db(), me(), site, await token())).ok).toBe(false);
    expect(await applyReview(db(), me(), site, await token(), runs[1], { decisions: { [ID]: { accept: true } }, propertyConfirmed: true })).toEqual({ ok: true });
    // The second file only adds to the note: the choice and figures stay.
    expect((await row()).checks[SERVICES_ITEM]).toMatchObject({ cost: 18000, n: expect.stringMatching(/^Sewer at the rear .*Ausgrid/) });
    expect(await saveBydaDone(db(), me(), site, await token())).toEqual({ ok: true });
    expect((await row()).checks[BYDA_ITEM]).toMatchObject({ s: "Clear / complies", n: expect.stringContaining("Ausgrid, Sydney Water") });
  });

  it("a pole answer is previewed, then saved with its allowance", async () => {
    const raw = { answer: "yes", date: today, cost: 12000, months: 1 };
    const p = await previewPole(db(), me(), site, await token(), raw);
    expect(p).toMatchObject({ ok: true, notes: [expect.stringContaining("Added to the allowance")] });
    expect((await row()).facts).not.toHaveProperty("services");
    expect(await savePole(db(), me(), site, await token(), raw)).toEqual({ ok: true });
    expect(await row()).toMatchObject({ facts: { services: { value: { pole: { answer: "yes", allowed: true } } } }, checks: { [SERVICES_ITEM]: { cost: 30000, months: 2 } } });
  });
});

describe("a checklist item nobody can answer yet", () => {
  const item = "unconfirmed:check:Contamination (previous uses)";
  it("goes on the Check later list, blanked if it needed review, and comes off again", async () => {
    const checks = { ...(await row()).checks, "Contamination (previous uses)": { s: "Needs review", n: "Old workshop" } };
    must(await w.admin.from("sites").update({ checks }).eq("id", site).select("id"), "checks");
    for (const [u, role] of others()) expect((await setCheckLater(u.client, actor(u, role), site, await token(u.client), item, true)).ok).toBe(false);
    expect(await setCheckLater(db(), me(), site, await token(), item, true)).toEqual({ ok: true });
    expect((await row()).checks["Contamination (previous uses)"]).toEqual({ s: "", n: "Old workshop" });
    expect((await later()).later).toContain(item);
    expect(await setCheckLater(db(), me(), site, await token(), item, false)).toEqual({ ok: true });
    expect((await later()).later).not.toContain(item);
    // An answered item, and an allowance, can't be put on it or taken off it.
    expect(await setCheckLater(db(), me(), site, await token(), `unconfirmed:check:${BYDA_ITEM}`, true)).toEqual({ ok: false, error: NOT_CHECK_LATER });
    expect(await setCheckLater(db(), me(), site, await token(), `flags:allowance:${SERVICES_ITEM}`, false)).toEqual({ ok: false, error: NOT_CHECK_LATER });
  });
});

describe("default allowances", () => {
  const LIST = [{ type: "services:sewer", description: "Build over sewer", cost: 18000, months: 2, phase: "approval" }];
  const org = async () => must(await w.admin.from("organisations").select("defaults, updated_at").eq("id", w.orgA).single(), "org") as { defaults: Record<string, unknown>; updated_at: string };
  it("an Admin saves them, keeping the other defaults and leaving every site as it was", async () => {
    const before = await org();
    const results = async () => must(await w.admin.from("scenarios").select("id, updated_at").eq("org_id", w.orgA).order("id"), "scenarios");
    const was = await results();
    expect(await saveDefaultAllowances(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), LIST, before.updated_at)).toEqual({ ok: true, count: 1 });
    expect((await org()).defaults).toEqual({ ...before.defaults, allowances: LIST });
    expect(await results()).toEqual(was);
    expect(await saveDefaultAllowances(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), [], before.updated_at)).toEqual({ ok: false, errors: [SETTINGS_CONFLICT] });
    const log = must(await w.admin.from("audit_log").select("user_id, detail").eq("entity", "organisations").eq("entity_id", w.orgA), "audit") as { user_id: string; detail: { changed?: string[] } }[];
    expect(log.some((x) => x.user_id === w.users.aAdmin.id && x.detail.changed?.includes("defaults"))).toBe(true);
  });
  it("nobody else can, even with a forged role", async () => {
    const seen = (await org()).updated_at;
    expect(await saveDefaultAllowances(db(), me(), [], seen)).toEqual({ ok: false, errors: [SETTINGS_NOT_ALLOWED] });
    for (const u of [w.users.aAnalyst1, w.users.aViewer, w.users.bAdmin]) expect((await saveDefaultAllowances(u.client, actor(u, "admin"), [], seen)).ok).toBe(false);
    expect((await org()).updated_at).toBe(seen);
  });
});
