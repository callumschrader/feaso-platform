/**
 * When an application is lodged, variation certificates and flood
 * certification (state rules recheck) against STAGING, run as each role's RLS
 * client with the NSW services replayed (no network): what's saved and taken
 * off, who may save, stale pages, adopting complying development that needs a
 * certificate, and the database's own checks.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replayFetch } from "@/lib/planning/test-fetch";
import { adoptedOf } from "@/lib/sites/adopted";
import { previewApproval, saveApproval } from "@/lib/sites/approvals-run";
import { versionToken } from "@/lib/sites/edit";
import { LOT_EVIDENCE_ITEM } from "@/lib/sites/lot-evidence";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { adoptPathway, CONFLICT, MAY_REFUSE, undoPathway, type Actor } from "@/lib/sites/save";
import { createWorld, destroyWorld, must, ok, type TestUser, type World } from "./fixtures";
import { seedFeasoSites } from "./feaso-fixtures";
import { createShared } from "./share-fixtures";

const CDC = "dual_occ_torrens:CDC";
const NOW = new Date("2027-02-20T02:00:00Z");
const BOTH = ["cl 3B.8(2)", "cl 3B.18(5)"];
const APPROVED = { outcome: "approved", date: "2027-02-18", standards: BOTH, conditions: "" };

let w: World;
let u: TestUser;
let db: SupabaseClient;
let id: string;
const actor = (x: TestUser, role: Actor["role"]): Actor => ({ userId: x.id, orgId: w.orgA, role });
const me = () => actor(u, "analyst");
const bundle = async () => (await loadSiteBundle(w.admin, id, { includeResearch: true }))!;
const token = async () => versionToken(await bundle());
const facts = async () => (await bundle()).site.facts as Record<string, { value: unknown }>;

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
  u = w.users.aAnalyst1;
  db = u.client;
  // 624 m², 14.02 m wide: attached, one car space each.
  const r = await createShared(db, me(), { name: `SR ${Math.random().toString(36).slice(2, 7)}`, address: "43 Prince Edward Ave, Earlwood", purchase: 2_000_000 });
  if (!r.ok) throw new Error(`create: ${r.error}`);
  id = r.siteId;
  expect(await runPlanningLookup(db, me(), id, replayFetch(["earlwood"]), { backoffMs: 0, attempts: 1 })).toMatchObject({ ok: true });
  const s = (await bundle()).scenario!;
  ok(await w.admin.from("scenarios").update({ mode: "full", product: { ...(s.product as object), type: "Attached side-by-side", cars: "1" }, inputs: { ...(s.inputs as object), priceOverride: 2_000_000 }, sale_price: { choice: "typed", price: 2_000_000, gfa: 154, reason: "Agent's advice", by: null, at: null } }).eq("id", s.id), "scenario");
  ok(await w.admin.from("sites").update({ status: "full" }).eq("id", id), "stage");
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("recording the answers", () => {
  it("previews without writing, saves, refuses a stale page, and takes it off", async () => {
    const t = await token();
    const planned = { application: "CDC", date: "2027-03-01", planned: true };
    expect(await previewApproval(db, me(), id, t, "lodgement", planned, NOW)).toMatchObject({ ok: true });
    expect(await facts()).not.toHaveProperty("lodgement");
    expect(await saveApproval(db, me(), id, t, "lodgement", planned, NOW)).toEqual({ ok: true });
    expect((await facts()).lodgement.value).toEqual(planned);
    expect(await saveApproval(db, me(), id, t, "lodgement", planned, NOW)).toEqual({ ok: false, error: CONFLICT });
    const answers = { storage: "clear", floodway: "clear", flowPath: "clear", highHazard: "clear", highRisk: "clear" };
    expect(await saveApproval(db, me(), id, await token(), "floodCertification", { by: "council", date: "2027-02-01", answers }, NOW)).toEqual({ ok: true });
    for (const k of ["lodgement", "floodCertification"]) expect(await saveApproval(db, me(), id, await token(), k, null, NOW)).toEqual({ ok: true });
    expect(Object.keys(await facts())).not.toEqual(expect.arrayContaining(["lodgement"]));
  });

  it("evidence for the new lots is kept beside the checks' sources, and comes off without touching them", async () => {
    const meta = async () => ((await bundle()).site.field_meta as { checks?: Record<string, { evidence?: { note: string; by: string } }> }).checks ?? {};
    const before = await meta();
    const value = { kind: "planner", date: "2027-02-10", note: "Two lots this size suit the street" };
    expect(await previewApproval(db, me(), id, await token(), "lotEvidence", value, NOW)).toMatchObject({ ok: true });
    expect(await meta()).toEqual(before);
    expect(await saveApproval(w.users.aViewer.client, actor(w.users.aViewer, "analyst"), id, await token(), "lotEvidence", value, NOW)).toMatchObject({ ok: false });
    expect(await saveApproval(db, me(), id, await token(), "lotEvidence", value, NOW)).toEqual({ ok: true });
    expect((await meta())[LOT_EVIDENCE_ITEM].evidence).toMatchObject({ note: value.note, by: u.id });
    expect(await saveApproval(db, me(), id, await token(), "lotEvidence", null, NOW)).toEqual({ ok: true });
    expect(await meta()).toEqual(before);
  });

  it("only for people who can change the site, and only these answers", async () => {
    const other = w.users.aViewer;
    for (const role of ["viewer", "analyst"] as const) expect(await saveApproval(other.client, actor(other, role), id, await token(), "lodgement", { application: "DA", date: "2027-02-01" }, NOW)).toMatchObject({ ok: false });
    expect(await facts()).not.toHaveProperty("lodgement");
    expect(await saveApproval(db, me(), id, await token(), "siteArea", { value: 900 }, NOW)).toMatchObject({ ok: false });
  });
});

describe("adopting an option that needs a variation certificate", () => {
  it("is refused without the tick; with it, records that the council may refuse; a grant clears it", async () => {
    expect(await adoptPathway(db, me(), id, await token(), CDC, "Faster if granted", NOW)).toEqual({ ok: false, error: MAY_REFUSE });
    expect(adoptedOf(await bundle())).toBeNull();
    expect(await adoptPathway(db, me(), id, await token(), CDC, "Faster if granted", NOW, false, true)).toEqual({ ok: true });
    expect(adoptedOf(await bundle())).toMatchObject({ key: CDC, decision: { mayRefuse: true } });
    expect(await saveApproval(db, me(), id, await token(), "variationCertificate", APPROVED, NOW)).toEqual({ ok: true });
    expect(await adoptPathway(db, me(), id, await token(), CDC, "Certificate granted", NOW)).toEqual({ ok: true });
    const b = await bundle();
    expect(adoptedOf(b)!.decision.mayRefuse).toBeUndefined();
    expect((b.site.controls as Record<string, { value: number }>).minFront.value).toBe(12);
    expect(await undoPathway(db, me(), id, await token())).toEqual({ ok: true });
    expect(adoptedOf(await bundle())).toBeNull();
  });
});

describe("the database's own checks", () => {
  it("refuses an unknown fact, and mayRefuse as anything but true", async () => {
    const site = must(await w.admin.from("sites").select("facts").eq("id", id).single(), "site") as { facts: object };
    expect((await w.admin.from("sites").update({ facts: { ...site.facts, lodged: {} } }).eq("id", id)).error?.code).toBe("23514");
    const decision = { pathway: "dual_occ_torrens", route: "CDC", by: u.id, at: NOW.toISOString(), mayRefuse: false };
    expect((await w.admin.from("sites").update({ pathway_decision: decision }).eq("id", id)).error?.code).toBe("23514");
  });
});
