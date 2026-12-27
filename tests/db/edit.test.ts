/**
 * Site editing (Phase 4b-2) against STAGING, run as each role's RLS client:
 * saves per tab, the conflict guard, RLS as the final gate (even with a forged
 * role), audit entries, variations, stages and gate waivers (A2), New site, and the
 * Viewer "Results out of date" check (booleans only).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { versionToken } from "@/lib/sites/edit";
import { loadSiteBundle } from "@/lib/sites/load";
import { siteGates } from "@/lib/sites/gates";
import { toResolve } from "@/lib/sites/to-resolve";
import { duplicatePairs } from "@/lib/research/dedupe";
import { evaluateSite, isCurrent, readStoredResults } from "@/lib/sites/results";
import { addNearMissSale, CONFLICT, createSite, GATE_OPEN, keepBothSales, NEAR_MISS_GONE, mergeSales, moveStage, NOT_ALLOWED, NOT_FOUND, removeHalfMadeSite, saveEdit, setCheckLater, setNearMissIgnored, NOT_CHECK_LATER, setVariation, setWaiver, type Actor } from "@/lib/sites/save";
import { resultsCurrent } from "@/lib/sites/staleness";
import type { FetchFn } from "@/lib/planning/arcgis";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { MARRICKVILLE, PRODUCT, seedFeasoSites } from "./feaso-fixtures";

let w: World;
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const token = async (db: SupabaseClient, siteId: string) => versionToken((await loadSiteBundle(db, siteId, { includeResearch: false }))!);
const inputsOf = async (scenarioId: string) =>
  must(await w.admin.from("scenarios").select("inputs, product, mode, results, updated_at").eq("id", scenarioId).single(), "scenario") as {
    inputs: Record<string, unknown>;
    product: Record<string, string>;
    mode: string;
    results: unknown;
    updated_at: string;
  };
const siteRow = async (id: string) => must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>;
const audit = async (entity: string, entityId: string) =>
  must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", entity).eq("entity_id", entityId), "audit") as {
    action: string;
    user_id: string | null;
    detail: { changed?: string[] };
  }[];

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("saving a tab", () => {
  it("owner Analyst saves costs: inputs written, results stored and current, audited as them", async () => {
    const db = w.users.aAnalyst1.client;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "costs", { inputs: { purchase: 2300000 } });
    expect(r).toEqual({ ok: true });
    const scen = await inputsOf(w.a.scenarioShared);
    expect(scen.inputs.purchase).toBe(2300000);
    const b = await loadSiteBundle(w.admin, w.a.sharedSite, { includeResearch: false });
    expect(isCurrent(readStoredResults(scen.results), b!)).toBe(true);
    const rows = await audit("scenarios", w.a.scenarioShared);
    expect(rows.some((x) => x.action === "update" && x.user_id === w.users.aAnalyst1.id && x.detail.changed?.includes("inputs"))).toBe(true);
  });

  it("refuses with the reload message if the site changed since the page loaded", async () => {
    const db = w.users.aAnalyst1.client;
    const stale = await token(db, w.a.sharedSite);
    must(await w.admin.from("sites").update({ zone: "R3 Medium Density" }).eq("id", w.a.sharedSite).select("id"), "someone else edits");
    const before = (await inputsOf(w.a.scenarioShared)).inputs.purchase;
    expect(await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, stale, "costs", { inputs: { purchase: 1 } })).toEqual({ ok: false, error: CONFLICT });
    expect(CONFLICT).toBe("Someone else changed this site. Reload to see their changes.");
    expect((await inputsOf(w.a.scenarioShared)).inputs.purchase).toBe(before);
  });

  it("refuses invalid values and anything the tab doesn't own", async () => {
    const db = w.users.aAnalyst1.client;
    const t = await token(db, w.a.sharedSite);
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, t, "finance", { inputs: { mBuild: 0, purchase: 5 } });
    expect(r).toMatchObject({ ok: false, errors: ["Build months: must be 1 or more", 'This tab can\'t change "Purchase price"'] });
  });

  it("another Analyst, a Viewer and the other org can't save", async () => {
    const t = await token(w.admin, w.a.sharedSite);
    const edit = { inputs: { purchase: 1 } };
    expect(await saveEdit(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), w.a.sharedSite, t, "costs", edit)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await saveEdit(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, t, "costs", edit)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await saveEdit(w.users.bAnalyst.client, actor(w.users.bAnalyst, "analyst", w.orgB), w.a.sharedSite, t, "costs", edit)).toEqual({ ok: false, error: NOT_FOUND });
    expect(await saveEdit(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), w.a.privateSite, t, "costs", edit)).toEqual({ ok: false, error: NOT_FOUND });
  });

  it("RLS is the final gate: a forged Admin role writes nothing", async () => {
    for (const u of [w.users.aAnalyst2, w.users.aViewer]) {
      const t = await token(u.client, w.a.sharedSite);
      const before = await inputsOf(w.a.scenarioShared);
      const r = await saveEdit(u.client, actor(u, "admin"), w.a.sharedSite, t, "costs", { inputs: { purchase: 7 } });
      expect(r.ok).toBe(false);
      expect((await inputsOf(w.a.scenarioShared)).updated_at).toBe(before.updated_at);
    }
  });

  it("Admin (2FA) can edit an Analyst's site", async () => {
    const db = w.users.aAdmin.client;
    expect(await saveEdit(db, actor(w.users.aAdmin, "admin"), w.a.sharedSite, await token(db, w.a.sharedSite), "finance", { inputs: { rate: 7.5 } })).toEqual({ ok: true });
    expect((await inputsOf(w.a.scenarioShared)).inputs.rate).toBe(7.5);
  });

  it("site tab: controls keep the explicit Confirmed flag; checklist saved; audited", async () => {
    const db = w.users.aAnalyst1.client;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "site", {
      controls: { maxHt: { value: 9, source: "LEP map", accepted: false } },
      checks: { "Flood planning area": { s: "Issue", n: "In the flood map" } },
    });
    expect(r).toEqual({ ok: true });
    const site = await siteRow(w.a.sharedSite);
    expect((site.controls as Record<string, unknown>).maxHt).toEqual({ value: 9, source: "LEP map", accepted: false });
    expect((site.controls as Record<string, unknown>).minLot).toMatchObject({ value: 450 }); // untouched
    expect(site.checks).toEqual({ "Flood planning area": { s: "Issue", n: "In the flood map" } });
    expect((await audit("sites", w.a.sharedSite)).some((x) => x.detail.changed?.includes("controls"))).toBe(true);
  });

  it("\"no minimum\" is stored as such (not 0) and leaves the test out of the stored results; then a value replaces it", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    const was = (await siteRow(w.a.sharedSite)).controls as Record<string, unknown>;
    const save = async (minLot: unknown) => saveEdit(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), "site", { controls: { minLot } });
    const tests = async () => ((must(await w.admin.from("scenarios").select("results").eq("id", w.a.scenarioShared).single(), "results").results as unknown as { standards: { id: string }[] }).standards).map((t) => t.id);
    const none = { value: null, source: "LEP: no minimum lot size", accepted: true, none: true };
    expect((await save({ ...none, source: null })).ok).toBe(false);
    expect(await save(none)).toEqual({ ok: true });
    expect(((await siteRow(w.a.sharedSite)).controls as Record<string, unknown>).minLot).toEqual(none);
    expect(await tests()).not.toContain("siteArea");
    expect(await save({ ...(was.minLot as object), accepted: true })).toEqual({ ok: true });
    expect(((await siteRow(w.a.sharedSite)).controls as Record<string, unknown>).minLot).toMatchObject({ value: 450 });
    expect(await tests()).toContain("siteArea");
  });

  it("a checklist allowance is saved, costed in the stored results, and left as Needs review without figures", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    const was = (await siteRow(w.a.sharedSite)).checks;
    const save = async (checks: unknown) => saveEdit(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), "site", { checks });
    const stored = async () => must(await w.admin.from("scenarios").select("results").eq("id", w.a.scenarioShared).single(), "results").results as unknown as { analysis: { months: number; risk?: { cost: number } }; full: { reasons: string[] } };
    const acid = { s: "Issue", n: "Management plan", sev: "allow", cost: 40000, months: 2, phase: "construction" };
    // No figures yet: it waits as Needs review (D4).
    expect(await save({ "Acid sulfate soils": { ...acid, cost: null, months: null } })).toEqual({ ok: true });
    expect((await siteRow(w.a.sharedSite)).checks).toEqual({ "Acid sulfate soils": { s: "Needs review", n: "Management plan" } });
    expect(await save(was)).toEqual({ ok: true });

    const before = await stored();
    expect(await save({ "Acid sulfate soils": acid })).toEqual({ ok: true });
    expect((await siteRow(w.a.sharedSite)).checks).toEqual({ "Acid sulfate soils": acid });
    const after = await stored();
    expect(after.analysis.risk?.cost).toBe(40000);
    expect(after.analysis.months).toBe(before.analysis.months + 2);

    expect(await save({ "Acid sulfate soils": { s: "Issue", n: "Class 1", sev: "stop" } })).toEqual({ ok: true });
    expect((await stored()).full.reasons).toContain("Deal-breaker: Acid sulfate soils (Class 1)");
    expect((await stored()).analysis).not.toHaveProperty("risk");
    expect(await save(was)).toEqual({ ok: true });
  });

  it("product tab: a changed selector applies its cost lines", async () => {
    const db = w.users.aAnalyst1.client;
    const p = (await inputsOf(w.a.scenarioShared)).product;
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "product", { product: { ...p, quality: "Luxury" } });
    expect(r).toEqual({ ok: true });
    const s = await inputsOf(w.a.scenarioShared);
    expect(s.product.quality).toBe("Luxury");
    expect(s.inputs.buildRate).toBe(5200);
  });

  it("sales tab: add, edit and remove sales, each audited", async () => {
    const db = w.users.aAnalyst1.client;
    const b = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
    const open = b.sales.find((s) => s.address === "1 Open St")!;
    const keep = { ...open, price: 2950000 };
    const drafts = [
      { id: keep.id, address: keep.address, sold_date: keep.sold_date, price: keep.price, land_m2: keep.land_m2, gfa_m2: keep.gfa_m2, beds: keep.beds, baths: keep.baths, cars: keep.cars, adjustment_pct: keep.adjustment_pct, source_url: keep.source_url, licensed: keep.licensed, included: keep.included },
      { address: "3 New St", sold_date: "2026-06-01", price: 3100000, land_m2: 310, gfa_m2: 210, beds: 4, baths: 3, cars: 1, adjustment_pct: 0, source_url: null, licensed: true, included: true },
    ];
    const r = await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, versionToken(b), "sales", { sales: drafts, inputs: { agentPct: 2.2 } });
    expect(r).toEqual({ ok: true });
    const after = must(await w.admin.from("sales_evidence").select("id, address, price, licensed, source").eq("site_id", w.a.sharedSite).order("address"), "sales") as {
      id: string;
      address: string;
      price: number;
      licensed: boolean;
      source: string;
    }[];
    expect(after.map((s) => [s.address, Number(s.price), s.licensed, s.source])).toEqual([
      ["1 Open St", 2950000, false, "manual"],
      ["3 New St", 3100000, true, "manual"],
    ]);
    const removedId = b.sales.find((s) => s.address === "2 Licensed St")!.id;
    expect((await audit("sales_evidence", removedId)).map((x) => x.action)).toContain("delete");
    expect((await audit("sales_evidence", open.id)).some((x) => x.action === "update" && x.detail.changed?.includes("price"))).toBe(true);
    const added = after.find((s) => s.address === "3 New St")!;
    expect((await audit("sales_evidence", added.id)).map((x) => x.action)).toContain("create");
  });
});

describe("possible duplicates: Same sale – merge (A2b)", () => {
  type Sale = { id: string; price: number; sold_date: string; source_url: string | null; source_urls: string[]; distinct_from: string[]; beds: number | null; description: string | null; licensed: boolean; included: boolean };
  const pair = async (tag: string) => {
    const base = { org_id: w.orgA, site_id: w.a.sharedSite, address: `${tag} Pair St, Testville` };
    const rows = must(
      await w.admin
        .from("sales_evidence")
        .insert([
          { ...base, sold_date: "2026-03-01", price: 2000000, source: "manual", source_url: "https://example.com/a", source_urls: [], licensed: false, included: true, accepted: true, beds: null, description: null },
          {
            ...base,
            sold_date: "2026-03-20",
            price: 2050000,
            source: "claude",
            source_url: "https://example.com/b",
            source_urls: ["https://example.com/c"],
            licensed: true,
            included: false,
            accepted: false,
            beds: 4,
            description: "New semi",
          },
        ])
        .select("id, sold_date"),
      "pair",
    ) as { id: string; sold_date: string }[];
    return { inPrice: rows.find((r) => r.sold_date === "2026-03-01")!.id, research: rows.find((r) => r.sold_date === "2026-03-20")!.id };
  };
  const saleRow = async (id: string) => (await w.admin.from("sales_evidence").select("*").eq("id", id).maybeSingle()).data as Sale | null;

  it("only editors may merge; the row used in the price is the one kept", async () => {
    const { inPrice, research } = await pair("11");
    const t = await token(w.users.aAnalyst1.client, w.a.sharedSite);
    const req = { keep: inPrice, remove: research, price: "keep" };
    expect(await mergeSales(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, t, req)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await mergeSales(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), w.a.sharedSite, t, req)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await mergeSales(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, t, { keep: research, remove: inPrice, price: "keep" })).toEqual({
      ok: false,
      error: "Keep the sale used in the price.",
    });
    expect(await saleRow(research)).not.toBeNull();
    await w.admin.from("sales_evidence").delete().in("id", [inPrice, research]);
  });

  it("rejecting the other price: kept row unchanged but for links and details; duplicate removed; audited; results current", async () => {
    const { inPrice, research } = await pair("12");
    const db = w.users.aAnalyst1.client;
    const r = await mergeSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), { keep: inPrice, remove: research, price: "keep" });
    expect(r).toEqual({ ok: true });
    const kept = (await saleRow(inPrice))!;
    expect([Number(kept.price), kept.sold_date, kept.included]).toEqual([2000000, "2026-03-01", true]);
    expect(kept.source_url).toBe("https://example.com/a");
    expect(kept.source_urls).toEqual(["https://example.com/b", "https://example.com/c"]);
    expect([kept.beds, kept.description, kept.licensed]).toEqual([4, "New semi", true]);
    expect(await saleRow(research)).toBeNull();
    expect((await audit("sales_evidence", research)).map((x) => x.action)).toContain("delete");
    const keptAudit = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "sales_evidence").eq("entity_id", inPrice), "audit") as {
      action: string;
      user_id: string;
      detail: { changed?: string[] };
    }[];
    expect(keptAudit.some((x) => x.action === "update" && x.user_id === w.users.aAnalyst1.id && x.detail.changed?.includes("source_urls"))).toBe(true);
    expect((await audit("sales_evidence", research)).some((x) => x.action === "delete" && x.user_id === w.users.aAnalyst1.id)).toBe(true);
    const b = (await loadSiteBundle(w.admin, w.a.sharedSite, { includeResearch: false }))!;
    expect(isCurrent(readStoredResults(b.scenario!.results), b)).toBe(true);
    await w.admin.from("sales_evidence").delete().eq("id", inPrice);
  });

  it("accepting the other price takes its price and date", async () => {
    const { inPrice, research } = await pair("13");
    const db = w.users.aAnalyst1.client;
    expect(await mergeSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), { keep: inPrice, remove: research, price: "other" })).toEqual({ ok: true });
    const kept = (await saleRow(inPrice))!;
    expect([Number(kept.price), kept.sold_date]).toEqual([2050000, "2026-03-20"]);
    expect(await saleRow(research)).toBeNull();
    await w.admin.from("sales_evidence").delete().eq("id", inPrice);
  });

  it("refuses a pair that isn't flagged, and a stale page", async () => {
    const db = w.users.aAnalyst1.client;
    const t = await token(db, w.a.sharedSite);
    const { inPrice, research } = await pair("14");
    // The page was loaded before these two existed: the token no longer matches.
    expect(await mergeSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, t, { keep: inPrice, remove: research, price: "keep" })).toEqual({ ok: false, error: CONFLICT });
    const other = must(await w.admin.from("sales_evidence").insert({ org_id: w.orgA, site_id: w.a.sharedSite, address: "99 Elsewhere Rd, Testville", sold_date: "2020-01-01", price: 900000, source: "manual" }).select("id").single(), "other") as { id: string };
    const r = await mergeSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), { keep: inPrice, remove: other.id, price: "keep" });
    expect(r).toEqual({ ok: false, error: "These two sales aren't flagged as a possible duplicate." });
    await w.admin.from("sales_evidence").delete().in("id", [inPrice, research, other.id]);
  });

  it("Not a duplicate – keep both: editors only; the flag clears from To resolve and stays cleared after a later research update; audited", async () => {
    const { inPrice, research } = await pair("15");
    const db = w.users.aAnalyst1.client;
    const req = { a: inPrice, b: research };
    const t = await token(db, w.a.sharedSite);
    expect(await keepBothSales(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, t, req)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await keepBothSales(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), w.a.sharedSite, t, req)).toEqual({ ok: false, error: NOT_ALLOWED });

    const flagged = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
    expect(duplicatePairs(flagged.sales)).toContainEqual([expect.any(String), expect.any(String)]);
    expect(toResolve(flagged, null).items.some((i) => i.id === `duplicates:${research}`)).toBe(true);

    expect(await keepBothSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), req)).toEqual({ ok: true });
    expect((await saleRow(inPrice))!.distinct_from).toEqual([research]);
    expect((await saleRow(research))!.distinct_from).toEqual([inPrice]);
    const cleared = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
    const ours = (p: [string, string]) => p.includes(inPrice) || p.includes(research);
    expect(duplicatePairs(cleared.sales).filter(ours)).toEqual([]);
    expect(toResolve(cleared, null).items.some((i) => i.id === `duplicates:${research}` || i.id === `duplicates:${inPrice}`)).toBe(false);
    for (const id of [inPrice, research]) {
      expect((await audit("sales_evidence", id)).some((x) => x.action === "update" && x.user_id === w.users.aAnalyst1.id && x.detail.changed?.includes("distinct_from"))).toBe(true);
    }

    // A later research run patches only the fields it found (research-run.ts): the decision stands.
    ok(await w.admin.from("sales_evidence").update({ price: 2060000, source_urls: ["https://example.com/d"] }).eq("id", research), "research-style update");
    const later = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
    expect(duplicatePairs(later.sales).filter(ours)).toEqual([]);
    // Asking again is refused: the pair is no longer flagged.
    expect((await keepBothSales(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), req)).ok).toBe(false);
    await w.admin.from("sales_evidence").delete().in("id", [inPrice, research]);
  });
});

describe("near misses: Add as sale… (research improvements part 2)", () => {
  const URL = "https://www.example.com/sold/37b-nearmiss-street";
  /** The address register's answer: the sale's official address at a point. */
  const register: FetchFn = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ features: [{ attributes: { address: "37B NEARMISS STREET TESTVILLE" }, geometry: { x: 151.1305, y: -33.9205 } }] }) });
  const request = (runId: string, over: Record<string, unknown> = {}) => ({ runId, index: 0, address: "37B Nearmiss St, Testville", price: 2582500, soldDate: "2026-09-25", beds: 5, ...over });
  let runId = "";
  let where: { lat: number | null; lng: number | null } = { lat: null, lng: null };

  beforeAll(async () => {
    const site = await siteRow(w.a.sharedSite);
    where = { lat: site.lat as number | null, lng: site.lng as number | null };
    ok(await w.admin.from("sites").update({ lat: -33.92, lng: 151.13 }).eq("id", w.a.sharedSite), "place the site");
    const run = must(
      await w.admin
        .from("research_runs")
        .insert({
          org_id: w.orgA,
          site_id: w.a.sharedSite,
          kind: "research",
          status: "ok",
          step_claude: { output: { nearMisses: [{ address: "37B Nearmiss St, Testville", reason: "price not published", note: "Price withheld", soldDate: "2026-09-25", precision: "day", price: null, beds: 5, gfa: 210, description: "New duplex half.", url: URL, seenIn: "opened" }] } },
        })
        .select("id")
        .single(),
      "run",
    ) as { id: string };
    runId = run.id;
  });

  afterAll(async () => {
    await w.admin.from("sales_evidence").delete().eq("site_id", w.a.sharedSite).eq("address", "37B Nearmiss St, Testville");
    await w.admin.from("research_runs").delete().eq("id", runId);
    await w.admin.from("sites").update(where).eq("id", w.a.sharedSite);
  });

  it("editors only; a changed list and missing price are refused", async () => {
    const t = await token(w.users.aAnalyst1.client, w.a.sharedSite);
    expect(await addNearMissSale(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, t, request(runId), register)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await addNearMissSale(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), w.a.sharedSite, t, request(runId), register)).toEqual({ ok: false, error: NOT_ALLOWED });
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    expect(await addNearMissSale(db, me, w.a.sharedSite, t, request(runId, { address: "38 Other St" }), register)).toEqual({ ok: false, error: NEAR_MISS_GONE });
    expect(await addNearMissSale(db, me, w.a.sharedSite, t, request(runId, { price: null }), register)).toMatchObject({ ok: false, errors: ["Price: enter the sale price"] });
  });

  it("Ignore and Restore (D1): editors only, hashed so a Viewer can't read the address, and audited", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    const nm = { runId, index: 0, address: "37B Nearmiss St, Testville" };
    const ignored = async () => (must(await w.admin.from("sites").select("ignored_near_misses").eq("id", w.a.sharedSite).single(), "site") as { ignored_near_misses: string[] }).ignored_near_misses;
    const t = await token(db, w.a.sharedSite);
    expect(await setNearMissIgnored(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, t, nm, true)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect((await setNearMissIgnored(w.users.aViewer.client, actor(w.users.aViewer, "admin"), w.a.sharedSite, await token(w.users.aViewer.client, w.a.sharedSite), nm, true)).ok).toBe(false);
    expect(await setNearMissIgnored(db, me, w.a.sharedSite, t, { ...nm, address: "38 Other St" }, true)).toEqual({ ok: false, error: NEAR_MISS_GONE });
    expect(await ignored()).toEqual([]);
    expect(await setNearMissIgnored(db, me, w.a.sharedSite, t, nm, true)).toEqual({ ok: true });
    const keys = await ignored();
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toMatch(/nearmiss/i);
    expect(await setNearMissIgnored(db, me, w.a.sharedSite, t, nm, false)).toEqual({ ok: false, error: CONFLICT });
    expect(await setNearMissIgnored(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), nm, false)).toEqual({ ok: true });
    expect(await ignored()).toEqual([]);
  });

  it("adds a research sale: unconfirmed, not used, licensed, link kept, placed, price entered by hand; audited; then refused as on file", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    expect(await addNearMissSale(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), request(runId), register)).toEqual({ ok: true });
    const row = must(await w.admin.from("sales_evidence").select("*").eq("site_id", w.a.sharedSite).eq("address", "37B Nearmiss St, Testville").single(), "row") as Record<string, unknown>;
    expect(row).toMatchObject({ source: "claude", licensed: true, accepted: false, included: false, run_id: runId, source_url: URL, seen_in: "opened", address_key: "37B NEARMISS STREET TESTVILLE", distance_basis: "address", beds: 5 });
    expect(Number(row.price)).toBe(2582500);
    // 151.1305, -33.9205 from 151.13, -33.92: about 73 m.
    expect(Number(row.distance_m)).toBeGreaterThan(60);
    expect(Number(row.distance_m)).toBeLessThan(90);
    expect(row.field_sources).toMatchObject({ price: { source: "Entered by hand", by: w.users.aAnalyst1.id } });
    expect((await audit("sales_evidence", row.id as string)).some((x) => x.action === "create" && x.user_id === w.users.aAnalyst1.id)).toBe(true);

    const again = await addNearMissSale(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), request(runId), register);
    const onFile = { ok: false, error: "This sale is already on file: 37B Nearmiss St, Testville." };
    expect(again).toEqual(onFile);
    // Another price and a date years apart don't get it in twice either.
    expect(await addNearMissSale(db, me, w.a.sharedSite, await token(db, w.a.sharedSite), request(runId, { price: 1500000, soldDate: "2023-02-01" }), register)).toEqual(onFile);
  });

  it("two adds at the same moment: only one gets in", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    ok(await w.admin.from("sales_evidence").delete().eq("site_id", w.a.sharedSite).eq("address", "37B Nearmiss St, Testville"), "clear");
    const t = await token(db, w.a.sharedSite);
    const both = await Promise.all([addNearMissSale(db, me, w.a.sharedSite, t, request(runId), register), addNearMissSale(db, me, w.a.sharedSite, t, request(runId, { soldDate: "2026-06-25" }), register)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const rows = must(await w.admin.from("sales_evidence").select("id").eq("site_id", w.a.sharedSite).eq("address", "37B Nearmiss St, Testville"), "rows") as unknown[];
    expect(rows).toHaveLength(1);
  });

  it("changing a research sale's price in the Sales editor records Entered by hand", async () => {
    const db = w.users.aAnalyst1.client;
    const b = (await loadSiteBundle(db, w.a.sharedSite, { includeResearch: false }))!;
    const drafts = b.sales.map((s) => ({ id: s.id, address: s.address, sold_date: s.sold_date, price: s.address === "37B Nearmiss St, Testville" ? 2600000 : s.price, land_m2: s.land_m2, gfa_m2: s.gfa_m2, beds: s.beds, baths: s.baths, cars: s.cars, adjustment_pct: s.adjustment_pct, source_url: s.source_url, licensed: s.licensed, included: s.included }));
    expect(await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, versionToken(b), "sales", { sales: drafts })).toEqual({ ok: true });
    const row = must(await w.admin.from("sales_evidence").select("price, field_sources").eq("site_id", w.a.sharedSite).eq("address", "37B Nearmiss St, Testville").single(), "row") as { price: number; field_sources: { price: { source: string; by: string; at: string } } };
    expect(Number(row.price)).toBe(2600000);
    expect(row.field_sources.price).toMatchObject({ source: "Entered by hand", by: w.users.aAnalyst1.id });
  });
});

describe("accept and check later (D1)", () => {
  it("parks an unconfirmed value, refuses anything else, opens again on a change, and is audited", async () => {
    const db = w.users.aAnalyst1.client;
    const me = actor(w.users.aAnalyst1, "analyst");
    const made = await createSite(db, me, { address: "12 Later St, Testville", siteArea: 650, frontage: 16, share: true });
    if (!made.ok) throw new Error(made.error);
    const id = made.siteId;
    const site = async () => must(await w.admin.from("sites").select("name, address, check_later, site_area_accepted").eq("id", id).single(), "site") as { name: string; address: string; check_later: Record<string, unknown>; site_area_accepted: boolean };
    expect(await site()).toMatchObject({ name: "12 Later St, Testville", address: "12 Later St, Testville", check_later: {} });
    const item = "unconfirmed:siteArea";
    const t = await token(db, id);
    expect(await setCheckLater(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), id, t, item, true)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect((await setCheckLater(w.users.aViewer.client, actor(w.users.aViewer, "admin"), id, await token(w.users.aViewer.client, id), item, true)).ok).toBe(false);
    // A blank zone is a gap, not a value to accept.
    expect(await setCheckLater(db, me, id, t, "gaps:zone", true)).toEqual({ ok: false, error: NOT_CHECK_LATER });
    expect(await setCheckLater(db, me, id, t, item, true)).toEqual({ ok: true });
    const parked = await site();
    expect(Object.keys(parked.check_later)).toEqual([item]);
    expect(parked.check_later[item]).toMatchObject({ by: w.users.aAnalyst1.id, basis: expect.any(String) });
    expect(parked.site_area_accepted).toBe(false); // still unconfirmed
    expect((await audit("sites", id)).some((x) => x.action === "update" && x.detail.changed?.includes("check_later"))).toBe(true);
    expect(await setCheckLater(db, me, id, t, item, false)).toEqual({ ok: false, error: CONFLICT });
    const later = async () => {
      const b = (await loadSiteBundle(db, id, { includeResearch: true }))!;
      return toResolve(b, evaluateSite(b)).checkLater.map((i) => i.id);
    };
    expect(await later()).toEqual([item]);
    expect(await saveEdit(db, me, id, await token(db, id), "site", { site: { site_area_m2: 655, site_area_accepted: false } })).toEqual({ ok: true });
    expect(await later()).toEqual([]);
    // Correcting the address renames the site too; a nickname stays.
    expect(await saveEdit(db, me, id, await token(db, id), "site", { site: { address: "14 Later St, Testville" } })).toEqual({ ok: true });
    expect((await site()).name).toBe("14 Later St, Testville");
    expect(await saveEdit(db, me, id, await token(db, id), "site", { site: { name: "Tuga" } })).toEqual({ ok: true });
    expect(await saveEdit(db, me, id, await token(db, id), "site", { site: { address: "16 Later St, Testville" } })).toEqual({ ok: true });
    expect(await site()).toMatchObject({ name: "Tuga", address: "16 Later St, Testville" });
  });
});

describe("variation sought", () => {
  beforeAll(async () => {
    // Back to the viable benchmark scenario (earlier tests made it uneconomic).
    must(await w.admin.from("scenarios").update({ inputs: MARRICKVILLE, product: PRODUCT }).eq("id", w.a.scenarioShared).select("id"), "reset scenario");
  });

  it("can't be sought on a test that passes, or on permissibility", async () => {
    const db = w.users.aAnalyst1.client;
    const t = await token(db, w.a.sharedSite);
    expect(await setVariation(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, t, "siteArea", { clause: "cl 4.6", note: "x" })).toEqual({
      ok: false,
      error: "This test passes, so no variation is needed.",
    });
    expect((await setVariation(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, t, "permissibility", { note: "x" })).ok).toBe(false);
  });

  it("on a failed frontage: stored with who and when; verdict Marginal instead of No-go", async () => {
    const db = w.users.aAnalyst1.client;
    // Confirm every control and make the frontage fail.
    const confirm = Object.fromEntries(["minLot", "minFront", "maxFSR", "maxHt", "minSub"].map((k) => [k, { value: { minLot: 450, minFront: 12, maxFSR: 0.6, maxHt: 9.5, minSub: 250 }[k], source: "LEP", accepted: true }]));
    expect(await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "site", { site: { frontage_m: 10 }, controls: confirm, checks: {} })).toEqual({ ok: true });
    const before = readStoredResults((await inputsOf(w.a.scenarioShared)).results)!;
    expect(before.standards!.find((t) => t.id === "frontage")!.status).toBe("fail");
    expect(before.summary!.verdictFull).toBe("no-go");

    const r = await setVariation(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "frontage", {
      clause: "cl 4.6",
      note: "Frontage 10 m; neighbouring lots are similar",
      setBy: "someone-else", // ignored: the server sets who and when
    });
    expect(r).toEqual({ ok: true });
    const v = (await siteRow(w.a.sharedSite)).variations as Record<string, Record<string, string>>;
    expect(v.frontage).toMatchObject({ clause: "cl 4.6", note: "Frontage 10 m; neighbouring lots are similar", setBy: w.users.aAnalyst1.id });
    expect(Date.parse(v.frontage.setAt)).toBeGreaterThan(Date.now() - 60_000);
    const res = readStoredResults((await inputsOf(w.a.scenarioShared)).results)!;
    expect(res.standards!.find((t) => t.id === "frontage")).toMatchObject({ status: "unresolved", variation: "sought" });
    expect(res.summary!.verdictFull).toBe("marginal");
    expect(res.full!.reasons).toContain("Fails: Frontage ≥ min (variation sought)");
    expect((await audit("sites", w.a.sharedSite)).some((x) => x.detail.changed?.includes("variations"))).toBe(true);
  });

  it("needs a note; a Viewer can't set one; it can be cleared", async () => {
    const db = w.users.aAnalyst1.client;
    expect(await setVariation(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "height", { note: " " })).toMatchObject({
      ok: false,
      errors: ["Note: say why a variation is justified"],
    });
    const vt = await token(w.users.aViewer.client, w.a.sharedSite);
    expect(await setVariation(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), w.a.sharedSite, vt, "frontage", null)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await setVariation(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "frontage", null)).toEqual({ ok: true });
    expect((await siteRow(w.a.sharedSite)).variations).toEqual({});
  });

  it("the database refuses unknown keys and non-objects", async () => {
    for (const bad of [{ permissibility: { note: "x" } }, { junk: {} }, [], "x"]) {
      const res = await w.admin.from("sites").update({ variations: bad }).eq("id", w.a.sharedSite).select("id");
      expect(res.error?.code, JSON.stringify(bad)).toBe("23514");
    }
  });

  it("the database accepts a variation on site area per dwelling (4c migration), alone and with the others", async () => {
    const entry = { clause: "cl 4.6", note: "x", setBy: w.users.aAnalyst1.id, setAt: "2026-12-06T00:00:00Z" };
    for (const ok of [{ sitePerDwelling: entry }, { siteArea: entry, sitePerDwelling: entry, frontage: entry, fsr: entry, height: entry, subdivision: entry }]) {
      const res = await w.admin.from("sites").update({ variations: ok }).eq("id", w.a.sharedSite).select("id");
      expect(res.error, JSON.stringify(Object.keys(ok))).toBeNull();
    }
    must(await w.admin.from("sites").update({ variations: {} }).eq("id", w.a.sharedSite).select("id"), "clear variations");
  });
});

describe("stages and gates (A2)", () => {
  // "A private": complete and calculating, quick mode, research done, no planning lookup, no sales, a $3m price override.
  const me = () => actor(w.users.aAnalyst1, "analyst");
  const db = () => w.users.aAnalyst1.client;
  const reset = async () => {
    must(await w.admin.from("sites").update({ status: "screening", gate_waivers: {} }).eq("id", w.a.privateSite).select("id"), "reset stage");
    must(await w.admin.from("scenarios").update({ mode: "quick" }).eq("id", w.a.scenarioPrivate).select("id"), "reset mode");
  };

  it("a forward move with an open item is refused, saying what's open; nothing changes", async () => {
    await reset();
    const r = await moveStage(db(), me(), w.a.privateSite, await token(db(), w.a.privateSite), "full");
    expect(r).toMatchObject({ ok: false, error: GATE_OPEN });
    expect((r as { errors: string[] }).errors).toEqual(["Address and planning lookup: Planning lookup not run yet"]);
    expect((await siteRow(w.a.privateSite)).status).toBe("screening");
    expect((await inputsOf(w.a.scenarioPrivate)).mode).toBe("quick");
  });

  it("waived with a reason, the move goes ahead and the mode follows; audited as the owner", async () => {
    await reset();
    expect(await setWaiver(db(), me(), w.a.privateSite, await token(db(), w.a.privateSite), "quick.lookup", "  Lookup service down; values from the s10.7 ")).toEqual({ ok: true });
    const waivers = (await siteRow(w.a.privateSite)).gate_waivers as Record<string, { reason: string; by: string; at: string }>;
    expect(waivers["quick.lookup"]).toMatchObject({ reason: "Lookup service down; values from the s10.7", by: w.users.aAnalyst1.id });
    expect(await moveStage(db(), me(), w.a.privateSite, await token(db(), w.a.privateSite), "full")).toEqual({ ok: true });
    expect((await siteRow(w.a.privateSite)).status).toBe("full");
    expect((await inputsOf(w.a.scenarioPrivate)).mode).toBe("full");
    const rows = await audit("sites", w.a.privateSite);
    expect(rows.some((x) => x.action === "update" && x.user_id === w.users.aAnalyst1.id && x.detail.changed?.includes("gate_waivers"))).toBe(true);
    expect(rows.some((x) => x.action === "update" && x.user_id === w.users.aAnalyst1.id && x.detail.changed?.includes("status"))).toBe(true);
  });

  it("the full gate: the price override's reason is the sales waiver; then Prior to offer", async () => {
    // Continues from Full feasibility.
    const t = async () => token(db(), w.a.privateSite);
    const r = await moveStage(db(), me(), w.a.privateSite, await t(), "prior_to_offer");
    expect(r).toMatchObject({ ok: false, error: GATE_OPEN });
    const open = (r as { errors: string[] }).errors.map((e) => e.split(":")[0]);
    expect(open).toEqual(["3 confirmed sales in the price, or an appraisal", "Pathway assessed"]);
    expect(await setWaiver(db(), me(), w.a.privateSite, await t(), "full.sales", "Override from two agents' appraisals")).toEqual({ ok: true });
    expect(await setWaiver(db(), me(), w.a.privateSite, await t(), "full.pathway", "Pathway settled at pre-DA")).toEqual({ ok: true });
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "prior_to_offer")).toEqual({ ok: true });
    expect((await siteRow(w.a.privateSite)).status).toBe("prior_to_offer");
    // The gate into Offer made (C3) is in offer.test.ts.
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "offer")).toMatchObject({ ok: false, error: GATE_OPEN });
  });

  it("the sales waiver needs a price override; a waiver can be withdrawn", async () => {
    const t = async () => token(db(), w.a.privateSite);
    const before = (await inputsOf(w.a.scenarioPrivate)).inputs;
    must(await w.admin.from("scenarios").update({ inputs: { ...before, priceOverride: 0 } }).eq("id", w.a.scenarioPrivate).select("id"), "no override");
    expect(await setWaiver(db(), me(), w.a.privateSite, await t(), "full.sales", "Because")).toEqual({ ok: false, error: 'Use 3 confirmed sales, an appraisal or "Accept, check later" on Sales, or enter your own price there first.' });
    must(await w.admin.from("scenarios").update({ inputs: before }).eq("id", w.a.scenarioPrivate).select("id"), "restore");
    expect(await setWaiver(db(), me(), w.a.privateSite, await t(), "full.pathway", null)).toEqual({ ok: true });
    expect(((await siteRow(w.a.privateSite)).gate_waivers as Record<string, unknown>)["full.pathway"]).toBeUndefined();
  });

  it("refuses a missing reason, an unknown item and the result items", async () => {
    const t = async () => token(db(), w.a.privateSite);
    expect(await setWaiver(db(), me(), w.a.privateSite, await t(), "quick.zone", "  ")).toEqual({ ok: false, error: "Give a short reason for waiving this." });
    for (const item of ["full.result", "quick.result", "nonsense"]) {
      expect(await setWaiver(db(), me(), w.a.privateSite, await t(), item, "Because")).toEqual({ ok: false, error: "This item can't be waived." });
    }
  });

  it("the database refuses a result waiver, an unknown key and an unknown stage, even with the secret key", async () => {
    for (const gate_waivers of [{ "full.result": { reason: "x" } }, { "quick.result": { reason: "x" } }, { nonsense: { reason: "x" } }, []]) {
      const res = await w.admin.from("sites").update({ gate_waivers }).eq("id", w.a.privateSite).select("id");
      expect(res.error?.code, JSON.stringify(gate_waivers)).toBe("23514");
    }
    expect((await w.admin.from("sites").update({ status: "sold" }).eq("id", w.a.privateSite).select("id")).error?.code).toBe("23514");
    expect((await w.admin.from("sites").update({ status: "prior_to_offer" }).eq("id", w.a.privateSite).select("id")).error).toBeNull();
  });

  it("moving back always works, needs no gate, and the mode follows; Not proceeding keeps the mode", async () => {
    const t = async () => token(db(), w.a.privateSite);
    must(await w.admin.from("sites").update({ gate_waivers: {} }).eq("id", w.a.privateSite).select("id"), "no waivers");
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "screening")).toEqual({ ok: true });
    expect((await inputsOf(w.a.scenarioPrivate)).mode).toBe("quick");
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "not_proceeding", new Date(), "Not stacking up")).toEqual({ ok: true });
    expect((await siteRow(w.a.privateSite)).status).toBe("not_proceeding");
    expect((await inputsOf(w.a.scenarioPrivate)).mode).toBe("quick");
    // Reopening further than the stage it came from passes the gates from there.
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "full")).toMatchObject({ ok: false, error: GATE_OPEN });
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "screening")).toEqual({ ok: true });
    expect((await moveStage(db(), me(), w.a.privateSite, await t(), "sold")).ok).toBe(false);
  });

  it("after a move the site reads the new stage at once; a later save keeps it; a save from before the move is refused, not undone", async () => {
    const t = async () => token(db(), w.a.privateSite);
    must(await w.admin.from("sites").update({ status: "screening", gate_waivers: { "quick.lookup": { reason: "Lookup down", by: w.users.aAnalyst1.id, at: "2026-12-15T00:00:00Z" } } }).eq("id", w.a.privateSite).select("id"), "ready");
    const before = await t();
    expect(await moveStage(db(), me(), w.a.privateSite, before, "full")).toEqual({ ok: true });
    // The user's own client reads the new stage straight away (no cache in between).
    expect((await loadSiteBundle(db(), w.a.privateSite, { includeResearch: true }))!.site.status).toBe("full");
    // A page loaded before the move can't save over it.
    expect(await saveEdit(db(), me(), w.a.privateSite, before, "costs", { inputs: { demo: 41000 } })).toEqual({ ok: false, error: CONFLICT });
    // Saves from the refreshed page, on several tabs, leave the stage alone.
    expect(await saveEdit(db(), me(), w.a.privateSite, await t(), "costs", { inputs: { demo: 41000 } })).toEqual({ ok: true });
    expect(await saveEdit(db(), me(), w.a.privateSite, await t(), "site", { site: { zone: "R2 Low Density" } })).toEqual({ ok: true });
    expect(await saveEdit(db(), me(), w.a.privateSite, await t(), "quick", { inputs: { mBuild: 11 } })).toEqual({ ok: true });
    const row = await siteRow(w.a.privateSite);
    expect(row.status).toBe("full");
    expect((await inputsOf(w.a.scenarioPrivate)).mode).toBe("full");
    must(await w.admin.from("sites").update({ status: "screening", gate_waivers: {} }).eq("id", w.a.privateSite).select("id"), "reset");
    must(await w.admin.from("scenarios").update({ mode: "quick" }).eq("id", w.a.scenarioPrivate).select("id"), "reset mode");
  });

  it("the gate is judged on fresh data at the move: confirm all, untick one, move → blocked, naming it; the stage stays", async () => {
    const t = async () => token(db(), w.a.privateSite);
    // Full feasibility, with what this test site can't have (sales, a lookup) waived: nothing else open.
    must(
      await w.admin
        .from("sites")
        .update({
          status: "full",
          gate_waivers: {
            "full.sales": { reason: "Price override from appraisals", by: w.users.aAnalyst1.id, at: "2026-12-15T00:00:00Z" },
            "full.pathway": { reason: "Settled at pre-DA", by: w.users.aAnalyst1.id, at: "2026-12-15T00:00:00Z" },
          },
        })
        .eq("id", w.a.privateSite)
        .select("id"),
      "full, waived",
    );
    must(await w.admin.from("scenarios").update({ mode: "full" }).eq("id", w.a.scenarioPrivate).select("id"), "full mode");
    const loaded = (await loadSiteBundle(db(), w.a.privateSite, { includeResearch: true }))!;
    const { gates } = siteGates(loaded, evaluateSite(loaded));
    expect(gates.full.open).toBe(0);
    const pageToken = await t(); // the page that showed "Ready for Prior to offer"

    // Untick Max FSR's Confirmed box and save (from a fresh page, as the editor does).
    const controls = loaded.site.controls as Record<string, { value: number; source: string; accepted: boolean }>;
    expect(await saveEdit(db(), me(), w.a.privateSite, await t(), "site", { controls: { maxFSR: { ...controls.maxFSR, accepted: false } } })).toEqual({ ok: true });

    // A move from the refreshed page is judged afresh: blocked, naming the value.
    const r = await moveStage(db(), me(), w.a.privateSite, await t(), "prior_to_offer");
    expect(r).toMatchObject({ ok: false, error: GATE_OPEN });
    expect((r as { errors: string[] }).errors).toEqual([expect.stringMatching(/^Values confirmed: Max FSR .*0\.6:1/)]);
    // The page from before the untick can't move it either.
    expect(await moveStage(db(), me(), w.a.privateSite, pageToken, "prior_to_offer")).toEqual({ ok: false, error: CONFLICT });
    expect((await siteRow(w.a.privateSite)).status).toBe("full");
    // The gate (and so the dialog) lists that row, with its link.
    const after = (await loadSiteBundle(db(), w.a.privateSite, { includeResearch: true }))!;
    const item = siteGates(after, evaluateSite(after)).gates.full.items.find((i) => i.id === "full.unconfirmed")!;
    expect(item.state).toBe("open");
    expect(item.items.map((x) => [x.short, x.href])).toEqual([["Max FSR (dual occupancy, whole site) — unconfirmed", `/sites/${w.a.privateSite}/full/site#field-maxFSR`]]);

    // Tick it again: the move goes through.
    expect(await saveEdit(db(), me(), w.a.privateSite, await t(), "site", { controls: { maxFSR: { ...controls.maxFSR, accepted: true } } })).toEqual({ ok: true });
    expect(await moveStage(db(), me(), w.a.privateSite, await t(), "prior_to_offer")).toEqual({ ok: true });
    must(await w.admin.from("sites").update({ status: "screening", gate_waivers: {} }).eq("id", w.a.privateSite).select("id"), "reset");
    must(await w.admin.from("scenarios").update({ mode: "quick" }).eq("id", w.a.scenarioPrivate).select("id"), "reset mode");
  });

  it("refuses a stale page", async () => {
    const stale = await token(db(), w.a.privateSite);
    must(await w.admin.from("sites").update({ zone: "R2 Low Density Residential" }).eq("id", w.a.privateSite).select("id"), "someone else edits");
    expect(await moveStage(db(), me(), w.a.privateSite, stale, "not_proceeding")).toEqual({ ok: false, error: CONFLICT });
    expect(await setWaiver(db(), me(), w.a.privateSite, stale, "quick.zone", "Because")).toEqual({ ok: false, error: CONFLICT });
  });

  it("another Analyst, a Viewer and the other org can't move or waive; a forged role writes nothing", async () => {
    const before = await siteRow(w.a.sharedSite);
    for (const [u, role, org] of [
      [w.users.aAnalyst2, "analyst", undefined],
      [w.users.aViewer, "viewer", undefined],
    ] as const) {
      const t = await token(u.client, w.a.sharedSite);
      expect(await moveStage(u.client, actor(u, role, org), w.a.sharedSite, t, "not_proceeding")).toEqual({ ok: false, error: NOT_ALLOWED });
      expect(await setWaiver(u.client, actor(u, role, org), w.a.sharedSite, t, "quick.zone", "Because")).toEqual({ ok: false, error: NOT_ALLOWED });
      expect((await moveStage(u.client, actor(u, "admin"), w.a.sharedSite, t, "not_proceeding")).ok).toBe(false);
      expect((await setWaiver(u.client, actor(u, "admin"), w.a.sharedSite, t, "quick.zone", "Because")).ok).toBe(false);
    }
    const t = await token(w.admin, w.a.sharedSite);
    expect(await moveStage(w.users.bAnalyst.client, actor(w.users.bAnalyst, "analyst", w.orgB), w.a.sharedSite, t, "not_proceeding")).toEqual({ ok: false, error: NOT_FOUND });
    const after = await siteRow(w.a.sharedSite);
    expect([after.status, after.gate_waivers, after.updated_at]).toEqual([before.status, before.gate_waivers, before.updated_at]);
  });
});

describe("New site", () => {
  it("Analyst: private by default, created_by them, quick duplex scenario, unconfirmed empty controls, results stored", async () => {
    const db = w.users.aAnalyst2.client;
    const r = await createSite(db, actor(w.users.aAnalyst2, "analyst"), { name: "N private", address: "5 Test St", siteArea: 650, frontage: 16, share: false });
    expect(r.ok).toBe(true);
    const id = (r as { siteId: string }).siteId;
    const site = await siteRow(id);
    expect(site).toMatchObject({ created_by: w.users.aAnalyst2.id, visibility: "private", permissibility: "Check", status: "screening", site_area_m2: 650, frontage_m: 16 });
    expect((site.controls as Record<string, { accepted: boolean; value: null }>).minFront).toEqual({ value: null, source: "Not yet entered", accepted: false });
    const scen = must(await w.admin.from("scenarios").select("id, dev_type, mode, results").eq("site_id", id).single(), "scenario") as { id: string; dev_type: string; mode: string; results: unknown };
    expect(site.active_scenario_id).toBe(scen.id);
    expect(scen).toMatchObject({ dev_type: "duplex", mode: "quick" });
    expect(readStoredResults(scen.results)!.status).toBe("incomplete");
    expect(await loadSiteBundle(w.users.aAnalyst1.client, id, { includeResearch: false })).toBeNull(); // private
    expect((await audit("sites", id)).map((x) => x.action)).toContain("create");
  });

  it("shared when asked; Viewers can't create; a forged owner is refused by RLS and leaves nothing", async () => {
    const shared = await createSite(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), { name: "N shared", share: true });
    expect(shared.ok).toBe(true);
    expect((await siteRow((shared as { siteId: string }).siteId)).visibility).toBe("organisation");

    expect(await createSite(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), { name: "V" })).toEqual({ ok: false, error: "You can't add sites." });
    const forged = await createSite(w.users.aViewer.client, actor(w.users.aViewer, "analyst"), { name: "Forged viewer" });
    expect(forged.ok).toBe(false);
    const spoof = await createSite(w.users.aAnalyst2.client, { ...actor(w.users.aAnalyst2, "analyst"), userId: w.users.aAnalyst1.id }, { name: "Spoofed owner" });
    expect(spoof.ok).toBe(false);
    const left = must(await w.admin.from("sites").select("id").in("name", ["Forged viewer", "Spoofed owner"]).eq("org_id", w.orgA), "leftovers");
    expect(left).toEqual([]);
  });
});

describe("New site clean-up (A1: Analysts can't delete sites)", () => {
  /** The Analyst's client, with the scenario insert made to fail. */
  function failingScenarios(db: SupabaseClient): SupabaseClient {
    return new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "from") return Reflect.get(target, prop, receiver);
        return (table: string) =>
          table === "scenarios"
            ? { insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "TEST" } }) }) }) }
            : target.from(table);
      },
    }) as SupabaseClient;
  }

  it("a half-made site is removed with the secret key, scoped to its creator; the Analyst's own delete would leave it", async () => {
    const me = actor(w.users.aAnalyst2, "analyst");
    const name = `${w.runId} half-made`;
    const r = await createSite(failingScenarios(w.users.aAnalyst2.client), me, { name, share: false }, new Date(), (id) => removeHalfMadeSite(w.admin, me, id));
    expect(r).toEqual({ ok: false, error: "Couldn't create the site. Try again." });
    expect(must(await w.admin.from("sites").select("id").eq("name", name), "gone")).toEqual([]);

    // With the default clean-up (the Analyst's own login), RLS keeps the site: the reason for the change.
    const kept = `${w.runId} half-made 2`;
    await createSite(failingScenarios(w.users.aAnalyst2.client), me, { name: kept, share: false });
    const left = must(await w.admin.from("sites").select("id").eq("name", kept), "left") as { id: string }[];
    expect(left).toHaveLength(1);
    // removeHalfMadeSite won't touch someone else's site, or a site with a scenario linked.
    expect(await removeHalfMadeSite(w.admin, actor(w.users.aAnalyst1, "analyst"), left[0].id)).toBe(false);
    const whole = await createSite(w.users.aAnalyst2.client, me, { name: `${w.runId} whole`, share: false });
    expect(await removeHalfMadeSite(w.admin, me, (whole as { siteId: string }).siteId)).toBe(false);
    expect(await removeHalfMadeSite(w.admin, me, left[0].id)).toBe(true);
  });
});

describe("Results out of date for Viewers (resultsCurrent)", () => {
  it("answers only for sites the user can read, with booleans only", async () => {
    const r = await resultsCurrent(w.users.aViewer.client, w.admin, [w.a.sharedSite, w.a.privateSite, w.b.site, "not-a-uuid"]);
    expect([...r.keys()]).toEqual([w.a.sharedSite]);
    for (const v of r.values()) expect(typeof v).toBe("boolean");
    expect(JSON.stringify([...r])).toBe(JSON.stringify([[w.a.sharedSite, r.get(w.a.sharedSite)]]));
    expect((await resultsCurrent(w.users.bAnalyst.client, w.admin, [w.a.sharedSite])).size).toBe(0);
  });

  it("turns false when inputs change after saving (including a licensed sale the Viewer can't see)", async () => {
    const db = w.users.aAnalyst1.client;
    expect(await saveEdit(db, actor(w.users.aAnalyst1, "analyst"), w.a.sharedSite, await token(db, w.a.sharedSite), "costs", { inputs: { demo: 50000 } })).toEqual({ ok: true });
    expect((await resultsCurrent(w.users.aViewer.client, w.admin, [w.a.sharedSite])).get(w.a.sharedSite)).toBe(true);
    must(await w.admin.from("sales_evidence").update({ price: 3300000 }).eq("site_id", w.a.sharedSite).eq("licensed", true).select("id"), "licensed price");
    expect((await resultsCurrent(w.users.aViewer.client, w.admin, [w.a.sharedSite])).get(w.a.sharedSite)).toBe(false);
  });
});
