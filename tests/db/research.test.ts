/**
 * Claude research (Phase 5c-2) against STAGING, as each role's RLS client,
 * with Claude AND the NSW services replayed from recorded fixtures: no paid
 * API and no network (tests/no-paid-api.ts makes any Anthropic call throw).
 *
 * Covers: the reservation before the call and its settlement or release; the
 * planning step (run, or reused under 7 days); results into the site under
 * the 5a rules with the Portal as the authority; sales added unconfirmed,
 * de-duplicated, licensed and not used in the price; who may run it; the
 * budget refusal; a stale run; and the M5c-2 constraints.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildEngineRequest } from "../../src/lib/sites/engine-request.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replayFetch } from "@/lib/planning/test-fetch";
import { answerMessage, replayClaude } from "@/lib/research/test-claude";
import { versionToken, type SaleDraft } from "@/lib/sites/edit";
import { readFieldMeta } from "@/lib/sites/field-meta";
import { loadSiteBundle } from "@/lib/sites/load";
import { decideProposal } from "@/lib/sites/planning-run";
import { readProposals } from "@/lib/sites/proposals";
import { executeResearch, NO_ADDRESS, researchStatus, RUNNING_ALREADY, startResearch, STALE_ERROR } from "@/lib/sites/research-run";
import { PORTAL_DIFFERS } from "@/lib/sites/research-proposals";
import { NOT_ALLOWED, saveEdit, type Actor } from "@/lib/sites/save";
import { kindOf, type ClaudeFn } from "@/lib/research/call";
import type { FetchFn } from "@/lib/planning/arcgis";
import { currencyOf } from "@/lib/sites/staleness";
import { applyDistanceBackfill, planDistanceBackfill } from "@/lib/sites/backfill-distances";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
const EARLWOOD = "43 Prince Edward Ave, Earlwood";
const NOW = new Date("2026-12-09T08:00:00Z");
const actor = (u: TestUser, role: Actor["role"]): Actor => ({ userId: u.id, orgId: w.orgA, role });
const siteRow = async (id: string) => must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>;
const runRow = async (id: string) => must(await w.admin.from("research_runs").select("*").eq("id", id).single(), "run") as Record<string, unknown>;
const usageRow = async (id: string) => must(await w.admin.from("api_usage").select("*").eq("id", id).single(), "usage") as Record<string, unknown>;
const salesOf = async (siteId: string) => must(await w.admin.from("sales_evidence").select("*").eq("site_id", siteId).order("address"), "sales") as Record<string, unknown>[];
const setCap = async (cap: number) => ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: cap }).eq("id", w.orgA), "cap");

async function newSite(u: TestUser, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await createShared(u.client, actor(u, "analyst"), { name: `5c ${Math.random().toString(36).slice(2, 7)}`, address: EARLWOOD, ...extra });
  if (!r.ok) throw new Error(`create: ${r.error}`);
  return r.siteId;
}

/** Starts and runs research to the end, as `u`. */
async function research(u: TestUser, siteId: string, claude: ClaudeFn = replayClaude("earlwood"), role: Actor["role"] = "analyst", now = NOW) {
  const a = actor(u, role);
  const started = await startResearch(u.client, w.admin, a, siteId, { now });
  if (!started.ok) throw new Error(`start: ${started.error}`);
  const usage = await usageRow(started.usageId);
  const result = await executeResearch(u.client, w.admin, a, siteId, started.runId, started.usageId, { claude, fetchFn: replayFetch(["earlwood"]), now });
  return { ...started, result, reservedRow: usage };
}

beforeAll(async () => {
  w = await createWorld();
  await setCap(100);
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("a research run", () => {
  let siteId: string;
  let run: Awaited<ReturnType<typeof research>>;
  let claude: ReturnType<typeof replayClaude>;

  beforeAll(async () => {
    siteId = await newSite(w.users.aAnalyst1);
    claude = replayClaude("earlwood");
    run = await research(w.users.aAnalyst1, siteId, claude);
  });

  it("reserves A$12 before the call, then settles at the actual cost", async () => {
    expect(run.reservedRow).toMatchObject({ status: "reserved", reserved_aud: 12, kind: "research", run_id: run.runId, site_id: siteId });
    const u = await usageRow(run.usageId);
    // Two calls side by side (part 4), each replaying the fixture: one settlement for both.
    expect(u).toMatchObject({ status: "settled", model: "claude-opus-5-5", cost_usd: 0.8512, usd_aud_rate: 1.55 });
    expect(Number(u.cost_aud)).toBeCloseTo(1.3194, 4);
    expect(run.result).toMatchObject({ status: "partial", salesAdded: 2, costUsd: 0.8512, error: null });
  });

  it("ran the planning lookup first and gave Claude the Portal's values as the authority", async () => {
    const r = await runRow(run.runId);
    expect(r).toMatchObject({ kind: "research", status: "partial", run_by: w.users.aAnalyst1.id, model: "claude-opus-5-5", cost_aud: 0, searches: 0 });
    expect(r.steps).toMatchObject({ planning: { status: "done", reused: false }, claude: { status: "done" }, sales_research: { status: "done" }, sales: { status: "done", added: 2 } });
    expect(r.inputs).toMatchObject({ kind: "research", address: EARLWOOD, devType: "duplex", promptVersion: expect.stringMatching(/^5c-2/), model: "claude-opus-5-5", effort: "medium" });
    // Planning and sales: a request and its continuation each.
    expect(claude.requests.map(kindOf).sort()).toEqual(["planning", "planning", "sales", "sales"]);
    const first = (k: string) => claude.requests.find((q) => kindOf(q) === k)!.messages[0].content as string;
    expect(first("planning")).toContain('"value":"R2 Low Density Residential"');
    expect(first("sales")).not.toContain("Planning Portal lookup");
    expect(first("sales")).toContain("Recent months to search by name: December 2026");
    const planningRuns = must(await w.admin.from("research_runs").select("id, kind").eq("site_id", siteId).eq("kind", "planning"), "planning") as unknown[];
    expect(planningRuns).toHaveLength(1);
  });

  it("fills empty fields unconfirmed with sources; the rule pack covers the site, so LEP values from research are dropped (5c-2.8)", async () => {
    const s = await siteRow(siteId);
    const controls = s.controls as Record<string, { value: number | null; accepted: boolean; source: string }>;
    expect(controls.maxHt).toMatchObject({ value: 8.5, source: expect.stringContaining("Height of Building") }); // the Portal's
    // The rule pack sets these in the lookup, before Claude (P2): confirmed, and Claude's equal values propose nothing.
    for (const [k, value] of [["maxFSR", 0.5], ["minLot", 600], ["minFront", 15]] as const) {
      expect(controls[k]).toMatchObject({ value, accepted: true, source: expect.stringContaining("From rule pack CB-Area2") });
    }
    expect(s).toMatchObject({ permissibility: "Permitted", frontage_m: 14.02, frontage_accepted: false, research_status: "done" });
    expect(readFieldMeta(s.field_meta as never).checks["Significant trees / tree controls"].accepted).toBe(false);

    const proposals = readProposals((await runRow(run.runId)).proposals as never);
    const by = Object.fromEntries(proposals.map((p) => [p.field, p]));
    expect(by.siteArea).toMatchObject({ outcome: "pending", value: 619 }); // the cadastre's 624 m² stays
    for (const k of ["zone", "permissibility", "maxHt", "maxFSR", "minLot", "minFront"]) expect(by[k]).toBeUndefined();
    const c = (await runRow(run.runId)).step_claude as { pack: string; issues: string[]; output: { controls: object; gaps: string[] } };
    expect(c.pack).toBe("CB-Area2");
    expect(c.output.controls).toEqual({});
    expect(c.output.gaps.join(" ")).not.toMatch(/Permissibility/); // worked out by the lookup (D3)
    expect(c.issues).toContainEqual(expect.stringMatching(/^Height: dropped, the rule pack/));
    const sent = claude.requests.find((q) => kindOf(q) === "planning")!.messages[0].content as string;
    expect(sent).toContain("Rule pack (already known");
  });

  it("adds sales unconfirmed, not used in the price, licensed, de-duplicated, with distance unknown when not located", async () => {
    const sales = await salesOf(siteId);
    // The established house is context only (5c-2.3): never added to Sales.
    expect(sales.map((s) => s.address)).toEqual(["1/12 Banks St, Earlwood", "2/12 Banks St, Earlwood"]);
    for (const s of sales) expect(s).toMatchObject({ source: "claude", accepted: false, included: false, licensed: true, run_id: run.runId, distance_m: null, distance_basis: null });
    // The register isn't in the replayed answers: the run records that none of the three finds was placed, and why.
    const r = await runRow(run.runId);
    expect(r.step_sales).toMatchObject({
      located: {
        placed: 0,
        of: 3,
        misses: [
          { address: "2/12 Banks St, Earlwood", why: "error" },
          { address: "2/12 Banks Street Earlwood NSW 2206", why: "error" },
          { address: "1/12 Banks St, Earlwood", why: "error" },
        ],
      },
    });
    expect((r.step_claude as { queries: string[] }).queries).toContain("Earlwood new duplex sold 2026");
    expect((r.step_claude as { failedFetches: unknown[] }).failedFetches).toEqual([]);
    expect(sales[0]).toMatchObject({ seen_in: "search_only", sold_date: "2026-07-01", sold_date_precision: "month", address_key: "1/12 BANKS STREET EARLWOOD" });
    expect(sales[1]).toMatchObject({ seen_in: "opened", adjustment_pct: 2, adj_reason: expect.any(String), new_build: true, gfa_m2: 230, description: expect.stringMatching(/^Duplex half, Torrens title, built 2025\. /) });
    // Nothing was used in the price, so the stored results didn't move.
    const b = await loadSiteBundle(w.users.aAnalyst1.client, siteId, { includeResearch: true });
    expect(b!.researchRun!.id).toBe(run.runId);
  });

  it("is audited, without figures", async () => {
    const events = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "research_runs").eq("entity_id", run.runId), "audit") as { action: string; detail: Record<string, unknown> }[];
    expect(events).toContainEqual(expect.objectContaining({ action: "research", detail: { step: "claude", status: "partial", model: "claude-opus-5-5", salesAdded: 2 } }));
  });

  it("a second run reuses the lookup (under 7 days) and doesn't add the same sales again", async () => {
    const again = await research(w.users.aAnalyst1, siteId);
    expect((await runRow(again.runId)).steps).toMatchObject({ planning: { status: "done", reused: true } });
    expect(again.result.salesAdded).toBe(0);
    expect(await salesOf(siteId)).toHaveLength(2);
    expect(must(await w.admin.from("research_runs").select("id").eq("site_id", siteId).eq("kind", "planning"), "p")).toHaveLength(1);
  });

  it("Viewers see neither the run nor the research sales (licensed)", async () => {
    const b = await loadSiteBundle(w.users.aViewer.client, siteId, { includeResearch: false });
    expect(b!.sales).toHaveLength(0);
    expect(must(await w.users.aViewer.client.from("research_runs").select("id").eq("site_id", siteId), "v")).toHaveLength(0);
    expect(must(await w.users.aViewer.client.from("api_usage").select("id"), "v")).toHaveLength(0);
  });
});

describe("a site no rule pack covers (townhouses)", () => {
  it("researches the LEP: empty fields filled unconfirmed, the height that differs from the Portal held", async () => {
    const siteId = await newSite(w.users.aAnalyst1, { devType: "townhouses", dwellings: 4 });
    const claude = replayClaude("earlwood");
    const run = await research(w.users.aAnalyst1, siteId, claude);
    expect(claude.requests.find((q) => kindOf(q) === "planning")!.messages[0].content).toContain("LEP clauses to find");
    const s = await siteRow(siteId);
    expect(s).toMatchObject({ permissibility: "Permitted" });
    expect(readFieldMeta(s.field_meta as never).fields.permissibility).toMatchObject({ accepted: false, runId: run.runId });
    const r = await runRow(run.runId);
    expect((r.step_claude as { pack: unknown }).pack).toBeNull();
    const by = Object.fromEntries(readProposals(r.proposals as never).map((p) => [p.field, p]));
    expect(by.maxHt).toMatchObject({ outcome: "pending", hold: true, note: expect.stringContaining(PORTAL_DIFFERS) });
  });
});

describe("confirming research sales", () => {
  it("a sale must be ticked Confirmed before it's used in the price (app and database)", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    await research(u, siteId);
    const draftsOf = async () => {
      const b = (await loadSiteBundle(u.client, siteId, { includeResearch: false }))!;
      return { b, drafts: b.sales.map((s): SaleDraft => ({ id: s.id, address: s.address, sold_date: s.sold_date, price: s.price, land_m2: s.land_m2, gfa_m2: s.gfa_m2, beds: s.beds, baths: s.baths, cars: s.cars, adjustment_pct: s.adjustment_pct, source_url: s.source_url, licensed: s.licensed, included: s.included, accepted: s.accepted })) };
    };
    let { b, drafts } = await draftsOf();
    drafts[0] = { ...drafts[0], included: true };
    const refused = await saveEdit(u.client, actor(u, "analyst"), siteId, versionToken(b), "sales", { sales: drafts });
    expect(refused).toMatchObject({ ok: false, errors: [expect.stringContaining("tick Confirmed before using it in the price")] });

    // The database refuses it too, whatever the app does.
    const direct = await u.client.from("sales_evidence").update({ included: true }).eq("id", drafts[0].id!).select("id");
    expect(direct.error?.code).toBe("23514");

    ({ b, drafts } = await draftsOf());
    drafts[0] = { ...drafts[0], accepted: true, included: true };
    expect(await saveEdit(u.client, actor(u, "analyst"), siteId, versionToken(b), "sales", { sales: drafts })).toEqual({ ok: true });
    const row = must(await w.admin.from("sales_evidence").select("accepted, included").eq("id", drafts[0].id!).single(), "row");
    expect(row).toEqual({ accepted: true, included: true });
  });

  it("a research sale that differs from one on file is a difference; accepting takes its price and date", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const manual = must(
      await u.client.from("sales_evidence").insert({ org_id: w.orgA, site_id: siteId, address: "2/12 Banks Street, Earlwood", sold_date: "2026-08-01", price: 1900000, source: "manual" }).select("id").single(),
      "manual",
    ) as { id: string };
    const { runId } = await research(u, siteId);
    const p = readProposals((await runRow(runId)).proposals as never).find((x) => x.field === `sale:${manual.id}`);
    expect(p).toMatchObject({ outcome: "pending", current: "$1,900,000, 2026-08-01", display: "$1,950,000, 2026-08-14" });
    expect((await salesOf(siteId)).filter((s) => String(s.address).includes("2/12"))).toHaveLength(1);
    const b = (await loadSiteBundle(u.client, siteId, { includeResearch: false }))!;
    expect(await decideProposal(u.client, actor(u, "analyst"), siteId, versionToken(b), runId, `sale:${manual.id}`, "accept")).toEqual({ ok: true });
    expect(must(await w.admin.from("sales_evidence").select("price, sold_date, source").eq("id", manual.id).single(), "m")).toEqual({ price: 1950000, sold_date: "2026-08-14", source: "manual" });
  });

  // De-duplication (owner decisions after the 5c-2 preview, 9 Dec 2026).
  const BANKS_URL = "https://www.domain.com.au/2-12-banks-street-earlwood-nsw-2206-2019876543";
  const seedSale = async (u: TestUser, siteId: string, over: Record<string, unknown>) =>
    must(
      await u.client
        .from("sales_evidence")
        .insert({ org_id: w.orgA, site_id: siteId, address: "2/12 Banks Street, Earlwood – new duplex, same street", sold_date: "2026-08-10", price: 1950000, gfa_m2: 225, source: "manual", ...over })
        .select("id")
        .single(),
      "seed",
    ) as { id: string };

  it("the same sale on file, used in the price, is kept unchanged but gains the research link (no new row, no difference)", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const manual = await seedSale(u, siteId, { included: true });
    const comps = async () => buildEngineRequest((await loadSiteBundle(w.admin, siteId, { includeResearch: false }))!).inputs.comps;
    const before = await comps();
    const { runId, result } = await research(u, siteId);
    expect(result.salesAdded).toBe(1); // only 1/12 Banks St
    const rows = (await salesOf(siteId)).filter((s) => String(s.address).includes("2/12"));
    expect(rows).toHaveLength(1);
    expect(must(await w.admin.from("sales_evidence").select("price, sold_date, gfa_m2, land_m2, beds, included, source_url, source_urls").eq("id", manual.id).single(), "m")).toEqual({
      price: 1950000,
      sold_date: "2026-08-10",
      gfa_m2: 225,
      land_m2: null,
      beds: null,
      included: true,
      source_url: BANKS_URL,
      source_urls: [],
    });
    expect(readProposals((await runRow(runId)).proposals as never).some((p) => p.field === `sale:${manual.id}`)).toBe(false);
    expect((await runRow(runId)).step_sales).toMatchObject({ merged: 1 });
    // The sales used in the price are exactly as before (the run's planning values may change other inputs).
    expect(await comps()).toEqual(before);
    expect(before).toEqual([{ p: 1950000, adj: 0, g: 225 }]);
  });

  it("the same sale on file, not used in the price, gets its gaps filled; existing values and links are kept", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const manual = await seedSale(u, siteId, { included: false, source_url: "https://www.allhomes.com.au/2-12-banks" });
    await research(u, siteId);
    expect(must(await w.admin.from("sales_evidence").select("gfa_m2, land_m2, beds, description, source_url, source_urls").eq("id", manual.id).single(), "m")).toEqual({
      gfa_m2: 225, // already filled: never overwritten
      land_m2: 310,
      beds: 4,
      description: expect.stringMatching(/^Duplex half, Torrens title, built 2025\. /),
      source_url: "https://www.allhomes.com.au/2-12-banks",
      source_urls: [BANKS_URL],
    });
  });

  it("different dwellings stay separate: 12A and 12B, unit 1 and unit 2", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    await seedSale(u, siteId, { address: "12A Banks Street, Earlwood", included: false });
    await seedSale(u, siteId, { address: "12B Banks Street, Earlwood", included: false });
    await research(u, siteId);
    expect((await salesOf(siteId)).map((s) => s.address).sort()).toEqual(["1/12 Banks St, Earlwood", "12A Banks Street, Earlwood", "12B Banks Street, Earlwood", "2/12 Banks St, Earlwood"]);
  });

  it("source_urls holds at most 20 links", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const res = await u.client
      .from("sales_evidence")
      .insert({ org_id: w.orgA, site_id: siteId, address: "3 X St, Earlwood", sold_date: "2026-01-01", price: 1e6, source: "manual", source_urls: Array.from({ length: 21 }, (_, i) => `https://a.com/${i}`) });
    expect(res.error?.code).toBe("23514");
  });
});

describe("who may run research, and the budget", () => {
  it("refuses Viewers and Analysts on someone else's site, with no reservation", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    for (const [u, role] of [[w.users.aViewer, "viewer"], [w.users.aAnalyst2, "analyst"]] as const) {
      expect(await startResearch(u.client, w.admin, actor(u, role), siteId)).toEqual({ ok: false, error: NOT_ALLOWED });
    }
    // A forged role still meets RLS: the run can't be recorded.
    const forged = await startResearch(w.users.aAnalyst2.client, w.admin, actor(w.users.aAnalyst2, "admin"), siteId);
    expect(forged.ok).toBe(false);
    expect(must(await w.admin.from("api_usage").select("id").eq("site_id", siteId), "u")).toHaveLength(0);
  });

  it("needs an address; one run at a time", async () => {
    const u = w.users.aAnalyst1;
    const blank = await createShared(u.client, actor(u, "analyst"), { name: "5c no address", address: "" });
    if (!blank.ok) throw new Error(blank.error);
    expect(await startResearch(u.client, w.admin, actor(u, "analyst"), blank.siteId)).toEqual({ ok: false, error: NO_ADDRESS });

    const siteId = await newSite(u);
    const first = await startResearch(u.client, w.admin, actor(u, "analyst"), siteId);
    expect(first.ok).toBe(true);
    expect(await startResearch(u.client, w.admin, actor(u, "analyst"), siteId)).toEqual({ ok: false, error: RUNNING_ALREADY });
    if (first.ok) await executeResearch(u.client, w.admin, actor(u, "analyst"), siteId, first.runId, first.usageId, { claude: replayClaude("earlwood"), fetchFn: replayFetch(["earlwood"]), now: NOW });
  });

  it("refuses when the budget is used: no figures for Analysts, figures for Admins; the run is marked failed", async () => {
    await setCap(5);
    try {
      const siteId = await newSite(w.users.aAnalyst1);
      const r = await startResearch(w.users.aAnalyst1.client, w.admin, actor(w.users.aAnalyst1, "analyst"), siteId);
      expect(r).toEqual({ ok: false, error: "Not enough research budget left this month. Ask an Admin." });
      const a = await startResearch(w.users.aAdmin.client, w.admin, actor(w.users.aAdmin, "admin"), siteId);
      expect(a.ok).toBe(false);
      expect((a as { error: string }).error).toMatch(/A\$\d+\.\d\d of A\$5 left, and this needs up to A\$12\.00/);
      const runs = must(await w.admin.from("research_runs").select("status, error").eq("site_id", siteId).eq("kind", "research"), "runs") as { status: string; error: string }[];
      expect(runs).toEqual([
        { status: "failed", error: "Research budget used." },
        { status: "failed", error: "Research budget used." },
      ]);
      expect(must(await w.admin.from("api_usage").select("id").eq("site_id", siteId), "u")).toHaveLength(0);
    } finally {
      await setCap(100);
    }
  });
});

describe("a re-run that fails keeps the last good research", () => {
  it("failed, stopped or refused: the good run is still loaded, the site is still researched, and the Sites list agrees", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const good = await research(u, siteId);
    expect((await runRow(good.runId)).inputs).toHaveProperty("product");
    const load = async () => (await loadSiteBundle(u.client, siteId, { includeResearch: true }))!;
    const listed = async () => (await currencyOf(w.admin, [siteId])).get(siteId)!.list;
    expect((await load()).researchTry).toBeNull();

    const failing: ClaudeFn = async () => {
      throw new Error("overloaded");
    };
    // A minute later: the latest run is the one that started last, and two at the same moment would be down to chance.
    const bad = await research(u, siteId, failing, "analyst", new Date(NOW.getTime() + 60_000));
    expect(bad.result.status).toBe("failed");
    let b = await load();
    expect([b.researchRun!.id, b.researchTry!.id, b.researchTry!.status]).toEqual([good.runId, bad.runId, "failed"]);
    expect((await siteRow(siteId)).research_status).toBe("done");
    expect(await listed()).toBe(true);

    // Its server stopped: found out by polling.
    const s = await startResearch(u.client, w.admin, actor(u, "analyst"), siteId);
    if (!s.ok) throw new Error(s.error);
    expect((await load()).researchRun!.id).toBe(good.runId);
    await researchStatus(u.client, w.admin, siteId, s.runId, new Date(Date.now() + 7 * 60_000));
    expect((await siteRow(siteId)).research_status).toBe("done");

    await setCap(0);
    try {
      expect((await startResearch(u.client, w.admin, actor(u, "analyst"), siteId)).ok).toBe(false);
    } finally {
      await setCap(100);
    }
    b = await load();
    expect(b.researchRun!.id).toBe(good.runId);
    expect(b.researchTry!.status).toBe("failed");
  });
});

describe("when the call goes wrong", () => {
  it("a call that fails before any usage releases the reservation", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const failing: ClaudeFn = async () => {
      throw new Error("overloaded");
    };
    const r = await research(w.users.aAnalyst1, siteId, failing);
    expect(r.result).toMatchObject({ status: "failed", costUsd: 0 });
    expect(r.result.error).toMatch(/The planning research didn't finish: overloaded.*The sales research didn't finish: overloaded/);
    expect(await usageRow(r.usageId)).toMatchObject({ status: "released" });
    expect(await runRow(r.runId)).toMatchObject({ status: "failed", steps: { planning: { status: "done" }, claude: { status: "failed" }, sales_research: { status: "failed" }, sales: { status: "skipped" } } });
    expect((await siteRow(siteId)).research_status).toBe("failed");
  });

  it("a refusal is settled at what it used, and nothing reaches the site", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const r = await research(w.users.aAnalyst1, siteId, replayClaude([answerMessage("", { stop_reason: "refusal" })]));
    expect(r.result).toMatchObject({ status: "failed", salesAdded: 0 });
    expect(r.result.error).toMatch(/Claude declined the request/);
    const u = await usageRow(r.usageId);
    expect(u).toMatchObject({ status: "settled" });
    // Both calls were refused: each used a little.
    expect(Number(u.cost_usd)).toBeCloseTo(0.016, 6);
    expect(await salesOf(siteId)).toHaveLength(0);
  });

  it("a run left running for over 6 minutes is marked failed when polled, and its reservation released", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const s = await startResearch(u.client, w.admin, actor(u, "analyst"), siteId);
    if (!s.ok) throw new Error(s.error);
    const later = new Date(Date.now() + 7 * 60_000);
    const st = await researchStatus(u.client, w.admin, siteId, s.runId, later);
    expect(st).toMatchObject({ status: "failed", error: STALE_ERROR, finished: true });
    expect(await usageRow(s.usageId)).toMatchObject({ status: "released" });
    // Analysts can poll a shared site's run (read only); Viewers can't see it.
    expect(await researchStatus(w.users.aViewer.client, w.admin, siteId, s.runId)).toBeNull();
  });
});

describe("M5c-2 constraints", () => {
  const sale = (siteId: string, over: Record<string, unknown> = {}) => ({ org_id: w.orgA, site_id: siteId, address: "3 Test St, Earlwood", sold_date: "2026-05-02", price: 1500000, source: "claude", licensed: true, accepted: false, included: false, address_key: "3 TEST STREET EARLWOOD", ...over });
  let siteId: string;
  let db: SupabaseClient;
  beforeAll(async () => {
    siteId = await newSite(w.users.aAnalyst1);
    db = w.users.aAnalyst1.client;
  });

  it("Claude sales must be licensed; unconfirmed research sales can't be used in the price", async () => {
    expect((await db.from("sales_evidence").insert(sale(siteId, { licensed: false }))).error?.code).toBe("23514");
    expect((await db.from("sales_evidence").insert(sale(siteId, { included: true }))).error?.code).toBe("23514");
    expect((await db.from("sales_evidence").insert(sale(siteId, { source: "paste", licensed: false, included: true }))).error?.code).toBe("23514");
  });

  it("one sale per address and month on a site", async () => {
    ok(await db.from("sales_evidence").insert(sale(siteId)), "first");
    expect((await db.from("sales_evidence").insert(sale(siteId, { sold_date: "2026-05-28" }))).error?.code).toBe("23505");
    ok(await db.from("sales_evidence").insert(sale(siteId, { sold_date: "2026-06-01" })), "next month");
  });

  it("a sale's run must belong to the same site", async () => {
    const other = await newSite(w.users.aAnalyst1);
    const otherRun = must(await db.from("research_runs").insert({ org_id: w.orgA, site_id: other, kind: "research", status: "failed" }).select("id").single(), "run") as { id: string };
    expect((await db.from("sales_evidence").insert(sale(siteId, { address: "4 Other St, Earlwood", address_key: "4 OTHER STREET EARLWOOD", run_id: otherRun.id }))).error?.code).toBe("23503");
  });
});

describe("distance backfill (research improvements)", () => {
  it("places research sales with no distance and writes only distance, basis and key; guarded; manual sales untouched", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    ok(await w.admin.from("sites").update({ lat: -33.92, lng: 151.13 }).eq("id", siteId), "place the site");
    const base = { org_id: w.orgA, site_id: siteId, sold_date: "2026-09-25", price: 2582500, licensed: true, accepted: false, included: false };
    const rows = must(
      await w.admin
        .from("sales_evidence")
        .insert([
          { ...base, address: "37B Backfill Ave, Earlwood", address_key: "37B BACKFILL AVE EARLWOOD", source: "claude", description: "Keep me" },
          { ...base, address: "9 Nowhere Rd, Earlwood", address_key: "9 NOWHERE ROAD EARLWOOD", source: "claude" },
          { ...base, address: "1 Manual St, Earlwood", source: "manual", accepted: true },
          { ...base, address: "3 Changed St, Earlwood", address_key: "3 CHANGED STREET EARLWOOD", source: "claude" },
        ])
        .select("id, address"),
      "sales",
    ) as { id: string; address: string }[];
    const id = (a: string) => rows.find((r) => r.address.startsWith(a))!.id;
    const point = { lng: 151.1305, lat: -33.9205 };
    const locate = async (_f: unknown, address: string) =>
      address.startsWith("37B")
        ? { placed: { point, official: "37B BACKFILL AVENUE EARLWOOD" }, why: "exact" as const, basis: "address" as const }
        : address.startsWith("3 Changed")
          ? { placed: { point, official: null }, why: "parent lot" as const, basis: "parent_lot" as const }
          : { placed: null, why: "no match" as const, basis: null };
    const plan = await planDistanceBackfill(w.admin, w.orgA, (async () => ({ ok: false, status: 500, text: async () => "" })) as FetchFn, { locate: locate as never });
    const mine = plan.rows.filter((r) => rows.some((x) => x.address === r.address));
    expect(mine.map((r) => [r.address, r.outcome])).toEqual([
      ["3 Changed St, Earlwood", "write"],
      ["37B Backfill Ave, Earlwood", "write"],
      ["9 Nowhere Rd, Earlwood", "not placed"],
    ]);
    // Someone edits one row after the plan was made: it's left alone.
    ok(await w.admin.from("sales_evidence").update({ beds: 4 }).eq("id", id("3 Changed")), "edit meanwhile");
    const ours = { ...plan, writes: plan.writes.filter((x) => rows.some((r) => r.id === x.id)) };
    expect(await applyDistanceBackfill(w.admin, ours)).toEqual({ written: 1, changedMeanwhile: [id("3 Changed")] });
    const after = (await salesOf(siteId)) as Record<string, unknown>[];
    const row = (a: string) => after.find((r) => String(r.address).startsWith(a))!;
    expect(row("37B")).toMatchObject({ distance_basis: "address", address_key: "37B BACKFILL AVENUE EARLWOOD", description: "Keep me", accepted: false, included: false });
    expect(Number(row("37B").distance_m)).toBeGreaterThan(60);
    expect(row("9 Nowhere")).toMatchObject({ distance_m: null, distance_basis: null });
    expect(row("3 Changed")).toMatchObject({ distance_m: null, beds: 4 });
    expect(row("1 Manual")).toMatchObject({ distance_m: null });
    const audit = must(await w.admin.from("audit_log").select("action, detail").eq("entity", "sales_evidence").eq("entity_id", id("37B")).eq("action", "update"), "audit") as { detail: { changed?: string[] } }[];
    expect(audit.at(-1)!.detail.changed?.sort()).toEqual(["address_key", "distance_basis", "distance_m"]);
  });
});
