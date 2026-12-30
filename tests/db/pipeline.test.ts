/**
 * The Sites pipeline (Package A3) against STAGING, as each role: archive and
 * restore, the saved count and recommendation, who sees what, and that
 * loading the list never runs the engine or the pathway evaluator.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runFeasibility } from "@/lib/engine/index";
import { evaluatePathways } from "@/lib/pathways/evaluate";
import { replayFetch } from "@/lib/planning/test-fetch";
import { versionToken } from "@/lib/sites/edit";
import { siteGates } from "@/lib/sites/gates";
import { parseListQuery } from "@/lib/sites/list";
import { readListBlock } from "@/lib/sites/list-block";
import { loadSiteBundle } from "@/lib/sites/load";
import { loadPipeline } from "@/lib/sites/pipeline";
import { decideProposal, runPlanningLookup } from "@/lib/sites/planning-run";
import { applyRecalc, figuresKey, planRecalc } from "@/lib/sites/recalc";
import { evaluateSite } from "@/lib/sites/results";
import { moveStage, NOT_ALLOWED, NOT_FOUND, refreshListBlock, saveEdit, setVariation, storeResults, type Actor } from "@/lib/sites/save";
import { currencyOf } from "@/lib/sites/staleness";
import { seedFeasoSites } from "./feaso-fixtures";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

vi.mock("@/lib/engine/index", async (load) => {
  const real = await load<typeof import("@/lib/engine/index")>();
  return { ...real, runFeasibility: vi.fn(real.runFeasibility) };
});
vi.mock("@/lib/pathways/evaluate", async (load) => {
  const real = await load<typeof import("@/lib/pathways/evaluate")>();
  return { ...real, evaluatePathways: vi.fn(real.evaluatePathways) };
});

let w: World;
let site: string; // Earlwood, looked up: a rule pack covers it
const fast = { backoffMs: 0, attempts: 1 };
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const token = async (db: SupabaseClient, id: string) => versionToken((await loadSiteBundle(db, id, { includeResearch: false }))!);
const row = async (id: string) => must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>;
const resultsOf = async (id: string) => (await loadSiteBundle(w.admin, id, { includeResearch: true }))!.scenario!.results as Record<string, unknown>;
const list = (u: TestUser, role: Actor["role"], stage?: string, org = w.orgA) => loadPipeline(u.client, w.admin, { orgId: org, role, userId: u.id }, parseListQuery({ stage }));
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
  const r = await createShared(db(), me(), { name: "Earlwood A3", address: "43 Prince Edward Ave, Earlwood" });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
  const looked = await runPlanningLookup(db(), me(), site, replayFetch(["earlwood"]), fast);
  if (!looked.ok) throw new Error(looked.error);
});
afterAll(async () => {
  await destroyWorld(w);
});

/** The saved count equals what the site's own pages work out, and is marked current. */
async function expectCurrent(id: string, what: string) {
  const b = (await loadSiteBundle(w.admin, id, { includeResearch: true }))!;
  const block = readListBlock((b.scenario!.results as Record<string, unknown>).list);
  expect(block?.toResolve, what).toBe(siteGates(b, evaluateSite(b)).resolve.count);
  expect((await currencyOf(w.admin, [id])).get(id), what).toEqual({ results: true, list: true });
}

describe("the saved count and recommendation", () => {
  it("are current after each kind of write", async () => {
    await expectCurrent(site, "new site and lookup");
    expect(await saveEdit(db(), me(), site, await token(db(), site), "costs", { inputs: { purchase: 1800000 } })).toEqual({ ok: true });
    await expectCurrent(site, "save");
    // A sale price, so the pathway options can be ranked.
    expect(await saveEdit(db(), me(), site, await token(db(), site), "sales", { price: { choice: "typed", price: 2600000, gfa: 154, reason: "Agent's advice" } })).toEqual({ ok: true });
    await expectCurrent(site, "price");
    // The zone is changed by hand, so a second lookup fills nothing there: it waits as a difference, and the count follows.
    expect(await saveEdit(db(), me(), site, await token(db(), site), "site", { site: { zone: "R3 Medium Density Residential" } })).toEqual({ ok: true });
    const again = await runPlanningLookup(db(), me(), site, replayFetch(["earlwood"]), fast);
    if (!again.ok) throw new Error(again.error);
    expect(again.pending).toBeGreaterThan(0);
    await expectCurrent(site, "lookup with a difference");
    expect(await decideProposal(db(), me(), site, await token(db(), site), again.runId, "zone", "reject")).toEqual({ ok: true });
    await expectCurrent(site, "rejected difference");
    expect(await saveEdit(db(), me(), site, await token(db(), site), "site", { site: { zone: "R2 Low Density Residential" } })).toEqual({ ok: true });
    await expectCurrent(site, "zone back");
    // The shared site's results were saved by the backfill; a variation saves them again.
    await setVariation(db(), me(), w.a.sharedSite, await token(db(), w.a.sharedSite), "frontage", { clause: "cl 4.6", note: "Narrow" });
    await expectCurrent(w.a.sharedSite, "variation");
  });

  it("the list shows them without running the engine or the evaluator", async () => {
    vi.mocked(runFeasibility).mockClear();
    vi.mocked(evaluatePathways).mockClear();
    const { rows, counts } = await list(w.users.aAnalyst1, "analyst");
    expect(runFeasibility).not.toHaveBeenCalled();
    expect(evaluatePathways).not.toHaveBeenCalled();
    expect(counts.active).toBe(rows.length);
    const r = rows.find((x) => x.id === site)!;
    const block = readListBlock((await resultsOf(site)).list)!;
    expect(block.pathway).not.toBeNull();
    expect(r).toMatchObject({ toResolve: block.toResolve, packed: true, resultsOld: false, listOld: null, pathway: { mark: "Recommended", text: block.pathway!.label } });
    // The mocks are wired: a site page's calculation does count.
    const b = (await loadSiteBundle(w.admin, site, { includeResearch: true }))!;
    siteGates(b, evaluateSite(b));
    expect(runFeasibility).toHaveBeenCalled();
    expect(evaluatePathways).toHaveBeenCalled();
  });

  it("a Viewer gets no count or recommendation, and only shared sites; the other org gets nothing", async () => {
    const { rows } = await list(w.users.aViewer, "viewer");
    expect(rows.map((r) => r.id)).toContain(site);
    expect(rows.map((r) => r.id)).not.toContain(w.a.privateSite);
    expect(rows.every((r) => r.toResolve === null && r.pathway?.mark !== "Recommended")).toBe(true);
    expect((await list(w.users.bAnalyst, "analyst", undefined, w.orgB)).rows.map((r) => r.id)).not.toContain(site);
    expect((await list(w.users.bAnalyst, "analyst")).rows).toEqual([]);
  });

  it("a change the app didn't save shows as out of date", async () => {
    must(await w.admin.from("sites").update({ checks: { "Flood planning area": { s: "Issue", n: "" } } }).eq("id", site).select("id"), "edit");
    const r = (await list(w.users.aAnalyst1, "analyst")).rows.find((x) => x.id === site)!;
    expect(r.listOld).not.toBeNull();
    expect(r).toMatchObject({ toResolve: null, pathway: null });
    expect(await storeResults(w.admin, site)).toBe(true);
    await expectCurrent(site, "stored again");
  });
});

describe("an old count, refreshed by opening the site", () => {
  /** As if the To resolve rules had changed since the block was saved. */
  const age = async () => {
    const b = (await loadSiteBundle(w.admin, site, { includeResearch: true }))!;
    const results = b.scenario!.results as Record<string, unknown>;
    must(await w.admin.from("scenarios").update({ results: { ...results, list: { ...(results.list as object), version: 1 } } }).eq("id", b.scenario!.id).select("id"), "age");
  };
  const open = async (u: TestUser, role: Actor["role"]) => {
    const b = (await loadSiteBundle(u.client, site, { includeResearch: role !== "viewer" }))!;
    return refreshListBlock(u.client, actor(u, role), b, evaluateSite(b));
  };
  const shown = async (u: TestUser, role: Actor["role"]) => {
    const { rows } = await loadPipeline(u.client, w.admin, { orgId: w.orgA, role, userId: u.id }, parseListQuery({}));
    return rows.find((r) => r.id === site)!;
  };

  it("shows — on the list, and says who can refresh it", async () => {
    await age();
    expect(await shown(w.users.aAnalyst1, "analyst")).toMatchObject({ toResolve: null, pathway: null, listOld: "open" });
    expect(await shown(w.users.aAdmin, "admin")).toMatchObject({ toResolve: null, listOld: "open" });
    expect(await shown(w.users.aAnalyst2, "analyst")).toMatchObject({ toResolve: null, listOld: "owner" });
    expect(await shown(w.users.aViewer, "viewer")).toMatchObject({ toResolve: null, listOld: null });
  });

  it("someone who can't edit the site doesn't refresh it, even with a forged role", async () => {
    const before = await resultsOf(site);
    await open(w.users.aAnalyst2, "analyst");
    await open(w.users.aViewer, "viewer");
    await open(w.users.aAnalyst2, "admin");
    expect(await resultsOf(site)).toEqual(before);
  });

  it("its owner's opening saves only the block, and the next save isn't a conflict", async () => {
    const before = await resultsOf(site);
    const b = await open(w.users.aAnalyst1, "analyst");
    const { list: block, ...rest } = await resultsOf(site);
    const { list: _old, ...was } = before;
    expect(rest).toEqual(was);
    expect(_old).not.toEqual(block);
    await expectCurrent(site, "opened");
    expect((await shown(w.users.aAnalyst1, "analyst")).listOld).toBeNull();
    // The page's version is the one now saved; a second opening writes nothing.
    expect(versionToken(b)).toBe(await token(db(), site));
    expect(versionToken(await open(w.users.aAnalyst1, "analyst"))).toBe(versionToken(b));
    expect(await saveEdit(db(), me(), site, versionToken(b), "costs", { inputs: { demo: 41000 } })).toEqual({ ok: true });
  });
});

describe("backfill (recalc:results --list-only)", () => {
  it("adds only the block: every other saved value stays, even on results that are out of date", async () => {
    const strip = async (id: string, inputs: Record<string, unknown> | null) => {
      const b = (await loadSiteBundle(w.admin, id, { includeResearch: true }))!;
      const results = { ...(b.scenario!.results as Record<string, unknown>) };
      delete results.list;
      const patch = inputs ? { results, inputs: { ...(b.scenario!.inputs as object), ...inputs } } : { results };
      must(await w.admin.from("scenarios").update(patch).eq("id", b.scenario!.id).select("id"), "strip");
      return results;
    };
    const fresh = await strip(site, null);
    const stale = await strip(w.a.sharedSite, { purchase: 1234567 });

    const plan = await planRecalc(w.admin, w.orgA, new Date(), { listOnly: true });
    const planned = (id: string) => plan.rows.find((r) => r.siteId === id);
    expect(planned(site)!.action).toBe("list");
    expect(planned(w.a.sharedSite)).toMatchObject({ action: "list", reason: "results out of date, left as they are" });
    expect(planned(w.a.privateSite)).toMatchObject({ action: "skipped", reason: "no saved results" });
    await applyRecalc(w.admin, plan);

    for (const [id, was] of [
      [site, fresh],
      [w.a.sharedSite, stale],
    ] as const) {
      const now = await resultsOf(id);
      expect(readListBlock(now.list)).not.toBeNull();
      expect(figuresKey(now)).toBe(figuresKey(was));
    }
    expect((await currencyOf(w.admin, [w.a.sharedSite])).get(w.a.sharedSite)).toEqual({ results: false, list: true });
    expect((await planRecalc(w.admin, w.orgA, new Date(), { listOnly: true })).writes).toEqual([]);
  });
});

describe("Not proceeding", () => {
  const t = () => token(db(), site);
  const archive = async (reason: unknown) => moveStage(db(), me(), site, await t(), "not_proceeding", new Date(), reason);

  it("needs a reason of 3 to 300 characters; nothing changes without one", async () => {
    must(await w.admin.from("sites").update({ status: "full" }).eq("id", site).select("id"), "at full");
    for (const reason of [null, "", " a ", "x".repeat(301)]) expect((await archive(reason)).ok).toBe(false);
    expect(await row(site)).toMatchObject({ status: "full", not_proceeding: null });
  });

  it("records the reason, stage, person and time, and leaves the default list for its own filter", async () => {
    expect(await archive("  Vendor wants   too much ")).toEqual({ ok: true });
    expect(await row(site)).toMatchObject({
      status: "not_proceeding",
      not_proceeding: { reason: "Vendor wants too much", from: "full", by: w.users.aAnalyst1.id, at: expect.any(String) },
    });
    expect((await list(w.users.aAnalyst1, "analyst")).rows.map((r) => r.id)).not.toContain(site);
    const closed = await list(w.users.aAnalyst1, "analyst", "not_proceeding");
    expect(closed.rows.map((r) => [r.id, r.archive?.reason])).toEqual([[site, "Vendor wants too much"]]);
    expect(closed.counts.not_proceeding).toBe(1);
    await expectCurrent(site, "archived");
  });

  it("only editors may restore; a forged role changes nothing", async () => {
    for (const [u, role] of [
      [w.users.aAnalyst2, "analyst"],
      [w.users.aViewer, "viewer"],
    ] as const) {
      const tok = await token(u.client, site);
      expect(await moveStage(u.client, actor(u, role), site, tok, "full")).toEqual({ ok: false, error: NOT_ALLOWED });
      expect((await moveStage(u.client, actor(u, "admin"), site, tok, "full")).ok).toBe(false);
    }
    expect(await moveStage(w.users.bAnalyst.client, actor(w.users.bAnalyst, "analyst", w.orgB), site, await t(), "full")).toEqual({ ok: false, error: NOT_FOUND });
    expect((await row(site)).status).toBe("not_proceeding");
  });

  it("going further than the earlier stage still passes the gate", async () => {
    expect((await moveStage(db(), me(), site, await t(), "prior_to_offer")).ok).toBe(false);
  });

  it("restores to the earlier stage with no gate, and says what came up meanwhile", async () => {
    const checks = { "Flood planning area": { s: "Issue", n: "" }, Heritage: { s: "Issue", n: "" } };
    must(await w.admin.from("sites").update({ checks }).eq("id", site).select("id"), "new issue");
    const r = await moveStage(db(), me(), site, await t(), "full");
    expect(r.ok).toBe(true);
    const since = (r as { since?: { items: { id: string }[] } }).since;
    expect(since?.items.map((i) => i.id)).toContain("flags:check:Heritage");
    expect(since?.items.map((i) => i.id)).not.toContain("flags:check:Flood planning area");
    expect(await row(site)).toMatchObject({ status: "full", not_proceeding: null });
    expect(readListBlock((await resultsOf(site)).list)!.archived).toBeUndefined();
    await expectCurrent(site, "restored");
  });

  it("the database refuses a missing or short reason, a bad stage and extra keys, even with the secret key", async () => {
    const good = { reason: "Sold elsewhere", from: "full", by: null, at: null };
    const bad = [null, {}, { ...good, reason: "  a  " }, { ...good, reason: null }, { ...good, reason: "x".repeat(301) }, { ...good, from: "sold" }, { ...good, extra: 1 }, { reason: "Sold elsewhere" }];
    for (const not_proceeding of bad) {
      const res = await w.admin.from("sites").update({ status: "not_proceeding", not_proceeding }).eq("id", site).select("id");
      expect(res.error?.code, JSON.stringify(not_proceeding)).toBe("23514");
    }
    expect((await w.admin.from("sites").update({ status: "not_proceeding", not_proceeding: { ...good, from: null } }).eq("id", site).select("id")).error).toBeNull();
    // No earlier stage on record: the gates apply, as before A3.
    expect((await moveStage(db(), me(), site, await t(), "prior_to_offer")).ok).toBe(false);
    expect((await moveStage(db(), me(), site, await t(), "screening")).ok).toBe(true);
  });
});
