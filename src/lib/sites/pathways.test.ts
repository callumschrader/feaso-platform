import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { buildEngineRequest } from "./engine-request";
import { elasticityFrom, pathwayEvaluation, pathwayInputs, pathwayLines } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle, townhouseBundle } from "./test-bundle";
import type { PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-14T02:00:00.000Z";
const TODAY = "2026-12-14";

async function earlwood(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0);
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}

describe("pathwayInputs", () => {
  it("reads the site, its facts and the stored lookup", async () => {
    const { site, money } = pathwayInputs(await earlwood())!;
    expect(site).toMatchObject({ zone: "R2", area: { value: 624, confirmed: false }, frontage: { value: 14.02, confirmed: false }, siteType: "mid_block", lotSizeMap: 460, lotSizeMapState: "value", heightMap: 8.5, lmr: "outside", lmrConfirmed: true, form: "attached", cars: 1 });
    expect(site.widths.find((w) => w.setbackM === 4.5)!.widthM).toBeCloseTo(14.45, 2);
    expect(site.land.acidSulfate).toEqual({ status: "found", classes: ["Class 5"] });
    expect(money).toMatchObject({ elasticity: 0.75, core: { dwellings: 2, gfaEach: 154 } });
  });

  it("the answer recorded from the LMR viewer beats the screen", async () => {
    const b = await earlwood();
    b.site = { ...b.site, facts: { ...(b.site.facts as object), lmr: { value: "inside", source: "Viewer", sourceUrl: null, authority: "user", accepted: true, runId: null, at: null, by: null } } };
    expect(pathwayInputs(b)!.site).toMatchObject({ lmr: "inside", lmrConfirmed: true });
  });

  it("nothing for townhouses, without a lookup (Viewers), or when the address wasn't found", async () => {
    const b = await earlwood();
    expect(pathwayInputs({ ...b, planning: null })).toBeNull();
    expect(pathwayInputs({ ...b, planning: { ...b.planning!, step_planning: { lookup: { address: { status: "not found" } } } } })).toBeNull();
    expect(pathwayInputs({ ...townhouseBundle(), planning: b.planning })).toBeNull();
    expect(pathwayLines(null)).toBeNull();
  });

  it("a site without a purchase price still gets residual land values", async () => {
    const b = await earlwood();
    const { purchase, ...rest } = b.scenario!.inputs as Record<string, unknown>;
    expect(purchase).toBeDefined();
    b.scenario = { ...b.scenario!, inputs: rest as never };
    const ev = pathwayEvaluation(b, TODAY);
    expect(ev?.state === "evaluated" && ev.ranking).toEqual(["dual_occ_torrens:DA"]);
  });

  it("changes nothing: the engine request is the same after evaluating", async () => {
    const b = await earlwood();
    const before = JSON.stringify([b, buildEngineRequest(b)]);
    pathwayEvaluation(b, TODAY);
    expect(JSON.stringify([b, buildEngineRequest(b)])).toBe(before);
  });
});

describe("elasticityFrom", () => {
  it("the organisation's number when sensible, else 0.75", () => {
    const of = (priceElasticity: unknown) => elasticityFrom({ pathways: { priceElasticity } } as never);
    expect([of(0.6), of(0), of("0.6"), of(9), of(null), elasticityFrom(null)]).toEqual([0.6, 0, 0.75, 0.75, 0.75, 0.75]);
  });
});

describe("pathwayLines", () => {
  it("the best option with its verdict and RLV, and what could unlock a better one", async () => {
    const lines = pathwayLines(pathwayEvaluation(await earlwood(), TODAY))!;
    expect(lines.best).toMatch(/^Recommended: Dual occupancy \+ Torrens \(DA\), Marginal\. Needs a variation: min frontage, 14\.02 \/ 15 m \(−6\.5%\) \(and \d+ more\)\. RLV ~\$[\d.]+[km] at the assumed price, ~\$\d\.\d\dm at your current price \(unconfirmed\)$/);
    expect(lines.recommended).toBe("dual_occ_torrens:DA");
    expect(lines.unlocks).toEqual([expect.stringMatching(/^Could unlock: Dual occupancy \+ Torrens \(CDC\)\. Needs a survey: min width at the building line 14\.45 \/ 15 m \(−3\.7%\)\. RLV \+~\$.*\(unconfirmed\), floor area \+144 m²$/)]);
  });

  it("says why when nothing is ranked, or research is needed", async () => {
    const b = await earlwood();
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 0 } as never };
    b.sales = [];
    expect(pathwayLines(pathwayEvaluation(b, TODAY))!.best).toBe("Pathway not ranked: add a sale price");
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    expect(pathwayLines(pathwayEvaluation(b, TODAY))!.best).toMatch(/^Pathway not assessed, research needed: .*R2 only/);
  });
});
