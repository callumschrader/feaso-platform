/**
 * Contributions, quotes and lender terms (Package C2a), against STAGING with
 * a replayed Claude: saving, applying with before and after, Undo, readings,
 * and who may read or change them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPRAISAL_ANSWER, QUOTE_ANSWER, TERMS_ANSWER } from "@/lib/documents/test-documents";
import type { StepDocument } from "@/lib/sites/document-review";
import { executeRead, startRead } from "@/lib/sites/document-run";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { applyAppraisal, applyQuote, applyTerms, previewContributions, previewQuote, previewTerms, removeAppraisal, saveContributions, setAsideReading, undoContributions, undoQuote, undoTerms } from "@/lib/sites/money-run";
import { draftOfQuote, readApplied } from "@/lib/sites/quotes";
import { draftOf } from "@/lib/sites/lender";
import { readContributions } from "@/lib/sites/contributions";
import { requestHash } from "@/lib/sites/results";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { CONFLICT, type Actor } from "@/lib/sites/save";
import { blankPdf, count, replay, upload } from "./document-fixtures";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string;
const actor = (u: TestUser, role: Actor["role"], org = w.orgA): Actor => ({ userId: u.id, orgId: org, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const bundle = async () => (await loadSiteBundle(db(), site, { includeResearch: true }))!;
const token = async () => versionToken(await bundle());
const inputs = async () => (await bundle()).scenario!.inputs as Record<string, unknown>;
const hash = async () => requestHash(buildEngineRequest(await bundle()));
const BASE = { purchase: 1650000, buildRate: 3400, gfaEach: 180, contrib: 33000, external: 80000, extras: 0, priceOverride: 2400000 };
const DEMO = { scope: "demolition", amount: 24200, gst: "inc", floorArea: null, issued: "2026-12-01", expires: "2027-03-01", includes: [], hazmat: { mode: "allowance", cost: 8000 }, allowance: null };
const TERMS = { lender: "Example Lending Pty Ltd", limit: 2400000, lcr: 65, lcrBasis: "incl_finance", lvr: 70, lvrBasis: "grv_ex_gst", rate: 9.5, estabPct: 1.5, linePct: 0.5, fees: [], term: 24, presales: null, equity: null, conditions: [], issued: "2026-12-10", expires: "2027-06-30" };

beforeAll(async () => {
  w = await createWorld();
  const r = await createShared(db(), me(), { name: "Money", address: "43 Prince Edward Avenue, Earlwood" });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
  const b = (await loadSiteBundle(w.admin, site, { includeResearch: false }))!;
  must(await w.admin.from("scenarios").update({ inputs: { ...(b.scenario!.inputs as object), ...BASE } }).eq("id", b.scenario!.id).select("id"), "inputs");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("contributions", () => {
  it("an itemised list sets the total and is kept with its sources", async () => {
    const items = [
      { id: "council", label: "Council s7.11", amount: 20000, basis: "fixed", source: "Council's contributions plan", sourceUrl: null, checked: "2026-12-21" },
      { id: "hpc", label: "Housing and Productivity Contribution", amount: 10833, basis: "fixed", source: "HPC Order 2024", sourceUrl: "https://www.planning.nsw.gov.au/", checked: "2026-12-21" },
      { id: "bond", label: "Footpath bond", amount: 5000, basis: "bond", source: "Council fees", sourceUrl: null, checked: "2026-12-21" },
    ];
    expect(await saveContributions(db(), me(), site, await token(), { items })).toEqual({ ok: true });
    expect((await inputs()).contrib).toBe(30833);
    expect((await bundle()).scenario!.contributions).toMatchObject({ items: [{ id: "council" }, { id: "hpc" }, { id: "bond" }], by: w.users.aAnalyst1.id });
  });

  it("from an older page, or by someone who can't edit, it's refused", async () => {
    const old = await token();
    const one = { items: [{ id: "council", label: "Council s7.11", amount: 25000, basis: "fixed", source: "Council's contributions plan", sourceUrl: null, checked: "2026-12-21" }] };
    expect(await saveContributions(db(), me(), site, old, one)).toEqual({ ok: true });
    expect(await saveContributions(db(), me(), site, old, one)).toMatchObject({ ok: false, error: CONFLICT });
    for (const [u, role] of [[w.users.aAnalyst2, "analyst"], [w.users.aViewer, "viewer"]] as const) {
      const r = await saveContributions(u.client, actor(u, role), site, await token(), one);
      expect(r.ok).toBe(false);
    }
  });
});

describe("quotes", () => {
  it("before and after come first; Apply writes the quote and its hazmat allowance; Undo puts back the request", async () => {
    const start = await hash();
    const p = await previewQuote(db(), me(), site, await token(), { draft: DEMO });
    expect(p).toMatchObject({ ok: true, before: expect.objectContaining({ maxOffer: expect.anything() }), after: expect.objectContaining({ maxOffer: expect.anything() }) });
    expect(await applyQuote(db(), me(), site, await token(), { draft: DEMO })).toEqual({ ok: true });
    expect((await inputs()).demo).toBe(22000);
    const q = (await bundle()).quotes!;
    expect(q).toEqual([expect.objectContaining({ scope: "demolition", status: "applied", amount_ex_gst: 22000 })]);
    expect(JSON.stringify((await bundle()).site.checks)).toContain("asbestos");
    const u = await undoQuote(db(), me(), site, await token(), q[0].id);
    expect(u).toMatchObject({ ok: true });
    expect(await hash()).toBe(start);
    expect((await bundle()).quotes![0].status).toBe("withdrawn");
  });

  it("a second applied quote replaces the first", async () => {
    await applyQuote(db(), me(), site, await token(), { draft: { ...DEMO, hazmat: { mode: "included" } } });
    await applyQuote(db(), me(), site, await token(), { draft: { ...DEMO, amount: 30000, gst: "ex", hazmat: { mode: "included" } } });
    const live = (await bundle()).quotes!.filter((q) => q.status === "applied");
    expect(live).toHaveLength(1);
    expect((await inputs()).demo).toBe(30000);
    expect((await bundle()).quotes!.some((q) => q.status === "superseded")).toBe(true);
  });

  it("Viewers can't read quotes; another Analyst can read but not apply", async () => {
    expect((await w.users.aViewer.client.from("quotes").select("id").eq("site_id", site)).data).toEqual([]);
    expect((await w.users.aAnalyst2.client.from("quotes").select("id").eq("site_id", site)).data!.length).toBeGreaterThan(0);
    const r = await applyQuote(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, await token(), { draft: DEMO });
    expect(r.ok).toBe(false);
    const raw = await w.users.aAnalyst2.client.from("quotes").insert({ org_id: w.orgA, site_id: site, created_by: w.users.aAnalyst2.id, scope: "build", status: "received" });
    expect(raw.error).not.toBeNull();
  });
});

describe("lender terms", () => {
  it("before and after show the solved share; Apply writes lvr, rate and estab; Undo restores them", async () => {
    const before = await inputs();
    const p = await previewTerms(db(), me(), site, await token(), { draft: TERMS });
    expect(p).toMatchObject({ ok: true, solved: { share: expect.any(Number), binding: expect.any(String) } });
    expect(await applyTerms(db(), me(), site, await token(), { draft: TERMS })).toEqual({ ok: true });
    const b = await bundle();
    expect(b.scenario!.lender_terms_id).toBe(b.lenderTerms![0].id);
    expect(b.lenderTerms![0]).toMatchObject({ lender: "Example Lending Pty Ltd", interest_rate_pct: 9.5 });
    expect((await inputs()).rate).toBe(9.5);
    expect(await undoTerms(db(), me(), site, await token())).toMatchObject({ ok: true });
    const after = await inputs();
    for (const k of ["lvr", "rate", "estab"]) expect(after[k]).toEqual(before[k]);
    expect((await bundle()).scenario!.lender_terms_id).toBeNull();
  });
});

describe("readings", () => {
  const read = async (answer: unknown, kind: "quote" | "term_sheet" | "appraisal") => {
    const u = await upload(db(), me(), site, await blankPdf(2), kind);
    if (!u.ok) throw new Error(u.error);
    const r = await startRead(db(), w.admin, count, me(), site, u.documentId!, "");
    if (!r.ok) throw new Error(r.error);
    expect(await executeRead(db(), w.admin, replay(answer), me(), site, r.runId, r.usageId)).not.toBe("failed");
    return r.runId;
  };
  const step = async (runId: string) => must(await w.admin.from("research_runs").select("step_document").eq("id", runId).single(), "run").step_document as unknown as StepDocument;

  it("a quote is read without names or contacts, and nothing on the site changes until it's applied", async () => {
    const start = await hash();
    const runId = await read(QUOTE_ANSWER, "quote");
    const s = await step(runId);
    expect(s.money?.quote?.total?.value).toBe(38500);
    expect(JSON.stringify(s)).not.toMatch(/Testperson|0400 111 222|jt@example|12 345 678 901/);
    expect(await hash()).toBe(start);
    const draft = { ...DEMO, amount: 38500, gst: "inc", hazmat: { mode: "included" }, expires: null };
    expect(await applyQuote(db(), me(), site, await token(), { draft, runId })).toEqual({ ok: true });
    expect((await step(runId)).review?.items[0].decision).toBe("applied");
    const q = (await bundle()).quotes!.find((x) => x.run_id === runId)!;
    expect(q).toMatchObject({ amount_stated: 38500, gst_basis: "inc", amount_ex_gst: 35000, issued_on: "2026-12-01" });
    expect(q.inclusions).toEqual(["Site fencing", "Made-Up Demolitions Pty Ltd [removed] will cap services"]);
    expect(s.money?.quote?.contractor).toBe("Made-Up Demolitions Pty Ltd [removed]");
    // A reading is applied once.
    expect((await applyQuote(db(), me(), site, await token(), { draft, runId })).ok).toBe(false);
  });

  it("an appraisal is applied as evidence: the price and the request stay, Viewers see figures only, and it comes off again (D2)", async () => {
    const start = await hash();
    const runId = await read(APPRAISAL_ANSWER, "appraisal");
    expect(JSON.stringify(await step(runId))).not.toMatch(/Testperson|0400 111 222|Made-Up Realty/);
    const request = { runId, kind: "agent", value: 2_600_000, low: 2_500_000, high: 2_700_000, gfa: 190, issued: "2026-12-01" };
    expect(await applyAppraisal(db(), me(), site, await token(), { ...request, issued: null })).toMatchObject({ ok: false, errors: [expect.stringMatching(/^Date/)] });
    expect((await applyAppraisal(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, await token(), request)).ok).toBe(false);
    expect(await applyAppraisal(db(), me(), site, await token(), request)).toEqual({ ok: true });
    expect(await hash()).toBe(start);
    expect((await bundle()).scenario!.appraisal).toMatchObject({ kind: "agent", value: 2_600_000, productGfa: 180, runId, by: w.users.aAnalyst1.id });
    expect((await step(runId)).review?.items[0].decision).toBe("applied");
    expect((await applyAppraisal(db(), me(), site, await token(), request)).ok).toBe(false);
    expect(await removeAppraisal(db(), me(), site, await token())).toEqual({ ok: true });
    expect((await bundle()).scenario!.appraisal).toBeNull();
  });

  it("a term sheet keeps the lender's name; setting it aside changes nothing", async () => {
    const start = await hash();
    const runId = await read(TERMS_ANSWER, "term_sheet");
    expect((await step(runId)).money?.terms?.lender).toBe("Example Lending Pty Ltd");
    expect(await setAsideReading(db(), me(), site, await token(), runId)).toEqual({ ok: true });
    expect((await step(runId)).review?.items[0].decision).toBe("rejected");
    expect(await hash()).toBe(start);
  });
});

describe("amend (C2a preview feedback)", () => {
  it("contributions: preview, amend, history, and Undo one save at a time", async () => {
    const before = (await inputs()).contrib;
    const list = readContributions((await bundle()).scenario!.contributions)!;
    const items = list.items.map((i, n) => (n === 0 ? { ...i, amount: i.amount + 1000 } : i));
    const p = await previewContributions(db(), me(), site, await token(), { items });
    expect(p).toMatchObject({ ok: true, notes: [expect.stringMatching(/→/)] });
    expect(await saveContributions(db(), me(), site, await token(), { items })).toEqual({ ok: true });
    const now = readContributions((await bundle()).scenario!.contributions)!;
    expect(now.changes![0]).toMatch(/→/);
    expect(now.history![0].items).toEqual(list.items);
    expect((await inputs()).contrib).toBe((before as number) + 1000);
    expect(await undoContributions(db(), me(), site, await token())).toMatchObject({ ok: true });
    expect((await inputs()).contrib).toBe(before);
    expect(readContributions((await bundle()).scenario!.contributions)!.items).toEqual(list.items);
    const other = await undoContributions(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, await token());
    expect(other.ok).toBe(false);
  });

  it("quotes: Amend writes a new version linked to the old; Undo steps back to it; a quote from a reading is marked edited", async () => {
    const live = () => bundle().then((b) => b.quotes!.filter((q) => q.status === "applied"));
    const [first] = await live();
    const draft = draftOfQuote(first);
    const amended = { ...draft, amount: (draft.amount ?? 0) + 2200, expires: "2027-04-30" };
    const p = await previewQuote(db(), me(), site, await token(), { draft: amended, amends: first.id });
    expect(p).toMatchObject({ ok: true });
    expect((p as { notes: string[] }).notes.join(" ")).toMatch(/Amount .* → /);
    expect(await applyQuote(db(), me(), site, await token(), { draft: amended, amends: first.id, inclusions: ["Site fencing"], exclusions: [] })).toEqual({ ok: true });
    const [second] = await live();
    const rec = readApplied(second.applied)!;
    expect(rec).toMatchObject({ previous: first.id, edited: true });
    expect(rec.changes).toEqual(expect.arrayContaining([expect.stringMatching(/^Amount/), expect.stringMatching(/^Valid until/)]));
    expect(second).toMatchObject({ run_id: first.run_id, expires_on: "2027-04-30", inclusions: ["Site fencing"] });
    // Changing what it's for isn't an amend.
    const wrongScope = await applyQuote(db(), me(), site, await token(), { draft: { ...amended, scope: "build", includes: [] }, amends: second.id });
    expect(wrongScope).toMatchObject({ ok: false, error: expect.stringMatching(/Undo it and enter a new one/) });
    expect(await undoQuote(db(), me(), site, await token(), second.id)).toMatchObject({ ok: true });
    const [back] = await live();
    expect(back.id).toBe(first.id);
    expect((await inputs()).demo).toBe(first.amount_ex_gst);
    // Someone who can't edit the site can't amend.
    const r = await applyQuote(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), site, await token(), { draft: amended, amends: first.id });
    expect(r.ok).toBe(false);
  });

  it("lender terms: Amend links the versions; Undo steps back to the earlier terms, then the defaults", async () => {
    const start = await inputs();
    expect(await applyTerms(db(), me(), site, await token(), { draft: TERMS })).toEqual({ ok: true });
    const one = (await bundle()).scenario!.lender_terms_id!;
    const t1 = (await bundle()).lenderTerms!.find((t) => t.id === one)!;
    expect(await applyTerms(db(), me(), site, await token(), { draft: { ...draftOf(t1), rate: 8.75 }, amends: one })).toEqual({ ok: true });
    const b = await bundle();
    const t2 = b.lenderTerms!.find((t) => t.id === b.scenario!.lender_terms_id)!;
    expect(readApplied(t2.applied)).toMatchObject({ previous: one, changes: ["Rate 9.5% → 8.75%"] });
    expect(readApplied(t2.applied)!.edited).toBeFalsy();
    expect((await inputs()).rate).toBe(8.75);
    expect(await undoTerms(db(), me(), site, await token())).toMatchObject({ ok: true });
    expect((await bundle()).scenario!.lender_terms_id).toBe(one);
    expect((await inputs()).rate).toBe(9.5);
    expect(await undoTerms(db(), me(), site, await token())).toMatchObject({ ok: true });
    expect((await bundle()).scenario!.lender_terms_id).toBeNull();
    expect((await inputs()).rate).toEqual(start.rate);
  });
});
