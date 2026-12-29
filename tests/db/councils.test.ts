/**
 * Package D5c against STAGING: council drafts. Who may see and change them,
 * the files, what a search and a read cost, one at a time, and a person's
 * decisions. Claude is replayed and the planning services are recordings.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addAddress, agreeToRead, BUSY, choosePages, confirmAreas, continueReading, correctDocument, COUNCIL_BUCKET, createDraft, decide, deleteDraft, DRAFT_CONFLICT, estimateAll, estimateRead, executeCouncilRead, executeSearch, finishCouncilUpload, keepPlanFacts, listDrafts, loadDraft, NO_DRAFT, openCouncilDocument, removeAddress, removeCouncilDocument, resetAreas, saveAreas, saveContributionsAreas, startCouncilRead, startCouncilUpload, startSearch } from "@/lib/councils/draft-run";
import { FINDER_ANSWER, FINDER_MESSAGE, LEP_ANSWER, rule } from "@/lib/councils/test-answers";
import { LEP_DOCUMENT, textPdf } from "@/lib/councils/test-documents";
import type { FetchFn } from "@/lib/planning/arcgis";
import { FIXTURES, replayFetch } from "@/lib/planning/test-fetch";
import type { ClaudeFn } from "@/lib/research/call";
import { guardedUpdate, type Actor } from "@/lib/sites/save";
import { blankPdf, count, replay } from "./document-fixtures";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";

let w: World;
let me: TestUser;
let actor: Actor;
let draft: string;
let lep: string;
const load = async (id = draft) => (await loadDraft(me.client, actor, id))!;
const upload = async (id: string, bytes: Uint8Array, over: object = {}) => {
  const s = await startCouncilUpload(me.client, actor, id, { type: "lep", title: "Madeup LEP 2020", mime: "application/pdf", size: bytes.length, ...over });
  if (!s.ok) return s;
  const put = await fetch(s.url, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Uint8Array(bytes) });
  if (!put.ok) throw new Error(`upload: ${put.status}`);
  const f = await finishCouncilUpload(me.client, actor, id, s.documentId);
  return f.ok ? { ...f, documentId: s.documentId } : f;
};
const usage = async (id: string) => must(await w.admin.from("api_usage").select("kind, site_id, run_id, status, reserved_aud, cost_aud").eq("id", id).single(), "usage");
const newDraft = async (council: string) => {
  const r = await createDraft(me.client, actor, { council, areaMethod: "none" });
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
// A gap a person has to deal with, so the draft always has one exception.
const ANSWER = { ...LEP_ANSWER, rules: [...LEP_ANSWER.rules, rule({ slot: "height", value: { type: "number", value: 9 }, quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }] })] };

beforeAll(async () => {
  w = await createWorld();
  me = w.users.aAdmin;
  actor = { userId: me.id, orgId: w.orgA, role: "admin" };
  draft = await newDraft("Madeup");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("starting a draft", () => {
  it("a new council needs a name and, by area, which area; an update takes the pack's own setup", async () => {
    expect(await createDraft(me.client, actor, { council: " " })).toMatchObject({ ok: false, error: /name/ });
    expect(await createDraft(me.client, actor, { council: "Madeup", areaMethod: "clause_map" })).toMatchObject({ ok: false, error: /Area 2/ });
    const u = await createDraft(me.client, actor, { packId: "CB-Area2" });
    if (!u.ok) throw new Error(u.error);
    const l = await load(u.id);
    expect(l.draft).toMatchObject({ base_pack_id: "CB-Area2", base_version: l.base!.version, area_method: "clause_map", areas: [{ name: "Area 2" }] });
    expect(l.worked).toMatchObject({ pack: null, ready: false });
    expect(await saveAreas(me.client, actor, u.id, { areaMethod: "none" })).toMatchObject({ ok: false });
    expect(await deleteDraft(me.client, actor, u.id)).toEqual({ ok: true });
  });
  it("is saved and listed", async () => expect((await listDrafts(me.client, w.orgA))?.map((d) => [d.id, d.council, d.updates])).toContainEqual([draft, "Madeup", null]));
});

describe("test addresses", () => {
  it("the lookup gives the LEP's own name; a council that has a pack is refused", async () => {
    expect(await addAddress(me.client, actor, replayFetch(["earlwood"]), draft, FIXTURES.earlwood.address)).toMatchObject({ ok: false, error: expect.stringMatching(/already has a rule pack/) });
    expect(await addAddress(me.client, actor, replayFetch(["gerringong"]), draft, FIXTURES.gerringong.address)).toEqual({ ok: true });
    const l = await load();
    expect(l.draft.lep).toBe("Kiama LEP 2011");
    expect(l.draft.test_addresses).toMatchObject([{ lep: "Kiama LEP 2011", zone: "R2 Low Density Residential" }]);
    expect(await addAddress(me.client, actor, replayFetch(["maroubra"]), draft, FIXTURES.maroubra.address)).toMatchObject({ ok: false, error: expect.stringMatching(/This draft is for Kiama LEP 2011/) });
  });
  it("taking the last one off clears the LEP's name again", async () => {
    const id = await newDraft("Second");
    await addAddress(me.client, actor, replayFetch(["gerringong"]), id, FIXTURES.gerringong.address);
    const a = (await load(id)).draft.test_addresses[0].address;
    expect(await removeAddress(me.client, actor, id, a)).toEqual({ ok: true });
    expect((await load(id)).draft).toMatchObject({ lep: null, test_addresses: [] });
    expect(await deleteDraft(me.client, actor, id)).toEqual({ ok: true });
  });
});

describe("finding the documents", () => {
  it("holds its worst case, one at a time, then settles what it cost and keeps the checklist", async () => {
    const s = await startSearch(me.client, w.admin, actor, draft);
    if (!s.ok) throw new Error(s.error);
    expect(await usage(s.usageId)).toMatchObject({ kind: "council", site_id: null, run_id: null, status: "reserved", reserved_aud: 3 });
    expect(await startSearch(me.client, w.admin, actor, draft)).toEqual({ ok: false, error: BUSY });
    const send: ClaudeFn = async () => FINDER_MESSAGE;
    expect(await executeSearch(me.client, w.admin, send, actor, draft, s.id, s.usageId)).toBe("partial");
    const l = await load();
    expect(l.searches[0].result?.documents).toHaveLength(FINDER_ANSWER.documents.length);
    expect(l.searches[0].result?.replacing).toHaveLength(1);
    const cost = await usage(s.usageId);
    expect(cost.status).toBe("settled");
    // 20,000 in, 2,000 out and 4 searches: well under the A$3 held.
    expect(Number(cost.cost_aud)).toBeGreaterThan(0);
    expect(Number(cost.cost_aud)).toBeLessThan(0.6);
  });
  it("one that never reached Claude costs nothing and says so", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await startSearch(me.client, w.admin, actor, draft);
    if (!s.ok) throw new Error(s.error);
    expect(await executeSearch(me.client, w.admin, replay(), actor, draft, s.id, s.usageId)).toBe("failed");
    quiet.mockRestore();
    expect(await usage(s.usageId)).toMatchObject({ status: "released", cost_aud: null });
    const l = await load();
    expect(l.searches[0]).toMatchObject({ status: "failed", result: null });
    expect(l.searches.some((x) => x.result)).toBe(true);
  });
});

describe("documents", () => {
  it("an LEP's pages are suggested free from its own text", async () => {
    const u = await upload(draft, await textPdf(LEP_DOCUMENT));
    if (!u.ok) throw new Error(u.error);
    lep = u.documentId;
    const d = (await load()).documents.find((x) => x.id === lep)!;
    expect(d).toMatchObject({ status: "stored", page_count: 12, title: "Madeup LEP 2020" });
    const s = d.parts[0]!;
    expect(s.parts[0].pages).toEqual(expect.arrayContaining([7, 9]));
    expect(s.topics.map((t) => t.label)).toEqual(expect.arrayContaining(["Land Use Table, Zone R2", "Part 4 Principal development standards"]));
  });
  it("a second with the same name, the same file, or not a PDF is refused, and nothing is left behind", async () => {
    const bytes = await textPdf(LEP_DOCUMENT);
    expect(await upload(draft, bytes)).toMatchObject({ ok: false, error: expect.stringMatching(/already has a document called/) });
    expect(await upload(draft, new TextEncoder().encode("not a pdf"), { title: "Fake" })).toMatchObject({ ok: false, error: expect.stringMatching(/isn't a PDF/) });
    expect(await startCouncilUpload(me.client, actor, draft, { type: "dcp", title: "x.png", mime: "image/png", size: 10 })).toMatchObject({ ok: false });
    expect((await load()).documents).toHaveLength(1);
    expect((await me.client.storage.from(COUNCIL_BUCKET).list(`${w.orgA}/${draft}`)).data).toHaveLength(1);
  });
  it("opens through a short link, recorded first", async () => {
    const o = await openCouncilDocument(me.client, actor, draft, lep);
    expect(o).toMatchObject({ ok: true });
    if (o.ok) expect((await fetch(o.url)).headers.get("content-type")).toBe("application/pdf");
    expect(must(await w.admin.from("audit_log").select("detail").eq("entity_id", lep).eq("action", "export"), "audit")).toHaveLength(1);
  });
});

describe("contributions areas", () => {
  it("are kept apart from the areas the rules differ by, with only this draft's contributions plans", async () => {
    const p = await upload(draft, await blankPdf(2, 500), { type: "contributions", title: "Madeup East Plan" });
    if (!p.ok) throw new Error(p.error);
    const row = { name: "Former East", suburbs: "Eastville, Port Eastville\nEastville", documents: [p.documentId, lep], part: true };
    expect(await saveContributionsAreas(me.client, actor, draft, [{ ...row, suburbs: " " }])).toMatchObject({ ok: false, error: expect.stringMatching(/suburbs in Former East/) });
    expect(await saveContributionsAreas(me.client, actor, draft, [row])).toEqual({ ok: true });
    const area = { name: "Former East", suburbs: ["Eastville", "Port Eastville"], contributions: [p.documentId], part: true };
    expect((await load()).draft.areas).toEqual([area]);
    expect(await saveAreas(me.client, actor, draft, { areaMethod: "suburbs", area: "North: Northville" })).toEqual({ ok: true });
    expect((await load()).draft.areas).toEqual([{ name: "North", suburbs: ["Northville"] }, area]);
    expect(await saveAreas(me.client, actor, draft, { areaMethod: "none" })).toEqual({ ok: true });
    expect(await saveContributionsAreas(me.client, actor, draft, [])).toEqual({ ok: true });
    expect(await removeCouncilDocument(me.client, actor, draft, p.documentId)).toEqual({ ok: true });
  });
  it("a file can be recorded up to 50 MB, and no more", async () => {
    const at = (size: number) => startCouncilUpload(me.client, actor, draft, { type: "dcp", title: "Whole DCP", mime: "application/pdf", size });
    expect(await at(50 * 1024 * 1024 + 1)).toMatchObject({ ok: false, error: expect.stringMatching(/50 MB/) });
    const r = await at(50 * 1024 * 1024);
    if (!r.ok) throw new Error(r.error);
    expect((await me.client.from("council_documents").update({ size_bytes: 50 * 1024 * 1024 + 1 }).eq("id", r.documentId)).error).not.toBeNull();
    expect(await removeCouncilDocument(me.client, actor, draft, r.documentId)).toEqual({ ok: true });
    expect((await w.admin.storage.getBucket(COUNCIL_BUCKET)).data?.file_size_limit).toBe(50 * 1024 * 1024);
    expect((await w.admin.storage.getBucket("site-documents")).data?.file_size_limit).toBe(20 * 1024 * 1024);
  });
});

describe("reading", () => {
  it("shows the cost first, and refuses pages that aren't there or are too many", async () => {
    expect(await estimateRead(me.client, w.admin, count, actor, draft, lep, "7, 9")).toEqual({ ok: true, pages: "7, 9", count: 2, usualAud: expect.any(Number), mostAud: expect.any(Number) });
    for (const pages of ["", "7-13", "abc"]) expect(await estimateRead(me.client, w.admin, count, actor, draft, lep, pages), pages).toMatchObject({ ok: false });
    // Nothing is held or recorded for an estimate.
    expect((await load()).reads).toEqual([]);
  });
  it("won't start for more than was shown", async () => expect(await startCouncilRead(me.client, w.admin, count, actor, draft, lep, "7, 9", 0.01)).toMatchObject({ ok: false, error: expect.stringMatching(/Check the cost again/) }));
  it("reads the chosen pages, settles the actual cost, and leaves only the exception to a person", async () => {
    const s = await startCouncilRead(me.client, w.admin, count, actor, draft, lep, "7, 9", 99);
    if (!s.ok) throw new Error(s.error);
    expect(await startCouncilRead(me.client, w.admin, count, actor, draft, lep, "7", 99)).toEqual({ ok: false, error: BUSY });
    expect(await removeCouncilDocument(me.client, actor, draft, lep)).toEqual({ ok: false, error: BUSY });
    expect(await executeCouncilRead(me.client, w.admin, replay(ANSWER), actor, draft, s.id, s.usageId)).toBe("ok");
    expect(await usage(s.usageId)).toMatchObject({ kind: "council", status: "settled" });
    const l = await load();
    expect(l.worked.items.filter((i) => i.state === "open").map((i) => [i.what, i.why, i.page])).toEqual([["Max building height", "mismatch", 9]]);
    expect(l.worked).toMatchObject({ ready: false, counts: { byChecks: 7 } });
  });
  it("one that stopped without finishing is closed, so the next can start", async () => {
    const s = await startCouncilRead(me.client, w.admin, count, actor, draft, lep, "7", 99);
    if (!s.ok) throw new Error(s.error);
    const later = new Date(Date.now() + 3 * 3_600_000);
    expect((await loadDraft(me.client, actor, draft, later))!.reads.at(-1)).toMatchObject({ status: "failed" });
    const next = await startSearch(me.client, w.admin, actor, draft, later);
    if (!next.ok) throw new Error(next.error);
    expect(must(await me.client.from("council_reads").select("status").eq("id", s.id).single(), "read").status).toBe("failed");
    await executeSearch(me.client, w.admin, async () => FINDER_MESSAGE, actor, draft, next.id, next.usageId);
  });
});

describe("everything at once", () => {
  const PLAN_ANSWER = (name: string, suburbs: string[]) => ({
    document: { title: name, version: null }, rules: [], none: [], permissions: [], majorRoads: null, elsewhere: [], unreadable: [],
    levies: [{ type: "percent", bands: [{ upTo: 100_000, percent: 0 }, { percent: 1 }], amount: null, applies: "All land", clause: "2", quotes: [{ page: 1, quote: "Up to and including $100,000 | Nil" }, { page: 1, quote: "More than $100,000 | 1%" }] }],
    land: { whole: false, name, suburbs, partly: [], quotes: [{ page: 1, quote: `applies to all land in ${name}` }], otherPlans: [] },
  });
  const plan = (name: string, suburbs: string) => textPdf([`${name} Section 7.12 Contributions Plan 2024\nEffective 1 July 2024\nThis plan applies to all land in ${name}.\nUp to and including $100,000 Nil\nMore than $100,000 1%\n${suburbs}\n${"Made-up words, for testing only. ".repeat(6)}`]);
  const drop = async (id: string, name: string, bytes: Uint8Array) => {
    const s = await startCouncilUpload(me.client, actor, id, { name, mime: "application/pdf", size: bytes.length });
    if (!s.ok) throw new Error(s.error);
    await fetch(s.url, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Uint8Array(bytes) });
    const f = await finishCouncilUpload(me.client, actor, id, s.documentId, name);
    if (!f.ok) throw new Error(f.error);
    return { ...f, id: s.documentId };
  };
  const answer: ClaudeFn = async (req) => {
    const said = JSON.stringify(req.messages);
    const a = said.includes("Easton Section") ? PLAN_ANSWER("Easton", ["Port Easton"]) : said.includes("Westing Section") ? PLAN_ANSWER("Westing", ["Westville"]) : ANSWER;
    return replay(a)(req);
  };
  /** The suburb service, down. */
  const noSuburbs = (async () => new Response("", { status: 503 })) as FetchFn;
  let id: string;
  const run = async (started: { id: string; usageId: string }[], send: ClaudeFn = answer) => Promise.all(started.map((s) => executeCouncilRead(me.client, w.admin, send, actor, id, s.id, s.usageId)));
  beforeAll(async () => {
    id = await newDraft("Madeup Everything");
  });

  it("drops in files with any names: each says what it is, and it can be corrected", async () => {
    const [a, b, c] = [await drop(id, "scan0001.pdf", await textPdf(LEP_DOCUMENT)), await drop(id, "download (3).pdf", await plan("Easton", "Port Easton")), await drop(id, "x.pdf", await plan("Westing", "Westville"))];
    expect([a, b, c].map((x) => [x.type, x.title])).toEqual([["lep", "Madeup Local Environmental Plan 2020"], ["contributions", "Easton Section 7.12 Contributions Plan 2024"], ["contributions", "Westing Section 7.12 Contributions Plan 2024"]]);
    const l = await load(id);
    expect(l.documents[1]).toMatchObject({ version_label: "Effective 1 July 2024", found: { from: "text", land: { page: 1 } } });
    expect(l.decided.contributions).toMatchObject({ waiting: true });
    expect(await correctDocument(me.client, actor, id, c.id, { type: "dcp", title: "Westing DCP" })).toEqual({ ok: true });
    expect((await load(id)).documents[2]).toMatchObject({ type: "dcp", title: "Westing DCP" });
    expect(await correctDocument(me.client, actor, id, c.id, { type: "contributions", title: a.title })).toMatchObject({ ok: false, error: expect.stringMatching(/already has/) });
    expect(await correctDocument(me.client, actor, id, c.id, { type: "contributions", title: c.title })).toEqual({ ok: true });
  });
  it("the pages it chose can be changed, and changed back", async () => {
    const doc = (await load(id)).documents[0];
    expect(await choosePages(me.client, actor, id, doc.id, "2-99")).toMatchObject({ ok: false });
    expect(await choosePages(me.client, actor, id, doc.id, "7, 9")).toEqual({ ok: true });
    expect((await load(id)).input.documents[0].parts!.parts).toEqual([{ topics: ["Pages you chose"], pages: [7, 9] }]);
  });
  it("the account's limit is named, and nothing is held", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const limit = async () => {
      throw Object.assign(new Error("400 You have reached your specified workspace API usage limits. You will regain access on 2027-01-01"), { status: 400 });
    };
    expect(await estimateAll(me.client, w.admin, limit, actor, id, "chosen")).toMatchObject({ ok: false, error: expect.stringMatching(/spending limit in the Anthropic Console/) });
    quiet.mockRestore();
    expect((await load(id)).progress).toBeNull();
  });
  it("one total for every document, and only that total can be agreed to", async () => {
    const e = await estimateAll(me.client, w.admin, count, actor, id, "chosen");
    if (!e.ok) throw new Error(e.error);
    expect(e).toMatchObject({ batches: 3, pages: 4, documents: 3 });
    expect(await continueReading(me.client, w.admin, actor, id, true)).toMatchObject({ ok: false });
    expect(await agreeToRead(me.client, actor, id, e.mostAud - 0.01)).toMatchObject({ ok: false, error: expect.stringMatching(/Check the cost again/) });
    expect(await agreeToRead(me.client, actor, id, e.mostAud)).toEqual({ ok: true });
    expect((await load(id)).progress).toMatchObject({ total: 3, left: 3, next: [0, 1, 2] });
    const every = await estimateAll(me.client, w.admin, count, actor, id, "every");
    expect(every).toMatchObject({ ok: true, pages: 14 });
    // The new estimate takes the old approval's place until it's agreed to.
    expect((await load(id)).progress).toBeNull();
    const again = await estimateAll(me.client, w.admin, count, actor, id, "chosen");
    if (!again.ok) throw new Error(again.error);
    await agreeToRead(me.client, actor, id, again.mostAud);
  });
  it("runs up to three at once, never one twice, and stops where the service refuses", async () => {
    const [one, two] = await Promise.all([continueReading(me.client, w.admin, actor, id, false), continueReading(me.client, w.admin, actor, id, false)]);
    if (!one.ok || !two.ok) throw new Error("not started");
    const started = [...one.started, ...two.started];
    expect(started).toHaveLength(3);
    expect(await startCouncilRead(me.client, w.admin, count, actor, id, (await load(id)).documents[0].id, "7", 99)).toEqual({ ok: false, error: BUSY });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const refuse: ClaudeFn = async () => {
      throw new Error("400 You have reached your specified workspace API usage limits.");
    };
    await run(started.slice(0, 2));
    await run(started.slice(2), refuse);
    quiet.mockRestore();
    expect((await load(id)).progress).toMatchObject({ done: 2, left: 1, failed: 0, stopped: expect.stringMatching(/spending limit/) });
    expect(await continueReading(me.client, w.admin, actor, id, false)).toMatchObject({ ok: false, error: expect.stringMatching(/spending limit/) });
    const more = await continueReading(me.client, w.admin, actor, id, true);
    if (!more.ok) throw new Error(more.error);
    expect(more.started).toHaveLength(1);
    await run(more.started);
    expect((await load(id)).progress).toMatchObject({ done: 3, left: 0, next: [], stopped: null });
    expect(await estimateAll(me.client, w.admin, count, actor, id, "chosen")).toMatchObject({ ok: false, error: expect.stringMatching(/has been read/) });
  });
  it("then says which plan applies where; a doubt is shown and holds nothing, and a person's answer and the app's can replace each other", async () => {
    const l = await load(id);
    expect(l.decided).toMatchObject({ method: "none", areas: [{ name: "Easton", suburbs: ["Port Easton"] }, { name: "Westing", suburbs: ["Westville"] }] });
    expect(l.decided.contributions).toMatchObject({ by: "app", doubts: [expect.stringMatching(/suburb list couldn't be read/)] });
    expect(l.worked.notes.join()).toMatch(/suburb list couldn't be read/);
    expect(l.worked.problems.join()).not.toMatch(/contribution/i);
    expect(l.worked.pack!.contributions.filter((c) => c.area).map((c) => c.area!.name).sort()).toEqual(["Easton", "Westing"]);
    expect(await confirmAreas(me.client, actor, id, "contributions")).toEqual({ ok: true });
    const sure = await load(id);
    expect(sure.decided.contributions).toMatchObject({ by: "person", doubts: [] });
    expect(sure.worked.notes.join()).not.toMatch(/suburb list/);
    // Opening the page reads what each plan says about itself, once.
    const plans = async () => (await load(id)).documents.filter((d) => d.type === "contributions");
    expect((await load(id)).worked.notes.join()).toMatch(/its text couldn't be checked/);
    await keepPlanFacts(w.users.aAnalyst1.client, { userId: w.users.aAnalyst1.id, orgId: w.orgA, role: "analyst" }, id, noSuburbs);
    expect((await plans()).every((d) => !d.found?.plan)).toBe(true);
    await keepPlanFacts(me.client, actor, id, noSuburbs);
    const read = await plans();
    expect(read.length).toBeGreaterThan(0);
    expect(read.every((d) => d.found?.plan)).toBe(true);
    expect((await load(id)).worked.notes.join()).not.toMatch(/its text couldn't be checked/);
    await keepPlanFacts(me.client, actor, id, noSuburbs);
    expect((await plans()).map((d) => d.updated_at)).toEqual(read.map((d) => d.updated_at));
    expect(await resetAreas(me.client, actor, id, "contributions")).toEqual({ ok: true });
    expect((await load(id)).decided.contributions.by).toBe("app");
  });
  it("a corrected title keeps the decisions made on the document's rules", async () => {
    const l = await load(id);
    const open = l.worked.items.find((i) => i.state === "open" && i.kind === "rule")!;
    expect(await decide(me.client, actor, id, open.key, { action: "accept" })).toEqual({ ok: true });
    expect(await correctDocument(me.client, actor, id, l.documents[0].id, { type: "lep", title: "Madeup LEP, renamed" })).toEqual({ ok: true });
    const after = (await load(id)).worked.items.find((i) => i.kind === "rule" && i.what === open.what && i.state === "reviewed");
    expect(after).toMatchObject({ document: "Madeup LEP, renamed" });
    expect(await correctDocument(me.client, actor, id, l.documents[0].id, { type: "dcp", title: "Madeup LEP, renamed" })).toMatchObject({ ok: false, error: expect.stringMatching(/has been read as this type/) });
    expect(await deleteDraft(me.client, actor, id)).toEqual({ ok: true });
  });
});

describe("deciding", () => {
  const open = async () => (await load()).worked.items.find((i) => i.state === "open")!;
  it("accepting is the check: Confirmed, with the reviewer's name; undo opens it again", async () => {
    ok(await w.admin.from("memberships").update({ display_name: "Test Admin" }).eq("user_id", me.id).eq("org_id", w.orgA), "name");
    const i = await open();
    expect(await decide(me.client, actor, draft, i.key, { action: "dismiss" })).toMatchObject({ ok: false, error: expect.stringMatching(/false alarm/) });
    expect(await decide(me.client, actor, draft, i.key, { action: "accept" })).toEqual({ ok: true });
    const l = await load();
    expect(l.worked).toMatchObject({ ready: true, counts: { byYou: 1, openTested: 0 }, problems: [] });
    expect(l.worked.pack!.rules.find((r) => r.id === "height")).toMatchObject({ status: "Confirmed", source: expect.stringMatching(/^Madeup LEP 2020, page 9, reviewed by Test Admin, /) });
    expect(await decide(me.client, actor, draft, i.key, null)).toEqual({ ok: true });
    expect((await open()).key).toBe(i.key);
    expect(await decide(me.client, actor, draft, "r:nothing", { action: "accept" })).toMatchObject({ ok: false });
  });
  it("two people at once: the second is told, and nothing is lost", async () => {
    const d = (await load()).draft;
    ok(await me.client.from("council_drafts").update({ council: "Madeup" }).eq("id", draft), "someone else");
    expect(await guardedUpdate(me.client, "council_drafts", draft, d.updated_at, { decisions: {} })).toBe(false);
    expect(DRAFT_CONFLICT).toMatch(/Reload/);
  });
  it("no pack version, site or result comes from any of it", async () => expect(must(await w.admin.from("rule_pack_versions").select("id").eq("org_id", w.orgA), "versions")).toEqual([]));
});

describe("who may", () => {
  it("only an Admin with 2FA, in their own organisation", async () => {
    for (const [name, u, org, role] of [["analyst", w.users.aAnalyst1, w.orgA, "analyst"], ["viewer", w.users.aViewer, w.orgA, "viewer"]] as const) {
      const a: Actor = { userId: u.id, orgId: org, role };
      expect(await createDraft(u.client, a, { council: "Theirs" }), name).toMatchObject({ ok: false });
      expect(await loadDraft(u.client, a, draft), name).toBeNull();
      // Claiming to be an Admin doesn't help: the database refuses too.
      expect(await loadDraft(u.client, { ...a, role: "admin" }, draft), name).toBeNull();
      expect(await createDraft(u.client, { ...a, role: "admin" }, { council: "Theirs" }), name).toMatchObject({ ok: false });
      for (const t of ["council_drafts", "council_documents", "council_reads", "council_searches"]) expect((await u.client.from(t).select("id")).data ?? [], `${name} ${t}`).toEqual([]);
      expect((await u.client.storage.from(COUNCIL_BUCKET).list(`${w.orgA}/${draft}`)).data ?? [], name).toEqual([]);
    }
    const b = w.users.bAdmin;
    expect(await loadDraft(b.client, { userId: b.id, orgId: w.orgB, role: "admin" }, draft)).toBeNull();
    expect(await deleteDraft(b.client, { userId: b.id, orgId: w.orgB, role: "admin" }, draft)).toEqual({ ok: false, error: NO_DRAFT });
  });
});

describe("removing", () => {
  it("a document goes with its reads and rules; a draft with its files", async () => {
    expect(await upload(draft, await blankPdf(3), { type: "dcp", title: "Scanned DCP" })).toMatchObject({ ok: true, pages: 3 });
    expect((await load()).documents.find((d) => d.title === "Scanned DCP")).toMatchObject({ scanned_pages: [1, 2, 3], parts: [{ topics: [], parts: [] }] });
    expect(await removeCouncilDocument(me.client, actor, draft, lep)).toEqual({ ok: true });
    expect((await load()).reads).toEqual([]);
    expect(await deleteDraft(me.client, actor, draft)).toEqual({ ok: true });
    expect((await w.admin.storage.from(COUNCIL_BUCKET).list(`${w.orgA}/${draft}`)).data).toEqual([]);
    expect(await loadDraft(me.client, actor, draft)).toBeNull();
    // What was spent stays on the books.
    expect(must(await w.admin.from("api_usage").select("id").eq("org_id", w.orgA).eq("kind", "council"), "usage").length).toBeGreaterThan(0);
  });
});
