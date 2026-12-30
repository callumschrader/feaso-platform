/**
 * Planning lookup (Phase 5a) against STAGING, run as each role's RLS client
 * with the NSW services replayed from recorded fixtures (no network):
 * empty fields filled unconfirmed with sources, nothing already there
 * overwritten, differences accepted or rejected, who may run it (RLS as the
 * final gate, even with a forged role), the run record and audit, and the
 * Confirmed ticks on researched fields.
 */
import { pathwayEvaluation } from "@/lib/sites/pathways";
import { sydneyDay } from "@/lib/rules/label";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replayFetch } from "@/lib/planning/test-fetch";
import { BY_HAND, versionToken } from "@/lib/sites/edit";
import { readFacts } from "@/lib/sites/facts";
import { readFieldMeta } from "@/lib/sites/field-meta";
import { loadSiteBundle } from "@/lib/sites/load";
import { decideProposal, NO_ADDRESS, runPlanningLookup } from "@/lib/sites/planning-run";
import { readProposals } from "@/lib/sites/proposals";
import { CONFLICT, NOT_ALLOWED, NOT_FOUND, saveEdit, type Actor } from "@/lib/sites/save";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { MARRICKVILLE, seedFeasoSites } from "./feaso-fixtures";
import { createShared } from "./share-fixtures";

let w: World;
const EARLWOOD = "43 Prince Edward Ave, Earlwood";
const fast = { backoffMs: 0, attempts: 1 };
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const token = async (db: SupabaseClient, siteId: string) => versionToken((await loadSiteBundle(db, siteId, { includeResearch: false }))!);
const siteRow = async (id: string) => must(await w.admin.from("sites").select("*").eq("id", id).single(), "site") as Record<string, unknown>;
const runRow = async (id: string) => must(await w.admin.from("research_runs").select("*").eq("id", id).single(), "run") as Record<string, unknown>;
const runsFor = async (siteId: string) => must(await w.admin.from("research_runs").select("id").eq("site_id", siteId).not("step_planning", "is", null), "runs") as { id: string }[];

/** A New site with only a name and the Earlwood address, owned by `u`. */
async function newSite(u: TestUser, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await createShared(u.client, actor(u, "analyst"), { name: `5a ${Math.random().toString(36).slice(2, 7)}`, address: EARLWOOD, ...extra });
  if (!r.ok) throw new Error(`create: ${r.error}`);
  return r.siteId;
}

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("running the lookup", () => {
  it("fills an empty site with sources, the Portal's and cadastre's own values confirmed (D1); stores the run; audits it", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, replayFetch(["earlwood"]), fast);
    expect(r).toMatchObject({ ok: true, status: "ok", pending: 0 });
    const runId = (r as { runId: string }).runId;

    const s = await siteRow(siteId);
    expect(s).toMatchObject({ zone: "R2 Low Density Residential", council: "Canterbury-Bankstown LEP 2023", lot_dp: "Lot 15 DP 13843", site_area_accepted: false });
    expect(s.site_area_m2 as number).toBeGreaterThan(600);
    expect(s.lat as number).toBeCloseTo(-33.9178, 3);
    expect((s.controls as Record<string, unknown>).maxHt).toMatchObject({ value: 8.5, accepted: true, source: expect.stringContaining("Height of Building") });
    // Not mapped: set by clause, from the rule pack, so it arrives confirmed (P2). The same for the subdivision minimum, despite the Lot Size Map's 460.
    expect((s.controls as Record<string, unknown>).maxFSR).toEqual({ value: 0.5, source: "From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.4(2B)(c), checked 12 Dec 2026", accepted: true });
    expect((s.controls as Record<string, unknown>).minSub).toMatchObject({ value: 300, accepted: true });
    expect((s.controls as Record<string, unknown>).minLot).toMatchObject({ value: 600, accepted: true });
    expect(s.permissibility).toBe("Permitted"); // worked out from the pack's Land Use Table (D3)
    const meta = readFieldMeta(s.field_meta as never);
    expect(meta.fields.zone).toMatchObject({ accepted: true, runId, sourceUrl: expect.stringMatching(/^https:\/\/mapprod3\./) });
    expect(meta.checks["Acid sulfate soils"].accepted).toBe(false);
    expect(s.research_status).toBe("none"); // Claude research (5c) hasn't run

    const run = await runRow(runId);
    expect(run).toMatchObject({ status: "ok", run_by: u.id, error: null, inputs: { kind: "planning", address: EARLWOOD, devType: "duplex" } });
    expect((run.steps as { planning: { status: string } }).planning.status).toBe("ok");
    expect(readProposals(run.proposals as never).every((p) => p.outcome === "filled")).toBe(true);
    expect(run.finished_at).not.toBeNull();

    const events = must(await w.admin.from("audit_log").select("action, user_id, detail").eq("entity", "research_runs").eq("entity_id", runId), "audit") as { action: string; user_id: string; detail: Record<string, unknown> }[];
    expect(events).toContainEqual(expect.objectContaining({ action: "research", user_id: u.id, detail: { step: "planning", status: "ok" } }));
    // The bundle carries the latest run for Analysts and Admins.
    const b = await loadSiteBundle(u.client, siteId, { includeResearch: true });
    expect(b!.planning!.id).toBe(runId);
  });

  it("never overwrites a value already there, even an unconfirmed one: it waits as a difference", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u, { siteArea: 619, frontage: 14.02 }); // typed on New site: unconfirmed
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, replayFetch(["earlwood"]), fast);
    expect(r.ok && r.pending).toBe(1);
    const s = await siteRow(siteId);
    expect(s).toMatchObject({ site_area_m2: 619, site_area_source: "Entered on New site", frontage_m: 14.02 });
    const run = await runRow((r as { runId: string }).runId);
    expect(readProposals(run.proposals as never).find((p) => p.field === "siteArea")).toMatchObject({ outcome: "pending", current: "619 m² (Entered by hand)" });
  });

  it("records a partial run when a layer can't be read, and keeps the rest", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const fetchFn = replayFetch(["earlwood"], { "EPI_Primary_Planning_Layers/MapServer/5/": () => ({ status: 502, body: "<html>" }) });
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, fetchFn, fast);
    expect(r).toMatchObject({ ok: true, status: "partial" });
    const s = await siteRow(siteId);
    expect(s.zone).toBe("R2 Low Density Residential");
    expect((s.controls as Record<string, { value: unknown }>).maxHt.value).toBeNull();
  });

  it("records a failed run when the address isn't found, and changes nothing", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u, { address: "1 Nowhere Street, Nowhere" });
    const fetchFn = replayFetch([], { Geocoded_Addressing: () => ({ status: 200, body: JSON.stringify({ features: [] }) }) });
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, fetchFn, fast);
    expect(r).toMatchObject({ ok: true, status: "failed", filled: 0, message: "No NSW address point matches this address." });
    expect((await siteRow(siteId)).zone).toBeNull();
    expect(await runRow((r as { runId: string }).runId)).toMatchObject({ status: "failed", error: "No NSW address point matches this address." });
  });

  it("needs an address", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u, { address: null });
    expect(await runPlanningLookup(u.client, actor(u, "analyst"), siteId, replayFetch(["earlwood"]), fast)).toEqual({ ok: false, error: NO_ADDRESS });
  });
});

describe("who may run it", () => {
  it("Admins may on any site; another Analyst, a Viewer and the other org may not, and no run is recorded", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const f = replayFetch(["earlwood"]);
    expect(await runPlanningLookup(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), siteId, f, fast)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await runPlanningLookup(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), siteId, f, fast)).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await runPlanningLookup(w.users.bAnalyst.client, actor(w.users.bAnalyst, "analyst", w.orgB), siteId, f, fast)).toEqual({ ok: false, error: NOT_FOUND });
    expect(await runsFor(siteId)).toEqual([]);
    expect(f.calls).toEqual([]); // refused before any request
    const admin = await runPlanningLookup(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), siteId, f, fast);
    expect(admin).toMatchObject({ ok: true, status: "ok" });
  });

  it("RLS refuses a Viewer with a forged Admin role: no run, no change", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const r = await runPlanningLookup(w.users.aViewer.client, actor(w.users.aViewer, "admin"), siteId, replayFetch(["earlwood"]), fast);
    expect(r.ok).toBe(false);
    expect(await runsFor(siteId)).toEqual([]);
    expect((await siteRow(siteId)).zone).toBeNull();
  });

  it("Viewers can't read planning runs", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    await runPlanningLookup(w.users.aAnalyst1.client, actor(w.users.aAnalyst1, "analyst"), siteId, replayFetch(["earlwood"]), fast);
    const seen = await w.users.aViewer.client.from("research_runs").select("id").eq("site_id", siteId);
    expect(seen.data ?? []).toEqual([]);
  });
});

describe("deciding differences", () => {
  async function siteWithDifferences(u: TestUser) {
    const siteId = await newSite(u, { siteArea: 619 });
    must(await w.admin.from("sites").update({ zone: "R3 Medium Density Residential" }).eq("id", siteId).select("id"), "zone typed by hand");
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, replayFetch(["earlwood"]), fast);
    return { siteId, runId: (r as { runId: string }).runId };
  }

  it("Accept writes the Portal's value, confirmed; Reject leaves the site alone; neither twice", async () => {
    const u = w.users.aAnalyst1;
    const a = actor(u, "analyst");
    const { siteId, runId } = await siteWithDifferences(u);

    expect(await decideProposal(u.client, a, siteId, await token(u.client, siteId), runId, "zone", "accept")).toEqual({ ok: true });
    const s = await siteRow(siteId);
    expect(s.zone).toBe("R2 Low Density Residential");
    expect(readFieldMeta(s.field_meta as never).fields.zone).toMatchObject({ accepted: true, runId });

    expect(await decideProposal(u.client, a, siteId, await token(u.client, siteId), runId, "siteArea", "reject")).toEqual({ ok: true });
    expect((await siteRow(siteId)).site_area_m2).toBe(619);

    const ps = readProposals((await runRow(runId)).proposals as never);
    expect(ps.find((p) => p.field === "zone")).toMatchObject({ outcome: "accepted", decidedBy: u.id });
    expect(ps.find((p) => p.field === "siteArea")).toMatchObject({ outcome: "rejected", decidedBy: u.id });

    expect(await decideProposal(u.client, a, siteId, await token(u.client, siteId), runId, "zone", "reject")).toEqual({ ok: false, error: "This difference has already been decided." });
  });

  it("a rule-pack difference waits; Accept writes it confirmed with its clause, and it can be unticked (P2)", async () => {
    const u = w.users.aAnalyst1;
    const a = actor(u, "analyst");
    const siteId = await newSite(u);
    must(await w.admin.from("sites").update({ controls: { minSub: { value: 460, source: "imported", accepted: true } } }).eq("id", siteId).select("id"), "old minimum");
    const r = await runPlanningLookup(u.client, a, siteId, replayFetch(["earlwood"]), fast);
    const runId = (r as { runId: string }).runId;
    const minSub = async () => ((await siteRow(siteId)).controls as Record<string, { value: number; source: string; accepted: boolean }>).minSub;
    expect(await minSub()).toEqual({ value: 460, source: "imported", accepted: true });
    expect(await decideProposal(u.client, a, siteId, await token(u.client, siteId), runId, "minSub", "accept")).toEqual({ ok: true });
    const now = await minSub();
    expect(now).toEqual({ value: 300, source: "From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.1A(5), checked 12 Dec 2026", accepted: true });
    expect(await saveEdit(u.client, a, siteId, await token(u.client, siteId), "site", { controls: { minSub: { ...now, accepted: false } } })).toEqual({ ok: true });
    expect(await minSub()).toEqual({ ...now, accepted: false });
  });

  it("refuses from an out-of-date page, and for someone who can't edit", async () => {
    const u = w.users.aAnalyst1;
    const { siteId, runId } = await siteWithDifferences(u);
    const stale = await token(u.client, siteId);
    must(await w.admin.from("sites").update({ pathway: "DA" }).eq("id", siteId).select("id"), "someone else edits");
    expect(await decideProposal(u.client, actor(u, "analyst"), siteId, stale, runId, "zone", "accept")).toEqual({ ok: false, error: CONFLICT });
    const fresh = await token(w.users.aAnalyst2.client, siteId);
    expect(await decideProposal(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "analyst"), siteId, fresh, runId, "zone", "accept")).toEqual({ ok: false, error: NOT_ALLOWED });
    expect((await siteRow(siteId)).zone).toBe("R3 Medium Density Residential");
  });
});

describe("Confirmed ticks on researched fields", () => {
  it("ticking confirms; changing a researched value by hand records that and unticks it", async () => {
    const u = w.users.aAnalyst1;
    const a = actor(u, "analyst");
    const siteId = await newSite(u);
    await runPlanningLookup(u.client, a, siteId, replayFetch(["earlwood"]), fast);

    let r = await saveEdit(u.client, a, siteId, await token(u.client, siteId), "site", { fieldMeta: { fields: { zone: true }, checks: { "Acid sulfate soils": true } } });
    expect(r).toEqual({ ok: true });
    let meta = readFieldMeta((await siteRow(siteId)).field_meta as never);
    expect(meta.fields.zone!.accepted).toBe(true);
    expect(meta.checks["Acid sulfate soils"].accepted).toBe(true);

    r = await saveEdit(u.client, a, siteId, await token(u.client, siteId), "site", { site: { zone: "R2 Low Density" } });
    expect(r).toEqual({ ok: true });
    meta = readFieldMeta((await siteRow(siteId)).field_meta as never);
    expect(meta.fields.zone).toMatchObject({ source: BY_HAND, accepted: false });
  });

  it("the database refuses unknown field_meta keys", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const res = await w.admin.from("sites").update({ field_meta: { frontage: { accepted: false } } }).eq("id", siteId).select("id");
    expect(res.error?.code).toBe("23514");
    const res2 = await w.admin.from("sites").update({ field_meta: { checks: [] } }).eq("id", siteId).select("id");
    expect(res2.error?.code).toBe("23514");
  });
});

describe("site facts (pathway engine P1)", () => {
  it("the lookup fills the facts, unconfirmed except the Lot Size Map and an LMR 'Outside'", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const r = await runPlanningLookup(u.client, actor(u, "analyst"), siteId, replayFetch(["earlwood"]), fast);
    const facts = readFacts((await siteRow(siteId)).facts as never);
    const runId = (r as { runId: string }).runId;
    expect(facts.localProvisions).toMatchObject({ value: "Area 2", authority: "map", accepted: false, runId });
    expect(facts.lotSizeMap).toMatchObject({ value: 460, authority: "map", accepted: true });
    expect(facts.siteType).toMatchObject({ value: "mid_block", authority: "cadastre", accepted: false });
    expect(facts.siteArea).toMatchObject({ value: 624, authority: "cadastre" });
    expect(facts.frontage).toMatchObject({ value: 14.02, authority: "cadastre" });
    expect(facts.lmr).toMatchObject({ value: "outside", accepted: true });
    expect(await siteRow(siteId)).toMatchObject({ frontage_m: 14.02, frontage_accepted: false });
  });

  it("confirming facts, the LMR viewer's answer and a deposited plan area save; the plan then outranks the cadastre", async () => {
    const u = w.users.aAnalyst1;
    const a = actor(u, "analyst");
    const siteId = await newSite(u);
    await runPlanningLookup(u.client, a, siteId, replayFetch(["earlwood"]), fast);
    const r = await saveEdit(u.client, a, siteId, await token(u.client, siteId), "site", {
      site: { site_area_m2: 619, site_area_source: "DP 13843" },
      facts: { confirm: { siteType: true, localProvisions: true }, lmr: { value: "outside", checkedOn: "2026-12-12" }, authority: { siteArea: "plan" } },
    });
    expect(r).toEqual({ ok: true });
    const facts = readFacts((await siteRow(siteId)).facts as never);
    expect([facts.siteType!.accepted, facts.frontages!.accepted, facts.widthAtBuildingLine!.accepted, facts.localProvisions!.accepted]).toEqual([true, true, true, true]);
    expect(facts.lmr).toMatchObject({ value: "outside", authority: "user", accepted: true, by: u.id, at: "2026-12-12" });
    expect(facts.siteArea).toMatchObject({ value: 619, authority: "plan", by: u.id });

    const again = await runPlanningLookup(u.client, a, siteId, replayFetch(["earlwood"]), fast);
    const run = await runRow((again as { runId: string }).runId);
    const by = Object.fromEntries(readProposals(run.proposals as never).map((p) => [p.field, p]));
    expect(by.siteArea.outcome).toBe("outranked");
    expect(by["fact:lmr"].outcome).not.toBe("filled");
    expect((await siteRow(siteId)).site_area_m2).toBe(619);
  });

  it("the LMR answer saves with today's Sydney date (any time of day) and changes the pathway ranking", async () => {
    const u = w.users.aAnalyst1;
    const a = actor(u, "analyst");
    const siteId = await newSite(u);
    await runPlanningLookup(u.client, a, siteId, replayFetch(["earlwood"]), fast);
    // Complete costs and a sale price, so the options can be ranked.
    must(await w.admin.from("scenarios").update({ inputs: MARRICKVILLE, sale_price: { choice: "typed", price: MARRICKVILLE.priceOverride, gfa: MARRICKVILLE.gfaEach, reason: "Agent's advice", by: null, at: null } }).eq("site_id", siteId).select("id"), "inputs");
    const ranking = async () => {
      const ev = pathwayEvaluation((await loadSiteBundle(u.client, siteId, { includeResearch: true }))!);
      return ev?.state === "evaluated" ? ev.ranking : ev?.state;
    };
    const before = await ranking();
    expect(before).not.toContain("dual_occ_torrens:LMR");
    const today = sydneyDay(new Date());
    // At 07:30 in Sydney, UTC is still on yesterday: the answer must still save.
    const morning = new Date(`${today}T07:30:00+11:00`);
    const r = await saveEdit(u.client, a, siteId, await token(u.client, siteId), "site", { facts: { lmr: { value: "inside", checkedOn: today } } }, morning);
    expect(r).toEqual({ ok: true });
    expect(readFacts((await siteRow(siteId)).facts as never).lmr).toMatchObject({ value: "inside", authority: "user", accepted: true, at: today, by: u.id });
    const after = await ranking();
    expect(after).toContain("dual_occ_torrens:LMR");
    expect(after).not.toEqual(before);
  });

  it("only Site & planning may change facts, and a Viewer can't", async () => {
    const u = w.users.aAnalyst1;
    const siteId = await newSite(u);
    const bad = await saveEdit(u.client, actor(u, "analyst"), siteId, await token(u.client, siteId), "costs", { facts: { confirm: { siteType: true } } });
    expect(bad.ok).toBe(false);
    const v = w.users.aViewer;
    const viewer = await saveEdit(v.client, actor(v, "viewer"), siteId, await token(v.client, siteId), "site", { facts: { lmr: { value: "inside", checkedOn: "2026-12-12" } } });
    expect(viewer.ok).toBe(false);
    expect(readFacts((await siteRow(siteId)).facts as never).lmr).toBeUndefined();
  });

  it("the database refuses unknown facts keys and non-objects", async () => {
    const siteId = await newSite(w.users.aAnalyst1);
    const res = await w.admin.from("sites").update({ facts: { zone: { value: "R2" } } }).eq("id", siteId).select("id");
    expect(res.error?.code).toBe("23514");
    const res2 = await w.admin.from("sites").update({ facts: [] }).eq("id", siteId).select("id");
    expect(res2.error?.code).toBe("23514");
  });
});
