/**
 * Package D3 against STAGING: the recommendation history (who may read and add
 * to it, one row per change, kept with the site), permissibility overrides,
 * and a lot size accepted as not known.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, replayFetch } from "@/lib/planning/test-fetch";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { evaluateSite } from "@/lib/sites/results";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { pathwayEvaluation } from "@/lib/sites/pathways";
import { recordRecommendation, saveEdit, setCheckLater, type Actor } from "@/lib/sites/save";
import type { SiteBundle } from "@/lib/sites/types";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string;
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const bundle = async (c = db()) => (await loadSiteBundle(c, site, { includeResearch: true }))!;
const rows = async () => must(await w.admin.from("pathway_history").select("id, seq, previous, recommended, created_by").eq("site_id", site).order("seq"), "history") as { id: string; seq: number; previous: string | null; recommended: string; created_by: string }[];
const record = async (b: SiteBundle) => recordRecommendation(db(), me(), b, pathwayEvaluation(b));

beforeAll(async () => {
  w = await createWorld();
  const r = await createShared(db(), me(), { name: "Outputs", address: FIXTURES.earlwood.address });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
  const found = await runPlanningLookup(db(), me(), site, replayFetch(["earlwood"]));
  expect(found.ok).toBe(true);
  const s = must(await w.admin.from("scenarios").select("id, inputs").eq("site_id", site).single(), "scenario") as { id: string; inputs: object };
  must(await w.admin.from("scenarios").update({ mode: "full", inputs: { ...s.inputs, purchase: 1_500_000, priceOverride: 2_650_000 }, sale_price: { choice: "typed", price: 2_650_000, gfa: 180, reason: "Agent", by: null, at: null, history: [] } }).eq("id", s.id).select("id"), "inputs");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("recommendation history", () => {
  it("records the starting point once, and two people opening the site at once add one row", async () => {
    const b = await bundle();
    expect(b.pathwayHistory).toEqual([]);
    const both = await Promise.all([record(b), record(b)]);
    expect(both.some((x) => x.pathwayHistory!.length === 1)).toBe(true);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ seq: 1, previous: null, created_by: w.users.aAnalyst1.id });
    // Opened again with nothing changed: no new row, and the same bundle.
    const again = await bundle();
    expect(await record(again)).toBe(again);
  });

  it("RLS: Analysts on a shared site read, Viewers and other organisations don't; only the owner and Admins add; nobody edits or deletes", async () => {
    const read = async (u: TestUser) => ((await u.client.from("pathway_history").select("id").eq("site_id", site)).data ?? []).length;
    expect([await read(w.users.aAnalyst1), await read(w.users.aAnalyst2), await read(w.users.aAdmin), await read(w.users.aViewer), await read(w.users.bAnalyst)]).toEqual([1, 1, 1, 0, 0]);
    expect((await loadSiteBundle(w.users.aViewer.client, site, { includeResearch: false }))!.pathwayHistory).toBeUndefined();
    const row = { org_id: w.orgA, site_id: site, seq: 2, previous: "a", recommended: "b", basis: {} };
    for (const u of [w.users.aAnalyst2, w.users.aViewer, w.users.bAnalyst]) expect((await u.client.from("pathway_history").insert(row)).error).not.toBeNull();
    const [first] = await rows();
    for (const u of [w.users.aAnalyst1, w.users.aAdmin]) {
      expect((await u.client.from("pathway_history").update({ recommended: "x" }).eq("id", first.id).select("id")).error).not.toBeNull();
      expect((await u.client.from("pathway_history").delete().eq("id", first.id).select("id")).error).not.toBeNull();
    }
    // A forged role gets no further than the database lets them.
    const b = { ...(await bundle(w.users.aAnalyst2.client)), pathwayHistory: [] };
    expect((await recordRecommendation(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "admin"), b, pathwayEvaluation(b))).pathwayHistory).toEqual([]);
    expect(await rows()).toHaveLength(1);
  });

  it("the database refuses a second starting point and a change with no earlier recommendation", async () => {
    const add = (x: object) => w.admin.from("pathway_history").insert({ org_id: w.orgA, site_id: site, recommended: "b", basis: {}, ...x } as never);
    expect((await add({ seq: 1, previous: null })).error?.code).toBe("23505");
    expect((await add({ seq: 5, previous: null })).error?.code).toBe("23514");
    expect((await add({ seq: 1, previous: "a", id: randomUUID() })).error).not.toBeNull();
  });
});

describe("permissibility", () => {
  it("an override needs a reason, is recorded with who and when, and handing it back restores the rules' answer", async () => {
    const save = async (permission: object) => saveEdit(db(), me(), site, versionToken(await bundle()), "site", { permission });
    expect((await save({ choice: "override", value: "Prohibited", reason: "" })).ok).toBe(false);
    expect(await save({ choice: "override", value: "Prohibited", reason: "Council planner, 20 Dec" })).toEqual({ ok: true });
    let s = (await bundle()).site;
    expect(s.permissibility).toBe("Prohibited");
    expect((s.field_meta as { permissibility: object }).permissibility).toMatchObject({ override: { reason: "Council planner, 20 Dec", by: w.users.aAnalyst1.id, at: expect.any(String) } });
    expect(await save({ choice: "rules" })).toEqual({ ok: true });
    s = (await bundle()).site;
    expect(s.permissibility).toBe("Permitted");
    expect((s.field_meta as { permissibility: object }).permissibility).toMatchObject({ accepted: true, source: expect.stringContaining("From rule pack CB-Area2") });
  });
});

describe("a lot size nobody knows", () => {
  it("accepted to check later, it reads as not known and the site calculates", async () => {
    const b = await bundle();
    must(await w.admin.from("sites").update({ controls: { ...(b.site.controls as object), minLot: { value: null, source: "Not yet entered", accepted: false } } as never }).eq("id", site).select("id"), "blank");
    const blank = await bundle();
    expect(evaluateSite(blank).status).not.toBe("ok");
    expect(await setCheckLater(db(), me(), site, versionToken(blank), "gaps:minLot", true)).toEqual({ ok: true });
    const after = await bundle();
    expect((after.site.controls as { minLot: { value: unknown } }).minLot.value).toBeNull();
    const r = evaluateSite(after);
    expect(r.standards!.find((t) => t.id === "siteArea")).toMatchObject({ status: "unresolved", detail: "Not known – check later" });
    expect(r.full!.verdict).not.toBe("go");
  });
});
