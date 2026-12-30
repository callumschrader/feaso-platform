/**
 * Site evidence (Package C2b), against STAGING with recorded NSW answers:
 * precedents (who may read, add, change and delete; audit), the street lot
 * survey and proposed lots (before and after, conflicts, who may save) and a
 * record of the council's flood map. Never calls a live service.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, replayFetch } from "@/lib/planning/test-fetch";
import { deletePrecedent, listPrecedents, precedentsInStreet, savePrecedent } from "@/lib/precedents/store";
import { versionToken } from "@/lib/sites/edit";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { previewFloodMap, previewStreetLots, removeEvidence, saveFloodMap, saveProposedLots, saveStreetLots, surveyStreetLots } from "@/lib/sites/evidence-run";
import { readFacts } from "@/lib/sites/facts";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { requestHash } from "@/lib/sites/results";
import { CONFLICT, type Actor } from "@/lib/sites/save";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let site: string;
const actor = (u: TestUser, role: Actor["role"], org?: string): Actor => ({ userId: u.id, orgId: org ?? w.orgA, role });
const me = () => actor(w.users.aAnalyst1, "analyst");
const db = () => w.users.aAnalyst1.client;
const bundle = async () => (await loadSiteBundle(db(), site, { includeResearch: true }))!;
const token = async () => versionToken(await bundle());
const audit = async (id: string) => must(await w.admin.from("audit_log").select("action, user_id").eq("entity_id", id).order("created_at"), "audit") as { action: string; user_id: string }[];

const PRECEDENT = {
  address: "59 Neville St, Marrickville",
  suburb: "Marrickville",
  council: "Inner West LEP 2022",
  da_number: "DA/2025/0378-TEST",
  route: "DA",
  pathway: "semi_torrens",
  outcome: "approved",
  decided: "2025-11-21",
  site_area_m2: 551.3,
  frontage_m: 11.53,
  lots: [
    { label: "A", area_m2: 278.6, frontage_m: 5.801 },
    { label: "B", area_m2: 272.7, frontage_m: 5.731 },
  ],
  fsr: 0.8,
};

beforeAll(async () => {
  w = await createWorld();
  const r = await createShared(db(), me(), { name: "Evidence", address: FIXTURES.neville.address });
  if (!r.ok) throw new Error(r.error);
  site = r.siteId;
  const l = await runPlanningLookup(db(), me(), site, replayFetch(["neville"]), { backoffMs: 0, attempts: 1 });
  if (!l.ok) throw new Error("lookup");
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("precedents", () => {
  let id: string;

  it("an Analyst adds one; every member of the organisation reads it, the other organisation doesn't", async () => {
    const r = await savePrecedent(db(), me(), PRECEDENT);
    expect(r.ok).toBe(true);
    id = (r as { id: string }).id;
    for (const u of [w.users.aViewer, w.users.aAnalyst2, w.users.aAdmin]) expect((await listPrecedents(u.client))!.map((p) => p.id)).toContain(id);
    expect((await listPrecedents(w.users.bAdmin.client))!.map((p) => p.id)).not.toContain(id);
    expect((await precedentsInStreet(w.users.aViewer.client, "NEVILLE STREET|MARRICKVILLE"))!.map((p) => p.id)).toEqual([id]);
    expect(await audit(id)).toEqual([{ action: "create", user_id: w.users.aAnalyst1.id }]);
  });

  it("the same DA number twice is refused; Viewers can't add", async () => {
    expect(await savePrecedent(db(), me(), { ...PRECEDENT, da_number: "da/2025/0378-test" })).toMatchObject({ ok: false, error: "That DA number is already in the log." });
    expect((await savePrecedent(w.users.aViewer.client, actor(w.users.aViewer, "viewer"), { ...PRECEDENT, da_number: "X" })).ok).toBe(false);
    // Forged role: the database refuses anyway.
    expect((await savePrecedent(w.users.aViewer.client, actor(w.users.aViewer, "analyst"), { ...PRECEDENT, da_number: "Y" })).ok).toBe(false);
  });

  it("its creator and Admins change it; another Analyst can't, even with a forged role", async () => {
    const row = (await listPrecedents(db()))!.find((p) => p.id === id)!;
    expect((await savePrecedent(w.users.aAnalyst2.client, actor(w.users.aAnalyst2, "admin"), { ...PRECEDENT, fsr: 0.5 }, { id, updatedAt: row.updated_at })).ok).toBe(false);
    expect(await savePrecedent(db(), me(), { ...PRECEDENT, fsr: 0.79 }, { id, updatedAt: row.updated_at })).toEqual({ ok: true, id });
    // From an older read, refused.
    expect((await savePrecedent(db(), me(), { ...PRECEDENT, fsr: 0.78 }, { id, updatedAt: row.updated_at })).ok).toBe(false);
    const fresh = (await listPrecedents(db()))!.find((p) => p.id === id)!;
    expect(fresh.fsr).toBe(0.79);
    expect(await savePrecedent(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), { ...PRECEDENT, fsr: 0.8 }, { id, updatedAt: fresh.updated_at })).toEqual({ ok: true, id });
  });

  it("only Admins delete", async () => {
    expect((await deletePrecedent(db(), actor(w.users.aAnalyst1, "admin"), id)).ok).toBe(false);
    expect(must(await w.admin.from("precedents").select("id").eq("id", id), "still there")).toHaveLength(1);
    expect(await deletePrecedent(w.users.aAdmin.client, actor(w.users.aAdmin, "admin"), id)).toEqual({ ok: true });
    expect((await audit(id)).map((a) => a.action)).toEqual(["create", "update", "update", "delete"]);
  });
});

describe("street lot survey and proposed lots", () => {
  it("surveys from the recorded cadastre, writes nothing, then previews and saves; the engine request doesn't move", async () => {
    const before = await token();
    const hash = requestHash(buildEngineRequest(await bundle()));
    const s = await surveyStreetLots(db(), me(), site, before, replayFetch(["neville", "neville-street"]));
    if (!s.ok) throw new Error(s.error);
    expect(s.survey.lots.length).toBeGreaterThan(20);
    expect(s.survey.lots.length).toBeLessThanOrEqual(80);
    expect(await token()).toBe(before);

    const p = await previewStreetLots(db(), me(), site, before, s.survey);
    expect(p).toMatchObject({ ok: true, before: { pattern: expect.any(Array) }, after: { pattern: expect.any(Array) } });
    expect(await saveStreetLots(db(), me(), site, before, s.survey)).toEqual({ ok: true });
    const facts = readFacts((await bundle()).site.facts);
    expect(facts.streetLots).toMatchObject({ authority: "cadastre", accepted: true, by: w.users.aAnalyst1.id });
    expect(requestHash(buildEngineRequest(await bundle()))).toBe(hash);
    // From the older page: refused.
    expect(await saveStreetLots(db(), me(), site, before, s.survey)).toMatchObject({ ok: false, error: CONFLICT });
  });

  it("someone who can't edit the site can't save, even with a forged role", async () => {
    for (const [u, role] of [[w.users.aAnalyst2, "analyst"], [w.users.aViewer, "admin"]] as const) {
      expect((await saveProposedLots(u.client, actor(u, role), site, await token(), { lots: [{ area: 278.6, frontage: 5.801 }, { area: 272.7, frontage: 5.731 }], authority: "plan", accepted: true })).ok).toBe(false);
    }
  });

  it("proposed lots save, and remove", async () => {
    expect(await saveProposedLots(db(), me(), site, await token(), { lots: [{ area: 278.6, frontage: 5.801 }, { area: 272.7, frontage: 5.731 }], authority: "plan", accepted: true })).toEqual({ ok: true });
    expect(readFacts((await bundle()).site.facts).proposedLots).toMatchObject({ authority: "plan", value: [{ area: 278.6 }, { area: 272.7 }] });
    expect(await removeEvidence(db(), me(), site, await token(), "proposedLots")).toEqual({ ok: true });
    expect(readFacts((await bundle()).site.facts).proposedLots).toBeUndefined();
  });
});

describe("flood: a record of the council's map", () => {
  const RECORD = { flood: { mapping: "not affected", overland: "affected", hazard: "low", fplM: "12.85", date: "2026-12-21" }, decision: { severity: "allow", cost: "15000", months: "1", phase: "approval" }, link: "https://example.com/flood-map" };

  it("previews, then writes the fact and the checklist item", async () => {
    const p = await previewFloodMap(db(), me(), site, await token(), RECORD);
    expect(p.ok).toBe(true);
    expect(await saveFloodMap(db(), me(), site, await token(), RECORD)).toEqual({ ok: true });
    const b = await bundle();
    expect(readFacts(b.site.facts).flood).toMatchObject({ authority: "user", sourceUrl: "https://example.com/flood-map", value: { overland: "affected", hazard: "low", fplM: 12.85 } });
    expect((b.site.checks as Record<string, unknown>)["Flood planning area"]).toMatchObject({ s: "Issue", sev: "allow", cost: 15000, months: 1 });
  });

  it("refuses a day in the future and a link that isn't https", async () => {
    expect(await saveFloodMap(db(), me(), site, await token(), { ...RECORD, flood: { ...RECORD.flood, date: "2099-01-01" } })).toMatchObject({ ok: false, errors: ["The day the map was checked can't be in the future"] });
    expect(await saveFloodMap(db(), me(), site, await token(), { ...RECORD, link: "http://x.com/a" })).toMatchObject({ ok: false, errors: ["The link must start with https://"] });
  });
});
