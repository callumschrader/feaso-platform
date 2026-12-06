/**
 * Site screens' data access against STAGING: what each role's RLS client
 * loads, and the results backfill (planRecalc/applyRecalc) including audit.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSiteBundle } from "@/lib/sites/load";
import { applyRecalc, planRecalc } from "@/lib/sites/recalc";
import { isCurrent, readStoredResults } from "@/lib/sites/results";
import { createWorld, destroyWorld, must, type World } from "./fixtures";
import { FINDINGS, seedFeasoSites } from "./feaso-fixtures";

let w: World;

beforeAll(async () => {
  w = await createWorld();
  await seedFeasoSites(w);
});

afterAll(async () => {
  await destroyWorld(w);
});

describe("loadSiteBundle with each role's RLS client", () => {
  it("Analyst (owner): site, scenario, every sale and the research", async () => {
    const b = await loadSiteBundle(w.users.aAnalyst1.client, w.a.sharedSite, { includeResearch: true });
    expect(b!.site.name).toBe("A shared");
    expect(b!.scenario!.id).toBe(w.a.scenarioShared);
    expect(b!.sales.map((s) => s.address).sort()).toEqual(["1 Open St", "2 Licensed St"]);
    expect((b!.research!.step_claude as { summary: string }).summary).toBe(FINDINGS);
    expect(b!.orgDefaults).toEqual({}); // throwaway orgs have empty defaults: spec defaults apply
  });

  it("Viewer: no licensed sales and no research, even if asked", async () => {
    const b = await loadSiteBundle(w.users.aViewer.client, w.a.sharedSite, { includeResearch: true });
    expect(b!.sales.map((s) => s.address)).toEqual(["1 Open St"]);
    expect(b!.research).toBeNull();
  });

  it("another Analyst can't load a private site; another org can't load any", async () => {
    expect(await loadSiteBundle(w.users.aAnalyst2.client, w.a.privateSite, { includeResearch: true })).toBeNull();
    expect(await loadSiteBundle(w.users.aAnalyst2.client, w.a.sharedSite, { includeResearch: true })).not.toBeNull();
    expect(await loadSiteBundle(w.users.bAnalyst.client, w.a.sharedSite, { includeResearch: true })).toBeNull();
  });

  it("returns null for a malformed id without querying", async () => {
    expect(await loadSiteBundle(w.users.aAnalyst1.client, "not-a-uuid", { includeResearch: false })).toBeNull();
  });
});

describe("results backfill (recalc:results)", () => {
  it("saved the shared site's results, current for the full data", async () => {
    const b = await loadSiteBundle(w.admin, w.a.sharedSite, { includeResearch: false });
    const stored = readStoredResults(b!.scenario!.results);
    expect(stored).not.toBeNull();
    expect(isCurrent(stored, b!)).toBe(true);
    // minFront is unconfirmed, so the frontage test is unresolved and the verdict at best Marginal.
    expect(stored!.unconfirmed).toEqual(["minFront"]);
    expect(stored!.summary!.verdictFull).toBe("marginal");
    expect(Math.abs(stored!.summary!.profit! - 1151913)).toBeLessThan(1);
  });

  it("plans only what's missing or stale, then nothing once written", async () => {
    const plan = await planRecalc(w.admin, w.orgA);
    const byName = Object.fromEntries(plan.rows.map((r) => [r.siteName, r.action]));
    expect(byName["A shared"]).toBe("unchanged");
    expect(byName["A private"]).toBe("new");
    expect(byName["A admin private"]).toBe("skipped");
    expect(plan.writes.map((x) => x.scenarioId)).toEqual([w.a.scenarioPrivate]);

    expect(await applyRecalc(w.admin, plan)).toEqual({ written: 1, changedMeanwhile: [] });
    const again = await planRecalc(w.admin, w.orgA);
    expect(again.writes).toEqual([]);
  });

  it("records each write in the audit log", async () => {
    const rows = must(
      await w.admin.from("audit_log").select("action, detail").eq("entity", "scenarios").eq("entity_id", w.a.scenarioPrivate).eq("action", "update"),
      "audit",
    ) as { action: string; detail: { changed?: string[] } }[];
    expect(rows.some((r) => r.detail.changed?.includes("results"))).toBe(true);
  });

  it("marks results stale when an input changes, and skips a write if the scenario changed meanwhile", async () => {
    const inputs = must(await w.admin.from("scenarios").select("inputs").eq("id", w.a.scenarioPrivate).single(), "read").inputs as Record<string, unknown>;
    must(await w.admin.from("scenarios").update({ inputs: { ...inputs, purchase: 2400000 } }).eq("id", w.a.scenarioPrivate).select("id"), "edit");
    const plan = await planRecalc(w.admin, w.orgA);
    expect(plan.rows.find((r) => r.siteName === "A private")!.action).toBe("updated");

    // Someone edits again before the write: the stale plan must not overwrite it.
    must(await w.admin.from("scenarios").update({ inputs: { ...inputs, purchase: 2450000 } }).eq("id", w.a.scenarioPrivate).select("id"), "edit 2");
    expect(await applyRecalc(w.admin, plan)).toEqual({ written: 0, changedMeanwhile: [w.a.scenarioPrivate] });
  });

  it("a Viewer can't write results", async () => {
    const res = await w.users.aViewer.client.from("scenarios").update({ results: { forged: true } }).eq("id", w.a.scenarioShared).select("id");
    expect(res.data ?? []).toEqual([]);
    const b = await loadSiteBundle(w.admin, w.a.sharedSite, { includeResearch: false });
    expect(readStoredResults(b!.scenario!.results)).not.toBeNull();
  });
});
