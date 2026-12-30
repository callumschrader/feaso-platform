/**
 * Phase 4c-2 against STAGING, run as each role's RLS client: townhouse sites.
 *  - New site with the townhouse type: scenario, product, controls (incl. site
 *    area per dwelling), results stored, audited.
 *  - Saving each tab with townhouse values; duplex-only values refused, and
 *    townhouse-only values refused on a duplex site.
 *  - A variation on site area per dwelling (the 4c migration's new key).
 *  - Viewers can't edit; a forged role writes nothing.
 *  - The townhouse target margin: only targetMarginByType.townhouses changes;
 *    townhouse results use it, duplex results don't move.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { isCurrent, readStoredResults } from "@/lib/sites/results";
import { createSite, NOT_ALLOWED, saveEdit, setVariation, type Actor } from "@/lib/sites/save";
import { saveTargetMargin } from "@/lib/sites/settings";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { seedFeasoSites } from "./feaso-fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string; // townhouse site, created by aAnalyst1, shared
const actor = (u: TestUser, role: Actor["role"]): Actor => ({ userId: u.id, orgId: w.orgA, role });
const token = async (db: SupabaseClient, siteId: string) => versionToken((await loadSiteBundle(db, siteId, { includeResearch: false }))!);
const bundle = async (siteId: string) => (await loadSiteBundle(w.admin, siteId, { includeResearch: false }))!;
const stored = async (siteId: string) => readStoredResults((await bundle(siteId)).scenario!.results)!;

const CONFIRMED = {
  minLot: { value: 700, source: "LEP", accepted: true },
  sitePerDwelling: { value: 200, source: "LEP", accepted: true },
  minFront: { value: 15, source: "DCP", accepted: true },
  maxFSR: { value: 0.6, source: "LEP", accepted: true },
  maxHt: { value: 9.5, source: "LEP", accepted: true },
};

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
  ok(await w.admin.from("organisations").update({ defaults: { targetMarginPct: 20 } }).eq("id", w.orgA), "seed org A defaults");
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("New site: townhouses", () => {
  it("an Analyst creates one: townhouse scenario, product with the dwelling count, townhouse controls, results stored, audited", async () => {
    const r = await createShared(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), {
      name: `${w.runId} townhouses`,
      address: "1 Example St",
      siteArea: 1000,
      frontage: 20,
      devType: "townhouses",
      dwellings: 6,
    });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    site = r.siteId;
    const b = await bundle(site);
    expect(b.scenario).toMatchObject({ dev_type: "townhouses", mode: "quick", name: "Townhouses – sell all" });
    expect(b.scenario!.product).toMatchObject({ dwellings: "6", title: "Strata", layout: "Terraces facing street" });
    expect(b.scenario!.inputs).toMatchObject({ scenario: "Sell all", dwellings: 6, contrib: 100000, architect: 100000, services: 68000 });
    expect(Object.keys(b.site.controls as object).sort()).toEqual(["maxFSR", "maxHt", "minFront", "minLot", "minSub", "sitePerDwelling"]);
    expect((b.site.controls as Record<string, unknown>).sitePerDwelling).toEqual({ value: null, source: "Not yet entered", accepted: false });
    const res = await stored(site);
    expect(res.status).toBe("incomplete"); // controls still empty
    expect(isCurrent(res, b)).toBe(true);
    const audit = must(await w.admin.from("audit_log").select("action").eq("entity", "sites").eq("entity_id", site), "audit") as { action: string }[];
    expect(audit.map((x) => x.action)).toContain("create");
  });

  it("refuses a dwelling count outside 3 to 12 and writes nothing", async () => {
    const r = await createSite(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), { name: `${w.runId} th bad`, devType: "townhouses", dwellings: 13 });
    expect(r).toMatchObject({ ok: false, errors: ["Dwellings: must be 12 or less"] });
    expect(must(await w.admin.from("sites").select("id").eq("name", `${w.runId} th bad`), "none")).toEqual([]);
  });
});

describe("editing a townhouse site", () => {
  it("saves the Site tab with site area per dwelling, then the Costs, Product and Sales tabs; results are current", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    expect(
      await saveEdit(db, me, site, await token(db, site), "site", {
        permission: { choice: "override", value: "Permitted", reason: "Council's land use table" },
        site: { site_area_accepted: true, frontage_accepted: true },
        controls: CONFIRMED,
      }),
    ).toEqual({ ok: true });
    expect(await saveEdit(db, me, site, await token(db, site), "costs", { inputs: { purchase: 1500000 } })).toEqual({ ok: true });
    expect(await saveEdit(db, me, site, await token(db, site), "product", { product: { dwellings: "4", layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: "4", baths: "3", cars: "2" } })).toEqual({ ok: true });
    expect(await saveEdit(db, me, site, await token(db, site), "sales", { price: { choice: "typed", price: 1750000, gfa: 140, reason: "Agent's advice" } })).toEqual({ ok: true });

    const b = await bundle(site);
    const res = await stored(site);
    expect(isCurrent(res, b)).toBe(true);
    expect(res.status).toBe("ok");
    // The worked example (docs/worked-examples/townhouses-4.md), saved through the app.
    expect(res.summary!.profit!).toBeCloseTo(1105002.26, 2);
    expect(res.standards!.map((t) => t.id)).toContain("sitePerDwelling");
  });

  it("staged sales and keeping dwellings save from the Sales tab", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    expect(await saveEdit(db, me, site, await token(db, site), "sales", { inputs: { salesTiming: "staged" } })).toEqual({ ok: true });
    let res = await stored(site);
    expect(res.summary!.profit!).toBeCloseTo(1138502.89, 2);
    expect(res.analysis!.staged!.interestSaved!).toBeCloseTo(33500.63, 2);
    expect(await saveEdit(db, me, site, await token(db, site), "sales", { inputs: { scenario: "Sell all but N, keep N", keep: 1, salesTiming: "end" } })).toEqual({ ok: true });
    res = await stored(site);
    expect(res.analysis!.sold).toBe(3);
    expect(res.analysis!.staged).toBeUndefined();
    expect(await saveEdit(db, me, site, await token(db, site), "sales", { inputs: { scenario: "Sell all", keep: null } })).toEqual({ ok: true });
  });

  it("refuses duplex values on a townhouse site and townhouse values on a duplex site", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    expect(await saveEdit(db, me, site, await token(db, site), "sales", { inputs: { scenario: "Sell both" } })).toMatchObject({ ok: false });
    expect(await saveEdit(db, me, site, await token(db, site), "product", { product: { type: "Attached side-by-side", title: "Torrens", quality: "Premium", beds: "4", baths: "3", cars: "1", pool: "None" } })).toMatchObject({ ok: false });
    expect(await saveEdit(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), "sales", { inputs: { salesTiming: "staged" } })).toMatchObject({ ok: false });
    expect(await saveEdit(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), "site", { controls: { sitePerDwelling: { value: 200, source: "x", accepted: true } } })).toMatchObject({ ok: false });
  });

  it("seeks a variation on a failed site area per dwelling; not on a duplex site", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    // 6 dwellings on 1,000 m² is 166 m² each, under the 200 m² minimum.
    expect(await saveEdit(db, me, site, await token(db, site), "product", { product: { dwellings: "6", layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: "4", baths: "3", cars: "2" } })).toEqual({ ok: true });
    expect((await stored(site)).standards!.find((t) => t.id === "sitePerDwelling")!.status).toBe("fail");
    expect(await setVariation(db, me, site, await token(db, site), "sitePerDwelling", { clause: "cl 4.6", note: "Close to the minimum" })).toEqual({ ok: true });
    const res = await stored(site);
    expect(res.standards!.find((t) => t.id === "sitePerDwelling")).toMatchObject({ status: "unresolved", variation: "sought" });
    expect(Object.keys((await bundle(site)).site.variations as object)).toEqual(["sitePerDwelling"]);
    expect(await setVariation(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), "sitePerDwelling", { note: "x" })).toEqual({
      ok: false,
      error: "A variation can't be sought for this test.",
    });
    expect(await setVariation(db, me, site, await token(db, site), "sitePerDwelling", null)).toEqual({ ok: true });
  });

  it("a Viewer can't edit it; a forged role is refused by RLS and changes nothing", async () => {
    const v = w.users.aViewer.client;
    expect(await saveEdit(v, actor(w.users.aViewer, "viewer"), site, await token(v, site), "costs", { inputs: { purchase: 1 } })).toEqual({ ok: false, error: NOT_ALLOWED });
    const forged = await saveEdit(v, actor(w.users.aViewer, "admin"), site, await token(v, site), "costs", { inputs: { purchase: 1 } });
    expect(forged.ok).toBe(false);
    expect((await bundle(site)).scenario!.inputs).toMatchObject({ purchase: 1500000 });
  });
});

describe("townhouse target margin", () => {
  it("an Admin sets it: only targetMarginByType.townhouses changes; townhouse results use it, duplex results don't move", async () => {
    const duplexBefore = await stored(w.a.sharedSite);
    const org = must(await w.admin.from("organisations").select("updated_at").eq("id", w.orgA).single(), "org") as { updated_at: string };
    const r = await saveTargetMargin(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), "22.5", org.updated_at, new Date(), "townhouses");
    expect(r).toMatchObject({ ok: true, outOfDate: 0 });
    const after = must(await w.admin.from("organisations").select("defaults").eq("id", w.orgA).single(), "org") as { defaults: unknown };
    expect(after.defaults).toEqual({ targetMarginPct: 20, targetMarginByType: { townhouses: 22.5 } });

    const th = await stored(site);
    expect(th.summary!.targetPct).toBe(22.5);
    expect(isCurrent(th, await bundle(site))).toBe(true);

    const duplexAfter = await stored(w.a.sharedSite);
    expect(duplexAfter.requestHash).toBe(duplexBefore.requestHash);
    expect(duplexAfter.summary?.targetPct ?? 20).toBe(20);
  });
});
