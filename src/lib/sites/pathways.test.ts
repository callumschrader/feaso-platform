import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { buildEngineRequest } from "./engine-request";
import { elasticityFrom, pathwayEvaluation, pathwayInputs, pathwayLines } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import type { PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-14T02:00:00.000Z";
const TODAY = "2026-12-14";

async function earlwood(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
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

describe("the scaling base (owner, 27 Dec 2026)", () => {
  // 43 Prince Edward Avenue: a 154 m² product, its own price with no floor area, and sales of 255 and 235 m².
  const prince = async (gfas: (number | null)[], price: number): Promise<SiteBundle> => {
    const b = await earlwood();
    const sales = gfas.map((gfa_m2, i) => ({ ...benchmarkBundle(0).sales[0], id: `s${i}`, price: 2_600_000, gfa_m2, adjustment_pct: 0, included: true }));
    return { ...b, sales, scenario: { ...b.scenario!, sale_price: null, inputs: { ...(b.scenario!.inputs as object), gfaEach: 154, priceOverride: price } as never } };
  };
  const evaluated = (b: SiteBundle) => {
    const ev = pathwayEvaluation(b, TODAY);
    if (ev?.state !== "evaluated") throw new Error("not evaluated");
    return ev;
  };

  it("a typed price with no floor area is for the product's, unconfirmed: it always ranks, and ranks as if that were entered", async () => {
    const bare = await prince([255, 235, null], 2_650_000);
    const ev = evaluated(bare);
    expect(ev.ranking).toEqual(evaluated(sized(bare)).ranking);
    expect(ev.ranking).toContain("dual_occ_torrens:DA");
    expect(ev.priceBasis).toContain("your price, $2,650,000 at about 154 m² (the product's floor area, unconfirmed");
  });
  it("provisional until 3 confirmed sales are in the price, then not", async () => {
    const two = evaluated(await prince([255, null], 2_650_000));
    expect(two.provisional).toBe(true);
    expect(pathwayLines(two)!.best).toMatch(/^Provisional – until sales evidence\. Recommended: /);
    const b = await prince([255, 235, null], 2_650_000);
    expect(evaluated(b).provisional).toBeUndefined();
    expect(evaluated({ ...b, sales: b.sales.map((s, i) => (i ? s : { ...s, accepted: false })) }).provisional).toBe(true);
  });
  it("entering that floor area ranks it, from the price itself", async () => {
    const ev = evaluated(sized(await prince([255, 235, null], 2_650_000)));
    expect(ev.ranking).toContain("dual_occ_torrens:DA");
    expect(ev.priceBasis).toContain("your price, $2,650,000 at 154 m²");
  });
  it("with no typed price, the floor areas of the sales behind it: similar sizes, else any, else the product's", async () => {
    const basis = async (gfas: (number | null)[]) => {
      const ev = evaluated(await prince(gfas, 0));
      expect(ev.ranking).toContain("dual_occ_torrens:DA");
      return ev.priceBasis;
    };
    expect(await basis([255, 235, 160])).toContain("the 1 similar-size sale,");
    expect(await basis([255, 235, null])).toContain("the 2 sales with a floor area (none is within 25% of the product's size, so treat it as rough)");
    expect(await basis([null, null])).toContain("the 2 sales at the product's floor area, 154 m² (unconfirmed: no sale has one recorded)");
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
    expect(lines.unlocks).toEqual([expect.stringMatching(/^Could unlock: Dual occupancy \+ Torrens \(CDC\)\. Needs a survey: min width at the building line 14\.45 \/ 15 m \(−3\.7%\); min width of each dwelling 6\.32 \/ 6\.5 m \(−2\.8%\)\. RLV \+~\$.*\(unconfirmed\), floor area \+144 m²$/)]);
  });

  it("says why when nothing is ranked, or research is needed", async () => {
    const b = await earlwood();
    b.scenario = { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 0 } as never };
    b.sales = [];
    expect(pathwayLines(pathwayEvaluation(b, TODAY))!.best).toBe("Pathway not ranked – add a sale price");
    b.site = { ...b.site, zone: "R4 High Density Residential" };
    expect(pathwayLines(pathwayEvaluation(b, TODAY))!.best).toMatch(/^Pathway not assessed, research needed: .*R2 only/);
  });
});
