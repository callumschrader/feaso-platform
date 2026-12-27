import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { replayFetch } from "../planning/test-fetch";
import { readPlanningRun } from "./planning-view";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle } from "./test-bundle";
import type { PlanningRunRow } from "./types";

const AT = "2026-12-07T10:00:00.000Z";

async function storedRun(): Promise<PlanningRunRow> {
  const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const found = interpret(lookup.layers, "2026-12-07", lookup.lmr?.screen ?? null);
  const { proposals } = planFill(benchmarkBundle(0).site, planningProposals(lookup, found, benchmarkBundle(0)), "run-1", AT, PACKS);
  // As stored: through JSON.
  return JSON.parse(JSON.stringify({ id: "run-1", status: "ok", started_at: AT, finished_at: AT, step_planning: { lookup, found }, proposals, updated_at: AT }));
}

describe("readPlanningRun", () => {
  it("one row per value and hazard, in the three states, with what happened on the site", async () => {
    const v = readPlanningRun(await storedRun(), PACKS)!;
    expect(v.status).toBe("ok");
    expect(v.matchedAddress).toBe("43 PRINCE EDWARD AVENUE EARLWOOD");
    // The benchmark site already has zone, area and controls, so most proposals wait as differences.
    expect(v.pending.map((p) => p.field)).toEqual(expect.arrayContaining(["siteArea", "zone", "maxHt", "minSub"]));
    expect(v.findings).toHaveLength(20);
    const row = (field: string) => v.findings.find((f) => f.field === field)!;
    expect(row("maxFSR")).toMatchObject({ state: "unmapped", onSite: "pending", detail: expect.stringMatching(/No floor space ratio is mapped/), url: expect.stringMatching(/^https:/) });
    expect(row("council")).toMatchObject({ state: "found", value: "Canterbury-Bankstown LEP 2023", onSite: "filled" });
    expect(row("zone")).toMatchObject({ state: "found", onSite: "pending" });
    expect(row("check:Flood planning area")).toMatchObject({ state: "clear" });
    expect(row("check:Acid sulfate soils")).toMatchObject({ state: "found" });
    expect(v.lmr).toMatch(/^Outside any low and mid-rise housing area/);
    expect(row("frontage")).toMatchObject({ state: "found", value: "14.02 m" });
    expect(row("lmr")).toMatchObject({ state: "found", value: "Outside" });
    expect(v.attribution).toHaveLength(2);
  });

  it("a stored layer that's missing or junk shows as Couldn't check, never clear", async () => {
    const row = await storedRun();
    const lookup = (row.step_planning as { lookup: { layers: { key: string; status: string }[] } }).lookup;
    lookup.layers = lookup.layers.filter((l) => l.key !== "flood").map((l) => (l.key === "bushfire" ? { ...l, status: "weird" } : l));
    const v = readPlanningRun(row, PACKS)!;
    expect(v.findings.find((f) => f.field === "check:Flood planning area")!.state).toBe("unread");
    expect(v.findings.find((f) => f.field === "check:Bushfire prone land")!.state).toBe("unread");
  });

  it("drops unsafe links and reports a failed lookup's reason", async () => {
    const row = await storedRun();
    const bad = { ...row, status: "failed", proposals: [{ field: "zone", label: "Zoning", value: "R2", display: "R2", source: "s", sourceUrl: "javascript:x", outcome: "pending" }] };
    (bad.step_planning as { lookup: { address: { error: string } } }).lookup.address.error = "No NSW address point matches this address.";
    const v = readPlanningRun(bad as PlanningRunRow, PACKS)!;
    expect(v.pending[0].sourceUrl).toBeNull();
    expect(v.error).toBe("No NSW address point matches this address.");
  });

  it("is null without a run and survives junk", () => {
    expect(readPlanningRun(null, PACKS)).toBeNull();
    const v = readPlanningRun({ id: "r", status: "weird", started_at: null, finished_at: null, step_planning: "junk", proposals: 5, updated_at: "" }, PACKS)!;
    expect(v).toMatchObject({ status: "failed", pending: [], findings: [] });
  });
});
