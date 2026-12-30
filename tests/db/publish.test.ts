/**
 * Package D5d against STAGING: publishing a council draft, going back,
 * withdrawing and cancelling, and "Check for updates". Claude is replayed and
 * the planning services are recordings.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addAddress, closeGap, createDraft, deleteDraft, executeCouncilRead, executeSearch, finishCouncilUpload, listDrafts, loadDraft, PUBLISHED, removeAddress, settlePlan, startCouncilRead, startCouncilUpload } from "@/lib/councils/draft-run";
import { loadVersions, MOVED, packToExport, previewPublish, publish, refreshSites } from "@/lib/councils/publish-run";
import { markChecked, packStates, setNextCheck, settleCheck, startCheck } from "@/lib/councils/recheck-run";
import { FINDER_ANSWER, FINDER_MESSAGE, LEP_ANSWER } from "@/lib/councils/test-answers";
import { LEP_DOCUMENT, textPdf } from "@/lib/councils/test-documents";
import { FIXTURES, replayFetch } from "@/lib/planning/test-fetch";
import type { ClaudeFn } from "@/lib/research/call";
import { sydneyDay } from "@/lib/rules/label";
import { packById, PACKS } from "@/lib/rules/packs";
import { packsOf } from "@/lib/rules/versions";
import { loadSiteBundle } from "@/lib/sites/load";
import type { SiteImpact } from "@/lib/sites/pack-impact";
import { coveringPackOf } from "@/lib/sites/pathways";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { type Actor } from "@/lib/sites/save";
import { currencyOf } from "@/lib/sites/staleness";
import { count, replay } from "./document-fixtures";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let me: TestUser;
let actor: Actor;
let draft: string;
let site: string;
let siteB: string;
let packId: string;
const today = sydneyDay(new Date());
const day = (n: number) => sydneyDay(new Date(Date.parse(`${today}T02:00:00Z`) + n * 86_400_000));
const load = async (id = draft) => (await loadDraft(me.client, actor, id))!;
const bundle = async (u: TestUser, id: string) => (await loadSiteBundle(u.client, id, { includeResearch: true }))!;
const ask = (over: object = {}) => ({ draft, startsOn: today, recheckBy: day(365), note: "First version", ...over });
/** The site itself: the world's own were never looked up, so nothing can be said of them. */
const mine = (p: { ok: boolean; sites?: SiteImpact[] }) => p.sites!.filter((s) => s.kind !== "cant_tell");
/** Looks, then publishes exactly what was shown. */
const release = async (raw: object) => {
  const p = await previewPublish(me.client, actor, raw);
  if (!p.ok) return p;
  return publish(me.client, actor, raw, p.print);
};

beforeAll(async () => {
  w = await createWorld();
  me = w.users.aAdmin;
  actor = { userId: me.id, orgId: w.orgA, role: "admin" };
  const place = async (u: TestUser, org: string) => {
    const a: Actor = { userId: u.id, orgId: org, role: "analyst" };
    const r = await createShared(u.client, a, { name: "Kiama", address: FIXTURES.gerringong.address });
    if (!r.ok) throw new Error(r.error);
    expect((await runPlanningLookup(u.client, a, r.siteId, replayFetch(["gerringong"]))).ok).toBe(true);
    return r.siteId;
  };
  const make = async () => {
    const r = await createDraft(me.client, actor, { council: "Madeup", areaMethod: "none" });
    if (!r.ok) throw new Error(r.error);
    expect(await addAddress(me.client, actor, replayFetch(["gerringong"]), r.id, FIXTURES.gerringong.address)).toEqual({ ok: true });
    const bytes = await textPdf(LEP_DOCUMENT);
    const s = await startCouncilUpload(me.client, actor, r.id, { type: "lep", title: "Madeup LEP 2020", mime: "application/pdf", size: bytes.length });
    if (!s.ok) throw new Error(s.error);
    await fetch(s.url, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Uint8Array(bytes) });
    expect(await finishCouncilUpload(me.client, actor, r.id, s.documentId)).toMatchObject({ ok: true });
    const read = await startCouncilRead(me.client, w.admin, count, actor, r.id, s.documentId, "7, 9", 99);
    if (!read.ok) throw new Error(read.error);
    await executeCouncilRead(me.client, w.admin, replay(LEP_ANSWER), actor, r.id, read.id, read.usageId);
    return r.id;
  };
  [draft, site, siteB] = await Promise.all([make(), place(w.users.aAnalyst1, w.orgA), place(w.users.bAnalyst, w.orgB)]);
  packId = (await load()).worked.pack!.id;
}, 120_000);
afterAll(async () => {
  await destroyWorld(w);
});

describe("before publishing", () => {
  it("the draft is ready, and the before and after shows the site that gains rules", async () => {
    expect((await load()).worked).toMatchObject({ ready: true, problems: [] });
    const p = await previewPublish(me.client, actor, ask());
    if (!p.ok) throw new Error(p.error);
    expect(p).toMatchObject({ name: "Madeup", version: 1, problems: [], warnings: [], withdrawn: false });
    expect(p.sites[0]).toMatchObject({ siteId: site, kind: "first" });
    expect(mine(p)).toHaveLength(1);
    expect(p.sites[0].now.map((l) => l.what)).toContain("Recommended pathway");
    // Looking changes nothing.
    expect(await loadVersions(me.client, w.orgA)).toEqual([]);
    expect(coveringPackOf(await bundle(w.users.aAnalyst1, site))).toBeNull();
  });
  it("only an Admin, and only of that organisation", async () => {
    const p = await previewPublish(me.client, actor, ask());
    if (!p.ok) throw new Error(p.error);
    for (const [u, org] of [[w.users.aAnalyst1, w.orgA], [w.users.aViewer, w.orgA], [w.users.bAdmin, w.orgB]] as const) {
      // Claiming to be an Admin doesn't help: the database refuses too.
      const a: Actor = { userId: u.id, orgId: org, role: "admin" };
      expect(await publish(u.client, a, ask(), p.print)).toMatchObject({ ok: false });
      const row = (await load()).draft;
      expect((await u.client.rpc("publish_council_draft", { p_draft: draft, p_updated_at: row.updated_at, p_pack_id: packId, p_version: 1, p_starts_on: today, p_pack: { ...(await load()).worked.pack!, version: 1 }, p_evidence: {}, p_note: null })).error).not.toBeNull();
    }
    expect(await publish(me.client, { ...actor, role: "analyst" }, ask(), p.print)).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
    expect(await loadVersions(me.client, w.orgA)).toEqual([]);
  });
  it.each([
    ["a day already past", { startsOn: "2026-01-01" }, /start date has passed/],
    ["no day", { startsOn: "" }, /day it starts/],
    ["a recheck date before it starts", { recheckBy: today }, /recheck date/],
  ])("refused: %s", async (_, over, why) => {
    const p = await previewPublish(me.client, actor, ask(over));
    expect(p.ok ? p.problems.join() : p.error).toMatch(why);
    expect(p.ok ? await publish(me.client, actor, ask(over), p.print) : p).toMatchObject({ ok: false });
  });
  it("refused once anything shown has moved, or the draft isn't ready", async () => {
    const p = await previewPublish(me.client, actor, ask());
    if (!p.ok) throw new Error(p.error);
    expect(await publish(me.client, actor, ask({ startsOn: day(3) }), p.print)).toEqual({ ok: false, error: MOVED });
    const a = (await load()).draft.test_addresses[0].address;
    await removeAddress(me.client, actor, draft, a);
    expect(await publish(me.client, actor, ask(), p.print)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't ready/) });
    await addAddress(me.client, actor, replayFetch(["gerringong"]), draft, FIXTURES.gerringong.address);
    expect(await publish(me.client, actor, ask(), p.print)).toEqual({ ok: false, error: MOVED });
    expect(await loadVersions(me.client, w.orgA)).toEqual([]);
  });
});

describe("published", () => {
  it("the version and the draft are saved together, with evidence; the site has rules at once, another organisation's doesn't", async () => {
    expect(await release(ask())).toMatchObject({ ok: true, packId, version: 1, today: true });
    const row = must(await me.client.from("rule_pack_versions").select("version, starts_on, note, published_by, evidence, pack").eq("org_id", w.orgA).single(), "version");
    expect(row).toMatchObject({ version: 1, starts_on: today, note: "First version", published_by: me.id, evidence: { draft }, pack: { id: packId, recheckBy: day(365) } });
    expect((row.evidence as { items: { quotes: unknown[] }[] }).items.some((i) => i.quotes.length)).toBe(true);
    expect((await load()).draft).toMatchObject({ status: "published", published_version: 1 });
    expect(coveringPackOf(await bundle(w.users.aAnalyst1, site))?.id).toBe(packId);
    expect(coveringPackOf(await bundle(w.users.bAnalyst, siteB))).toBeNull();
  });
  it("the Sites list value goes stale, and the refresh brings it up to date without touching the figures", async () => {
    const read = async () => must(await w.admin.from("scenarios").select("results").eq("site_id", site).single(), "results").results as Record<string, unknown>;
    const was = await read();
    expect((await currencyOf(w.admin, [site])).get(site)).toEqual({ results: true, list: false });
    await refreshSites(me.client, w.orgA, false);
    expect((await currencyOf(w.admin, [site])).get(site)).toEqual({ results: true, list: true });
    const now = await read();
    expect({ ...now, list: null }).toEqual({ ...was, list: null });
  });
  it("the draft can't be changed, deleted or published again, by the app or in the database", async () => {
    const a = (await load()).draft.test_addresses[0].address;
    for (const r of [await removeAddress(me.client, actor, draft, a), await settlePlan(me.client, actor, draft, "x", { none: "because" }), await closeGap(me.client, actor, draft, "x", true), await previewPublish(me.client, actor, ask())]) expect(r).toEqual({ ok: false, error: PUBLISHED });
    expect(await deleteDraft(me.client, actor, draft)).toMatchObject({ ok: false });
    expect((await me.client.from("council_drafts").update({ council: "Other" }).eq("id", draft).select("id")).data).toEqual([]);
    expect((await me.client.from("council_drafts").delete().eq("id", draft).select("id")).data).toEqual([]);
  });
  it("can be downloaded by an Admin only", async () => {
    expect(await packToExport(me.client, actor, packId, 1)).toMatchObject({ id: packId, version: 1 });
    expect(await packToExport(me.client, { ...actor, role: "analyst" }, packId, 1)).toBeNull();
    expect(await packToExport(me.client, actor, "IW", packById("IW")!.version)).toBe(packById("IW"));
  });
});

const answerWith = (updates: unknown[]): ClaudeFn => async () => ({ ...FINDER_MESSAGE, content: [...FINDER_MESSAGE.content.slice(0, -1), { type: "text", text: JSON.stringify({ ...FINDER_ANSWER, updates }) }] }) as never;
const PAGE = "https://www.madeup.nsw.gov.au/dcp";
const SAME = ["lep", "dcp", "contributions"].map((kind) => ({ kind, status: "same", title: `Madeup ${kind}`, date: null, url: PAGE, note: null }));
const state = async (id = packId) => (await packStates(me.client, w.orgA))!.states.find((s) => s.pack.id === id)!;

describe("Check for updates", () => {
  const run = async (id: string, updates: unknown[]) => {
    const s = await startCheck(me.client, w.admin, actor, id);
    if (!s.ok) throw new Error(s.error);
    expect(await startCheck(me.client, w.admin, actor, id)).toMatchObject({ ok: false });
    // Its draft only holds the search, so it isn't listed as one to work on.
    expect((await listDrafts(me.client, w.orgA))!.map((d) => d.id)).not.toContain(s.draftId);
    // A later day than the rules were read, so a document can be newer than them.
    const later = new Date(`${day(40)}T02:00:00Z`);
    await executeSearch(me.client, w.admin, answerWith(updates), actor, s.draftId, s.id, s.usageId, later);
    return { ...s, newer: await settleCheck(me.client, actor, id, s.id) };
  };
  it("reaching the date only flags it; the date can be changed or cleared", async () => {
    expect(await state()).toMatchObject({ next: day(365), due: false });
    const due = (await packStates(me.client, w.orgA, new Date(`${day(366)}T02:00:00Z`)))!.states.find((s) => s.pack.id === packId)!;
    expect(due.due).toBe(true);
    expect(due.pack.newer).toBeUndefined();
    expect(await setNextCheck(me.client, actor, packId, null)).toEqual({ ok: true });
    expect(await state()).toMatchObject({ next: null, due: false });
    expect(await setNextCheck(me.client, actor, packId, today)).toMatchObject({ ok: false });
    expect(await setNextCheck(me.client, actor, packId, day(100))).toEqual({ ok: true });
    expect((await state()).next).toBe(day(100));
  });
  it("nothing newer: one click marks it checked, sets the next year, and the check's own draft goes", async () => {
    const s = await run(packId, SAME);
    expect(s.newer).toBe(false);
    expect((await state()).search).toMatchObject({ status: expect.stringMatching(/ok|partial/), updates: [{ state: "same" }, { state: "same" }, { state: "same" }] });
    expect(await markChecked(me.client, actor, packId, {})).toMatchObject({ ok: true });
    const after = await state();
    expect(after).toMatchObject({ search: null, due: false, check: { checkedOn: today, by: me.id, newer: [] } });
    expect(after.next! > day(360)).toBe(true);
    expect(await loadDraft(me.client, actor, s.draftId)).toBeNull();
  });
  it("a newer DCP turns that council's values Unconfirmed, a built-in council's too, until a person says why not", async () => {
    const found = new Date(`${day(20)}T02:00:00Z`).toISOString().slice(0, 10);
    const s = await run("IW", [{ kind: "dcp", status: "newer", title: "Madeup DCP 2027", date: found, url: PAGE, note: null }]);
    expect(s.newer).toBe(true);
    expect(await state("IW")).toMatchObject({ builtIn: true, pack: { newer: [{ title: "Madeup DCP 2027" }] } });
    const packs = packsOf(await bundle(w.users.aAnalyst1, site));
    expect(packs.filter((p) => p.newer).map((p) => p.id)).toEqual(["IW"]);
    // Only this organisation's.
    expect(packsOf(await bundle(w.users.bAnalyst, siteB))).toBe(PACKS);
    expect(await markChecked(me.client, actor, "IW", {})).toMatchObject({ ok: false, error: expect.stringMatching(/Say why/) });
    expect(await markChecked(me.client, actor, "IW", { note: "Only changes Marrickville's shop fronts" })).toMatchObject({ ok: true, wasNewer: true });
    expect((await state("IW")).pack.newer).toBeUndefined();
  });
  it("a search the budget refuses leaves no draft behind, and Analysts can do none of it", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const drafts = async () => must(await me.client.from("council_drafts").select("id").eq("status", "open"), "drafts").length;
    const was = await drafts();
    must(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 0 }).eq("id", w.orgA).select("id"), "cap");
    expect(await startCheck(me.client, w.admin, actor, "RANDWICK")).toMatchObject({ ok: false });
    expect(await drafts()).toBe(was);
    const u = w.users.aAnalyst1;
    const a: Actor = { userId: u.id, orgId: w.orgA, role: "analyst" };
    expect(await startCheck(u.client, w.admin, a, packId)).toMatchObject({ ok: false });
    for (const role of ["analyst", "admin"] as const) expect(await setNextCheck(u.client, { ...a, role }, packId, null)).toMatchObject({ ok: false });
    expect(await markChecked(u.client, a, packId, { note: "looks fine" })).toMatchObject({ ok: false });
    quiet.mockRestore();
  });
});

describe("later versions", () => {
  const live = async () => coveringPackOf(await bundle(w.users.aAnalyst1, site))?.version ?? null;
  it("an update waits for its day, and can be cancelled", async () => {
    const u = await createDraft(me.client, actor, { packId });
    if (!u.ok) throw new Error(u.error);
    // The database alone holds the rule; the app's own path is covered above.
    const pack = { ...(await state()).pack, version: 2 };
    must(await me.client.from("rule_pack_versions").insert({ org_id: w.orgA, pack_id: packId, version: 2, starts_on: day(30), pack }).select("id"), "schedule");
    expect(await live()).toBe(1);
    expect((await state()).scheduled).toEqual([{ version: 2, startsOn: day(30), withdrawn: false }]);
    const raw = { pack: packId, cancel: true };
    const p = await previewPublish(me.client, actor, raw);
    expect(p).toMatchObject({ ok: true, version: 3, warnings: [expect.stringMatching(/Version 2, due to start/)] });
    expect(mine(p)).toMatchObject([{ siteId: site, kind: "same" }]);
    expect(await release(raw)).toMatchObject({ ok: true, version: 3 });
    expect((await state()).scheduled).toEqual([]);
    expect(await live()).toBe(3);
    expect((await loadVersions(me.client, w.orgA))!.find((r) => r.version === 3)).toMatchObject({ restored_from: 1 });
    expect(await previewPublish(me.client, actor, raw)).toMatchObject({ ok: false, error: "Nothing is scheduled." });
  });
  it("the repeated version keeps what its check found", async () => expect((await state()).check).toMatchObject({ version: 3, by: me.id, newer: [] }));
  it("going back repeats an earlier version; withdrawing leaves the site with no rules; both can be undone by going back", async () => {
    expect(await release({ pack: packId, back: 2 })).toMatchObject({ ok: true, version: 4 });
    const p = await previewPublish(me.client, actor, { pack: packId, withdraw: true });
    expect(p).toMatchObject({ ok: true, withdrawn: true });
    expect(mine(p)).toMatchObject([{ siteId: site, kind: "loses" }]);
    expect(await release({ pack: packId, withdraw: true })).toMatchObject({ ok: true, version: 5 });
    expect(await live()).toBeNull();
    expect(await state()).toBeUndefined();
    expect(await release({ pack: packId, back: 1 })).toMatchObject({ ok: true, version: 6 });
    expect(await live()).toBe(6);
    expect(await previewPublish(me.client, actor, { pack: packId, back: 6 })).toMatchObject({ ok: false, error: "That's already in use." });
  });
  it("a plan's land can be corrected in an update with nothing read, and the published draft leaves the list", async () => {
    // As a version published before the "only part" question: nobody said.
    const pack = { ...(await state()).pack, version: 7, otherPlans: [{ title: "Harbour Plan 2020", land: null, suburbs: ["Kiama"], url: null }] };
    must(await me.client.from("rule_pack_versions").insert({ org_id: w.orgA, pack_id: packId, version: 7, starts_on: today, pack }).select("id"), "older version");
    const u = await createDraft(me.client, actor, { packId });
    if (!u.ok) throw new Error(u.error);
    const listed = async () => (await listDrafts(me.client, w.orgA))!.map((d) => d.id);
    expect(await listed()).toContain(u.id);
    expect(await addAddress(me.client, actor, replayFetch(["gerringong"]), u.id, FIXTURES.gerringong.address)).toEqual({ ok: true });
    expect(await settlePlan(me.client, actor, u.id, "Harbour Plan 2020", { suburbs: "Kiama", part: true })).toEqual({ ok: true });
    expect((await load(u.id)).worked).toMatchObject({ ready: true, problems: [], pack: { otherPlans: [{ part: true }] } });
    expect(await release(ask({ draft: u.id }))).toMatchObject({ ok: true, version: 8 });
    expect((await state()).pack.otherPlans).toEqual([{ title: "Harbour Plan 2020", land: null, suburbs: ["Kiama"], part: true, url: null }]);
    expect(await listed()).not.toContain(u.id);
  });
  it("two at once: one is added, the other is told to look again", async () => {
    const raw = { pack: packId, back: 2 };
    const p = await previewPublish(me.client, actor, raw);
    if (!p.ok) throw new Error(p.error);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const both = await Promise.all([publish(me.client, actor, raw, p.print), publish(me.client, actor, raw, p.print)]);
    quiet.mockRestore();
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toMatchObject({ error: MOVED });
  });
});
