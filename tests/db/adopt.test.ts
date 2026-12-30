/**
 * Adopting a pathway (pathway engine P4) against STAGING, run as each role's
 * RLS client, with the NSW services replayed (no network): what adopting
 * writes, the stored result, Undo, the override's reason, stale pages, who may
 * adopt (RLS as the final gate, even with a forged role), the audit entries,
 * the gate into Prior to offer, and the database's own checks on the columns.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replayFetch } from "@/lib/planning/test-fetch";
import { adoptedOf } from "@/lib/sites/adopted";
import { versionToken } from "@/lib/sites/edit";
import { siteGates } from "@/lib/sites/gates";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { isCurrent, readStoredResults } from "@/lib/sites/results";
import {
  adoptPathway,
  ALREADY_ADOPTED,
  CONFLICT,
  GATE_OPEN,
  moveStage,
  NOT_ADOPTABLE,
  NOT_ALLOWED,
  NOT_FOUND,
  NOTHING_ADOPTED,
  RECOMMENDATION_CHANGED,
  saveEdit,
  setWaiver,
  undoPathway,
  type Actor,
} from "@/lib/sites/save";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { seedFeasoSites } from "./feaso-fixtures";
import { createShared } from "./share-fixtures";

const DA = "dual_occ_torrens:DA";
const LMR = "dual_occ_torrens:LMR";

let w: World;
let u: TestUser;
let db: SupabaseClient;
const actor = (x: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: x.id, orgId: org ?? w.orgA, role });
const bundleOf = async (id: string) => (await loadSiteBundle(w.admin, id, { includeResearch: true }))!;
const token = async (id: string) => versionToken(await bundleOf(id));
const rows = async (id: string) => ({
  site: must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>,
  scen: must(await w.admin.from("scenarios").select("*").eq("site_id", id).single(), "scenario") as Record<string, unknown>,
});

/** Earlwood: looked up, with a price override and a reason recorded for it. */
async function earlwood(): Promise<string> {
  const r = await createShared(db, actor(u, "analyst"), { name: `P4 ${Math.random().toString(36).slice(2, 7)}`, address: "43 Prince Edward Ave, Earlwood", purchase: 2_000_000 });
  if (!r.ok) throw new Error(`create: ${r.error}`);
  const run = await runPlanningLookup(db, actor(u, "analyst"), r.siteId, replayFetch(["earlwood"]), { backoffMs: 0, attempts: 1 });
  expect(run).toMatchObject({ ok: true });
  const { scen } = await rows(r.siteId);
  ok(await w.admin.from("scenarios").update({ mode: "full", inputs: { ...(scen.inputs as object), priceOverride: 2_000_000 }, sale_price: { choice: "typed", price: 2_000_000, gfa: 154, reason: "Agent's advice", by: null, at: null } }).eq("id", scen.id), "price");
  ok(await w.admin.from("sites").update({ status: "full" }).eq("id", r.siteId), "stage");
  expect(await setWaiver(db, actor(u, "analyst"), r.siteId, await token(r.siteId), "full.sales", "Agent's appraisal")).toEqual({ ok: true });
  return r.siteId;
}

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
  u = w.users.aAnalyst1;
  db = u.client;
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("adopt and undo", () => {
  it("writes the pathway, its values and the result; withdraws the price reason; audited; Undo puts it all back", async () => {
    const id = await earlwood();
    const before = await rows(id);
    expect(await adoptPathway(db, actor(u, "analyst"), id, await token(id), DA, null)).toEqual({ ok: true });

    const after = await rows(id);
    expect(after.scen).toMatchObject({ dev_pathway: "dual_occ_torrens" });
    expect(after.scen.pathway_eval).toMatchObject({ schema: 1, ranking: [DA] });
    expect(after.site.pathway_decision).toMatchObject({ pathway: "dual_occ_torrens", route: "DA", recommended: DA, reason: null, by: u.id });
    expect(after.site.gate_waivers).toEqual({});
    expect((after.site.variations as Record<string, { note: string }>).frontage.note).toContain("14.02 / 15 m");
    const b = await bundleOf(id);
    expect(adoptedOf(b)!.key).toBe(DA);
    expect(isCurrent(readStoredResults(after.scen.results as never), b)).toBe(true);

    const log = must(await w.admin.from("audit_log").select("entity, user_id, detail").in("entity_id", [id, after.scen.id as string]), "audit") as { entity: string; user_id: string; detail: { changed?: string[] } }[];
    expect(log.some((x) => x.entity === "sites" && x.user_id === u.id && x.detail.changed?.includes("pathway_decision"))).toBe(true);
    expect(log.some((x) => x.entity === "scenarios" && x.user_id === u.id && x.detail.changed?.includes("dev_pathway"))).toBe(true);

    expect(await adoptPathway(db, actor(u, "analyst"), id, await token(id), DA, null)).toEqual({ ok: false, error: ALREADY_ADOPTED });
    expect(await undoPathway(db, actor(u, "analyst"), id, await token(id))).toEqual({ ok: true });
    const undone = await rows(id);
    expect(undone.scen).toMatchObject({ dev_pathway: null, pathway_eval: null, inputs: before.scen.inputs, product: before.scen.product });
    for (const k of ["controls", "variations", "pathway", "permissibility", "field_meta", "gate_waivers", "pathway_decision"]) expect(undone.site[k], k).toEqual(before.site[k]);
    expect(await undoPathway(db, actor(u, "analyst"), id, await token(id))).toEqual({ ok: false, error: NOTHING_ADOPTED });
  });

  it("the price stays when adopting; the assumed one only when chosen, and Undo goes back to the typed one (D2)", async () => {
    const id = await earlwood();
    const a = actor(u, "analyst");
    expect(await adoptPathway(db, a, id, await token(id), DA, null)).toEqual({ ok: true });
    expect((await rows(id)).scen.inputs).toMatchObject({ priceOverride: 2_000_000 });
    expect(await undoPathway(db, a, id, await token(id))).toEqual({ ok: true });
    expect(await saveEdit(db, a, id, await token(id), "sales", { price: { choice: "typed", price: 2_100_000, gfa: 140, reason: "Second agent" } })).toEqual({ ok: true });
    expect(await adoptPathway(db, a, id, await token(id), DA, null, new Date(), true)).toEqual({ ok: true });
    const used = (await rows(id)).scen;
    expect(used.sale_price).toMatchObject({ choice: "typed", reason: "Assumed, from $2,100,000 at 140 m²", by: u.id, history: [{ price: 2_100_000 }, { price: 2_000_000 }] });
    expect((used.inputs as Record<string, number>).priceOverride).toBeGreaterThan(2_100_000);
    expect(await undoPathway(db, a, id, await token(id))).toEqual({ ok: true });
    const back = (await rows(id)).scen;
    expect(back.inputs).toMatchObject({ priceOverride: 2_100_000 });
    expect(back.sale_price).toMatchObject({ price: 2_100_000, reason: "Second agent", by: u.id });
  });

  it("the database refuses a malformed price record or appraisal", async () => {
    const id = await earlwood();
    const { scen } = await rows(id);
    const price = { choice: "typed", price: 1, gfa: null, reason: null, by: null, at: null };
    for (const patch of [{ sale_price: { ...price, choice: "x" } }, { sale_price: { ...price, sale: "1 Test St" } }, { sale_price: [] }, { appraisal: { kind: "agent" } }, { appraisal: { kind: "friend", value: 1, gfa: null, productGfa: null, issued: "2026-12-01", runId: null, by: null, at: null } }]) {
      expect((await w.admin.from("scenarios").update(patch).eq("id", scen.id).select("id")).error, JSON.stringify(patch)).not.toBeNull();
    }
  });

  it("a page loaded before another save is refused, and nothing is written", async () => {
    const id = await earlwood();
    const old = await token(id);
    expect(await saveEdit(db, actor(u, "analyst"), id, old, "costs", { inputs: { purchase: 2_050_000 } })).toEqual({ ok: true });
    expect(await adoptPathway(db, actor(u, "analyst"), id, old, DA, null)).toEqual({ ok: false, error: CONFLICT });
    expect((await rows(id)).scen.dev_pathway).toBeNull();
    const fresh = await token(id);
    expect(await adoptPathway(db, actor(u, "analyst"), id, fresh, DA, null)).toEqual({ ok: true });
    expect(await undoPathway(db, actor(u, "analyst"), id, fresh)).toEqual({ ok: false, error: CONFLICT });
    expect((await rows(id)).scen.dev_pathway).toBe("dual_occ_torrens");
  });

  it("another option needs a reason; one that doesn't pass can't be adopted", async () => {
    const id = await earlwood();
    const a = actor(u, "analyst");
    expect(await saveEdit(db, a, id, await token(id), "site", { facts: { lmr: { value: "inside", checkedOn: "2026-12-18" } } })).toEqual({ ok: true });
    // The low and mid-rise route is recommended now, so the plain DA is an override.
    expect(await adoptPathway(db, a, id, await token(id), DA, null)).toEqual({ ok: false, error: RECOMMENDATION_CHANGED });
    expect(await adoptPathway(db, a, id, await token(id), DA, " x ")).toMatchObject({ ok: false, error: expect.stringMatching(/reason/) });
    for (const key of ["dual_occ_torrens:CDC", "kdr:DA", ""]) expect(await adoptPathway(db, a, id, await token(id), key, "I want it")).toEqual({ ok: false, error: NOT_ADOPTABLE });
    expect(await adoptPathway(db, a, id, await token(id), DA, "Council prefers it")).toEqual({ ok: true });
    expect((await rows(id)).site.pathway_decision).toMatchObject({ route: "DA", recommended: LMR, reason: "Council prefers it" });
  });
});

describe("who may adopt", () => {
  it("not another Analyst, a Viewer or another organisation; RLS stops a forged Admin; an Admin with 2FA may", async () => {
    const id = await earlwood();
    const t = await token(id);
    const { aAnalyst2, aViewer, bAnalyst, aAdmin } = w.users;
    expect(await adoptPathway(aAnalyst2.client, actor(aAnalyst2, "analyst"), id, t, DA, null)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await adoptPathway(aViewer.client, actor(aViewer, "viewer"), id, t, DA, null)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await adoptPathway(bAnalyst.client, actor(bAnalyst, "analyst", w.orgB), id, t, DA, null)).toEqual({ ok: false, error: NOT_FOUND });
    for (const x of [aAnalyst2, aViewer]) expect((await adoptPathway(x.client, actor(x, "admin"), id, t, DA, null)).ok).toBe(false);
    expect((await rows(id)).site.pathway_decision).toBeNull();
    expect((await rows(id)).scen.dev_pathway).toBeNull();

    expect(await adoptPathway(aAdmin.client, actor(aAdmin, "admin"), id, t, DA, null)).toEqual({ ok: true });
    expect(await undoPathway(aViewer.client, actor(aViewer, "admin"), id, await token(id))).toMatchObject({ ok: false });
    expect((await rows(id)).scen.dev_pathway).toBe("dual_occ_torrens");
  });
});

describe("the gate into Prior to offer", () => {
  it("held by the pathway until one is adopted, then by the adopted price until it has sales or a reason", async () => {
    const id = await earlwood();
    const a = actor(u, "analyst");
    const state = async (item: string) => {
      const b = await bundleOf(id);
      return siteGates(b, readStoredResults(b.scenario!.results)).gates.full.items.find((i) => i.id === item)!.state;
    };
    expect(await state("full.pathway")).toBe("open");
    const move = await moveStage(db, a, id, await token(id), "prior_to_offer");
    expect(move).toMatchObject({ ok: false, error: GATE_OPEN });
    expect((move as { errors: string[] }).errors.join(" ")).toContain("Pathway adopted");

    expect(await adoptPathway(db, a, id, await token(id), DA, null)).toEqual({ ok: true });
    expect([await state("full.pathway"), await state("full.sales")]).toEqual(["done", "open"]);
    expect(((await moveStage(db, a, id, await token(id), "prior_to_offer")) as { errors: string[] }).errors.join(" ")).toContain("Sales evidence for the adopted product's price");
    expect(await setWaiver(db, a, id, await token(id), "full.sales", "Two larger sales support it")).toEqual({ ok: true });
    expect(await state("full.sales")).toBe("waived");
  });
});

describe("the database's own checks", () => {
  it("only known pathways, on two-dwelling scenarios, and a decision with its required parts", async () => {
    const id = await earlwood();
    const { scen } = await rows(id);
    for (const patch of [{ dev_pathway: "kdr" }, { dev_pathway: "semi_torrens", dev_type: "townhouses" }, { pathway_eval: [] }]) {
      expect((await w.admin.from("scenarios").update(patch).eq("id", scen.id).select("id")).error, JSON.stringify(patch)).not.toBeNull();
    }
    for (const bad of [[], { pathway: "semi_torrens" }, { pathway: "semi_torrens", route: "DA", by: "u", at: "x", secret: 1 }]) {
      expect((await w.admin.from("sites").update({ pathway_decision: bad }).eq("id", id).select("id")).error, JSON.stringify(bad)).not.toBeNull();
    }
  });
});
