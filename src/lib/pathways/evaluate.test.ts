import { beforeAll, describe, expect, it } from "vitest";
import benchmarks from "../../../docs/benchmarks-pathways.json";
import { calc } from "../engine/core/calc";
import { residualLandValue } from "../engine/core/solvers";
import { lookUpPlanning } from "../planning/lookup";
import { interpret } from "../planning/interpret";
import { FIXTURES, replayFetch, type FixtureName } from "../planning/test-fetch";
import { PACKS } from "../rules/packs";
import { pathwayInputs } from "../sites/pathways";
import { planFill, planningProposals } from "../sites/proposals";
import { benchmarkBundle } from "../sites/test-bundle";
import type { PlanningRunRow, SiteRow } from "../sites/types";
import { contributionsOf, evaluatePathways, NO_PRICE, onLand } from "./evaluate";
import type { PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite } from "./types";

const AT = "2026-12-14T02:00:00.000Z";
const TODAY = "2026-12-14";
/** Tests added since the benchmark was pinned. */
const LATER = ["app_build_width", "torrens_road_frontage", "dwelling_width_before", "flood_certified"];
type Inputs = { site: PathwaySite; money: PathwayMoney };

/**
 * A recorded lookup filled into an empty site, as the app would, then the
 * evaluator's inputs. The benchmark was signed off while the map's own values
 * still arrived unconfirmed, so its cases keep that; since D1 the app confirms
 * them (`mapConfirmed`).
 */
async function inputsFor(lookup: FixtureName, price: { priceOverride: number; gfaEach: number; buildRate: number }, mapConfirmed = false): Promise<Inputs> {
  const l = await lookUpPlanning(replayFetch([lookup]), FIXTURES[lookup].address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0, { inputs: price });
  b.site = { ...b.site, address: FIXTURES[lookup].address, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  const found = planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b).map((p) => (mapConfirmed || p.pack || p.field === "fact:lmr" ? p : { ...p, confirmed: undefined }));
  const { patch, proposals } = planFill(b.site, found, "r", AT, PACKS);
  b.site = { ...b.site, ...patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: JSON.parse(JSON.stringify(proposals)) } as PlanningRunRow;
  // The case's price is for the floor area it gives (D2: a typed price records it).
  b.scenario = { ...b.scenario!, sale_price: { choice: "typed", price: price.priceOverride, gfa: price.gfaEach, reason: "Benchmark", by: null, at: AT, history: [] } };
  return pathwayInputs(b)!;
}

type Done = Extract<PathwayEvaluation, { state: "evaluated" }>;
const run = (x: Inputs, site: Partial<PathwaySite> = {}, money: Partial<PathwayMoney> = {}, today = TODAY): Done => {
  const ev = evaluatePathways({ ...x.site, ...site }, { ...x.money, ...money }, today);
  if (ev.state !== "evaluated") throw new Error(ev.reason);
  return ev;
};
const opt = (ev: Done, key: string): PathwayOption => ev.options.find((o) => o.key === key)!;
const result = (o: PathwayOption, id: string) => o.tests.find((t) => t.id === id)?.result;

const inputs: Record<string, Inputs> = {};
beforeAll(async () => {
  for (const s of benchmarks.sites) {
    const x = await inputsFor(s.lookup as FixtureName, s.price);
    inputs[s.lookup] = { ...x, site: { ...x.site, ...(s.site as unknown as Partial<PathwaySite>) } };
  }
});

describe("docs/benchmarks-pathways.json", () => {
  it.each(benchmarks.sites.map((s) => [s.name, s] as const))("%s", (_, s) => {
    // Pinned as if someone had checked the s 164 land no map answers (D3); the test below is without.
    const ev = run(inputs[s.lookup], { permission: { confirmed: true } });
    for (const [key, want] of Object.entries(s.options as unknown as Record<string, { state: string; gfa: number[]; binding?: string[]; unconfirmed?: string[]; variation?: boolean; contributions?: number; tests?: Record<string, string> }>)) {
      const o = opt(ev, key);
      expect([key, o.state, o.gfa]).toEqual([key, want.state, want.gfa]);
      // Each dwelling's width (cl 3B.13(4)) was added to the CDC tests after the pin (2 Jan 2027); so was flood certification.
      if (want.binding) expect([key, o.binding.map((t) => t.id).filter((id) => !LATER.includes(id))]).toEqual([key, want.binding]);
      for (const id of want.unconfirmed ?? []) expect([key, id, result(o, id)]).toEqual([key, id, "unconfirmed"]);
      expect(o.variation).toBe(want.variation ?? false);
      if (want.contributions !== undefined) expect([key, o.contributions]).toEqual([key, want.contributions]);
      // torrens_road_frontage (s 169: no battle-axe lots) came after the pin.
      if (want.tests) expect([key, Object.fromEntries(o.tests.filter((t) => !LATER.includes(t.id)).map((t) => [t.id, t.result]))]).toEqual([key, want.tests]);
    }
    // The Randwick case pins no ranking: it rests on prices.
    if (s.ranking) expect(ev.ranking).toEqual(s.ranking);
    if (s.unlocks) expect(Object.fromEntries(ev.unlocks.map((u) => [u.key, u.addsGfa]))).toEqual(s.unlocks);
  });

  it("the map's height and lot size arrive confirmed since D1: those tests pass, and no figure moves", async () => {
    const s = benchmarks.sites.find((x) => x.lookup === "maroubra")!;
    const x = await inputsFor("maroubra", s.price, true);
    const now = opt(run({ ...x, site: { ...x.site, ...(s.site as unknown as Partial<PathwaySite>) } }), "dual_occ_torrens:DA");
    const was = opt(run(inputs.maroubra), "dual_occ_torrens:DA");
    expect([result(was, "height_max"), result(was, "lot_min")]).toEqual(["unconfirmed", "unconfirmed"]);
    expect([result(now, "height_max"), result(now, "lot_min")]).toEqual(["pass", "pass"]);
    expect([now.gfa, now.money, now.state]).toEqual([was.gfa, was.money, was.state]);
  });

  it("without that check, an option that relies on Chapter 6 is Marginal at best, and no figure moves (D3)", () => {
    for (const s of benchmarks.sites) {
      const [checked, plain] = [run(inputs[s.lookup], { permission: { confirmed: true } }), run(inputs[s.lookup])];
      expect(plain.ranking).toEqual(checked.ranking);
      for (const o of plain.options) {
        const was = opt(checked, o.key);
        expect([o.gfa, o.money, o.variation]).toEqual([was.gfa, was.money, was.variation]);
        if (o.state !== was.state) expect([was.state, o.state]).toEqual(["go", "marginal"]);
        if (o.key.endsWith(":LMR")) expect(o.state).not.toBe("go");
      }
    }
  });

  it("pins no residual land value", () => {
    expect(JSON.stringify(benchmarks.sites)).not.toMatch(/rlv/i);
  });
});

describe("programme, contributions and price", () => {
  it("takes the months from the packs: DA 6, 7 with a variation; CDC 2, then 3 to subdivide", () => {
    const pe = run(inputs.earlwood);
    expect(opt(pe, "dual_occ_torrens:DA").months).toEqual({ approve: 7, subdivision: 0 });
    expect(opt(pe, "dual_occ_torrens:CDC").months).toEqual({ approve: 2, subdivision: 3 });
    expect(opt(pe, "dual_occ:CDC").months).toEqual({ approve: 2, subdivision: 0 }); // one title: nothing to subdivide
    expect(opt(run(inputs.neville), "semi_torrens:DA").months).toEqual({ approve: 6, subdivision: 0 });
  });

  it("contributions are $33k for the additional dwelling in Canterbury-Bankstown and the Inner West, and none for a single house", () => {
    for (const p of PACKS.filter((x) => x.kind === "council" && x.id !== "RANDWICK")) expect(contributionsOf(p, 1_600_000)).toEqual({ total: 33000, fixed: 33000, levy: null, confirmed: false });
    const ev = run(inputs.earlwood);
    expect([opt(ev, "dual_occ_torrens:DA").contributions, opt(ev, "kdr:DA").contributions]).toEqual([33000, 0]);
  });

  it("the residual land value is the engine's, with only the option's own inputs changed", () => {
    const x = inputs.earlwood;
    const o = opt(run(x), "dual_occ_torrens:CDC");
    const price = 2650000 * Math.pow(228 / 154, 0.75);
    const core = { ...x.money.core!, gfaEach: 228, priceOverride: price, mApprove: 2, mSell: x.money.core!.mSell + 3, contrib: 33000 };
    expect(o.money!.price).toBeCloseTo(price, 6);
    expect(o.money!.rlv).toBeCloseTo(residualLandValue(core, calc(core)), 4);
    expect(o.money!.priceConfirmed).toBe(false);
  });

  it("doesn't depend on the purchase price", () => {
    const x = inputs.earlwood;
    const rlv = (purchase: number) => opt(run(x, {}, { core: { ...x.money.core!, purchase } }), "dual_occ_torrens:DA").money!.rlv;
    expect(rlv(0)).toBeCloseTo(rlv(2_100_000), 0);
  });

  it("each option also carries its RLV at the site's own price (D2)", () => {
    const x = inputs.earlwood;
    const o = opt(run(x), "dual_occ_torrens:CDC");
    const core = { ...x.money.core!, gfaEach: 228, priceOverride: 2650000, mApprove: 2, mSell: x.money.core!.mSell + 3, contrib: 33000 };
    expect(o.money!.current!.price).toBe(2650000);
    expect(o.money!.current!.rlv).toBeCloseTo(residualLandValue(core, calc(core)), 4);
    expect(o.money!.current!.rlv).toBeLessThan(o.money!.rlv);
  });

  it("scales from the price's floor area, whatever the product's size is; says when that area is only assumed", () => {
    const x = inputs.neville;
    const none = run(x, {}, { base: null });
    expect([none.ranking, none.close, none.unranked]).toEqual([[], [], NO_PRICE]);
    expect(none.priceBasis).toBe("There's no sale price to scale from.");
    const assumed = run(x, {}, { base: { ...x.money.base!, unsized: true } });
    expect(assumed.ranking).toEqual(run(x).ranking);
    expect(assumed.priceBasis).toContain("your price, $2,900,000 at about 156 m² (the product's floor area, unconfirmed");
    const other = run(x, {}, { core: { ...x.money.core!, gfaEach: 90 } });
    expect(other.options.map((o) => o.money?.price)).toEqual(run(x).options.map((o) => o.money?.price));
    expect(run(x).priceBasis).toMatch(/^Assumed, for comparison only: prices scale from your price, \$2,900,000 at 156 m²/);
  });

  it("without a price or complete costs, nothing is ranked, and it says what's missing", () => {
    const x = inputs.neville;
    const noPrice = run(x, {}, { core: { ...x.money.core!, priceOverride: 0, comps: [] }, base: null });
    expect([noPrice.ranking, noPrice.unranked, noPrice.unlocks]).toEqual([[], "add a sale price", []]);
    expect(run(x, {}, { core: null }).unranked).toBe("complete the cost and finance inputs");
  });
});

describe("low and mid-rise housing area", () => {
  it("not checked: shown with its RLV, but never ranked", () => {
    const ev = run(inputs.marrickville, { lmr: "check", lmrConfirmed: false });
    const o = opt(ev, "dual_occ_torrens:LMR");
    expect(o.state).toBe("not-checked");
    expect(o.money!.rlv).toBeGreaterThan(0);
    expect(o.binding.map((t) => t.id)).toEqual(["lmr_area"]);
    expect(ev.ranking).not.toContain("dual_occ_torrens:LMR");
    expect(opt(run(inputs.marrickville, { lmr: "unread" }), "dual_occ_torrens:LMR").state).toBe("not-checked");
  });

  it("not checked, but worth more than the best option: could unlock", () => {
    // Without the bushfire mapping, 44 Bayview's 0.65:1 would beat the CDC.
    const land = { ...inputs.bayview.site.land, bushfire: { status: "not found" as const, classes: [] } };
    const ev = run(inputs.bayview, { land, lmr: "check" });
    expect(ev.ranking[0]).toBe("dual_occ_torrens:CDC");
    expect(ev.unlocks.map((u) => u.key)).toEqual(["dual_occ_torrens:LMR"]);
  });

  it("bushfire prone land is excluded whatever the walk", () => {
    expect(opt(run(inputs.minnamorra, { lmr: "inside", lmrConfirmed: true }), "dual_occ_torrens:LMR").state).toBe("no-go");
  });
});

describe("lots", () => {
  /** The lot pattern rules as Confirmed: the old DCP's are Unconfirmed since it was superseded, which would hide what these tests check. */
  const confirmedPattern = (): Pick<PathwaySite, "jurisdiction"> => {
    const j = inputs.neville.site.jurisdiction;
    if (!j.pack) throw new Error("no pack");
    return { jurisdiction: { ...j, pack: { ...j.pack, rules: j.pack.rules.map((r) => (r.id.startsWith("lot_pattern") ? { ...r, status: "Confirmed" as const } : r)) } } };
  };

  it("the old DCP's street pattern is Unconfirmed, and says which DAs it's for", () => {
    const o = opt(run(inputs.neville, { area: { value: 2 * 193, confirmed: true } }), "semi_torrens:DA");
    for (const id of ["lot_pattern_area", "pos_min"]) expect(o.tests.find((t) => t.id === id)).toMatchObject({ result: "unconfirmed", note: expect.stringContaining("Only for a DA lodged before 1 Jan 2027") });
    // A miss is still a miss.
    expect(result(opt(run(inputs.neville, { area: { value: 2 * 173, confirmed: true } }), "semi_torrens:DA"), "lot_pattern_area")).toBe("fail");
  });

  describe("Inner West DCP 2026, from 1 Jan 2027", () => {
    const NEW = "2027-01-01";
    const semi = (o: Partial<PathwaySite>, today = NEW) => opt(run(inputs.neville, { area: { value: 2 * 173, confirmed: true }, frontage: { value: 11.41, confirmed: true }, ...o }, {}, today), "semi_torrens:DA");
    const pos = (o: PathwayOption) => o.tests.find((t) => t.measure === "open_space")!;
    it("open space is 16 m² on a lot up to 10 m wide and 24 m² on a wider one; 45 m² for a DA lodged before", () => {
      expect([pos(semi({})).limit, pos(semi({ frontage: { value: 20, confirmed: true } })).limit, pos(semi({ frontage: { value: 20.2, confirmed: true } })).limit]).toEqual([16, 16, 24]);
      expect(pos(semi({ lodgement: { application: "DA", date: "2026-12-31", planned: false } })).limit).toBe(45);
      expect(pos(semi({}, "2026-12-31")).limit).toBe(45);
    });
    it("the street's lots can only hold it at Marginal, never rule it out, and set no control", () => {
      const lots = (...areas: number[]) => ({ streetLots: areas.map((area) => ({ area, frontage: 5 })), streetSurvey: { street: "NEVILLE ST", checkedAt: "2027-01-02" } });
      const area = (o: PathwayOption) => o.tests.find((t) => t.id === "street_lots_area")!;
      expect(area(semi({}))).toMatchObject({ result: "unconfirmed", detail: expect.stringMatching(/No street lot survey yet/) });
      expect(area(semi(lots(400, 410, 420)))).toMatchObject({ result: "unconfirmed", clause: expect.stringMatching(/s 2\.2/) });
      expect(area(semi(lots(150, 160, 170, 400))).result).toBe("pass");
      expect(area(semi(lots(150, 400, 410))).note).toMatch(/relies on outliers/);
      expect(semi(lots(400, 410, 420)).state).toBe("marginal");
      // Meeting the street settles the lots, but the LEP still sets no minimum: Marginal, with the reason.
      const met = semi({ ...lots(150, 160, 170, 400), frontage: { value: 20, confirmed: true }, widthConfirmed: true });
      expect([met.state, met.lotsOpen]).toEqual(["marginal", undefined]);
      expect(semi(lots(400, 410, 420)).rules.controls.minSub).toBeUndefined();
    });
  });

  describe("Inner West lot sizes: the LEP first (cl 4.1, 4.1A), from 1 Jan 2027", () => {
    const NEW = "2027-01-02";
    const clear = { status: "not found" as const, classes: [] };
    const evOf = (o: Partial<PathwaySite>) => run(inputs.neville, { area: { value: 400, confirmed: true }, frontage: { value: 15, confirmed: true }, widths: [{ setbackM: 4.5, widthM: 15 }], widthConfirmed: true, ...o }, {}, NEW);
    const semi = (o: Partial<PathwaySite>) => opt(evOf(o), "semi_torrens:DA");
    const mapped = (m2: number, o: Partial<PathwaySite> = {}) => ({ lotSizeMap: m2, lotSizeMapState: "value" as const, ...o });
    const area1 = (o: Partial<PathwaySite> = {}) => {
      const s = inputs.neville.site;
      return { jurisdiction: { ...(s.jurisdiction as Extract<PathwaySite["jurisdiction"], { fromMap: boolean }>), lotSizeAreas: ["Area 1"] }, land: { ...s.land, heritage: clear }, ...o };
    };
    const ids = (o: PathwayOption) => o.tests.filter((t) => t.measure === "lot" || t.measure === "frontage_each").map((t) => t.id);
    const lot = (o: PathwayOption, id = "lot_min") => o.tests.find((t) => t.id === id)!;

    it("a mapped minimum: met passes, and any miss is No-go with the clause 4.6 it would need", () => {
      expect(lot(semi(mapped(200))).result).toBe("pass");
      for (const min of [201, 500]) {
        const o = semi(mapped(min));
        expect([o.state, lot(o).result, lot(o).note]).toEqual(["no-go", "fail", expect.stringMatching(/it would need a clause 4\.6 variation/)]);
      }
    });

    it("not on the map: no minimum, so Marginal with the reason. Not read: Unconfirmed", () => {
      const none = semi({ lotSizeMap: null, lotSizeMapState: "none" });
      expect([none.state, lot(none).result, lot(none).detail]).toEqual(["marginal", "unconfirmed", "Not on the Lot Size Map, so the LEP sets no minimum: decided on merit"]);
      const unread = semi({ lotSizeMap: null, lotSizeMapState: "unknown" });
      expect([lot(unread).result, lot(unread).detail]).toEqual(["unconfirmed", "Couldn't check the Lot Size Map"]);
      expect(unread.lotsOpen).toEqual({ why: "the Lot Size Map couldn't be read", fix: "look up planning again" });
    });

    it("Area 1 (cl 4.1A(2)): 200 m² and 7 m each, in place of a 500 m² map minimum", () => {
      const ok = semi(mapped(500, area1()));
      expect(ids(ok)).toEqual(["lot_min_area1", "lot_frontage_area1", "street_lots_area", "street_lots_frontage"]);
      expect([lot(ok, "lot_min_area1").result, lot(ok, "lot_frontage_area1").result]).toEqual(["pass", "pass"]);
      const small = semi(mapped(500, area1({ area: { value: 390, confirmed: true } })));
      expect([small.state, lot(small, "lot_min_area1").note]).toEqual(["no-go", expect.stringMatching(/clause 4\.6 variation\. Without this exception the map's 500 m² applies/)]);
      const narrow = semi(mapped(500, area1({ frontage: { value: 13.8, confirmed: true } })));
      expect([narrow.state, lot(narrow, "lot_frontage_area1").result]).toEqual(["no-go", "fail"]);
    });

    it("lots that meet the map's own minimum don't need the exception, and its 7 m isn't asked for", () => {
      const o = semi(mapped(200, area1({ frontage: { value: 12, confirmed: true } })));
      expect(ids(o)).toEqual(["street_lots_area", "street_lots_frontage", "lot_min"]);
      expect(lot(o).result).toBe("pass");
    });

    it("heritage land can't use the exception; an unread heritage map leaves it unconfirmed", () => {
      const s = area1();
      expect(lot(semi(mapped(500, { ...s, land: { ...s.land, heritage: { status: "found", classes: ["Conservation Area"] } } }))).result).toBe("fail");
      const unread = semi(mapped(500, { ...s, land: { ...s.land, heritage: { status: "failed", classes: [] } } }));
      expect([lot(unread, "lot_min_area1").result, lot(unread, "lot_min_area1").note]).toEqual(["unconfirmed", expect.stringMatching(/heritage map wasn't read/)]);
    });

    it("semi-detached is never ranked while its lots aren't settled, and is once they are", () => {
      const open = evOf({ lotSizeMap: null, lotSizeMapState: "none" });
      expect(opt(open, "semi_torrens:DA").lotsOpen?.why).toMatch(/street lot pattern/);
      expect(open.ranking).not.toContain("semi_torrens:DA");
      const settled = evOf({ lotSizeMap: null, lotSizeMapState: "none", streetLots: [150, 160, 170, 400].map((area) => ({ area, frontage: 6 })), streetSurvey: { street: "NEVILLE ST", checkedAt: NEW } });
      expect(opt(settled, "semi_torrens:DA").lotsOpen).toBeUndefined();
      expect(settled.ranking).toContain("semi_torrens:DA");
    });

    it("the same hold covers dual occupancy with Torrens lots, but not where a rule gives the lots a figure", () => {
      const none = { lotSizeMap: null, lotSizeMapState: "none" as const };
      const ev = evOf(none);
      expect(opt(ev, "dual_occ_torrens:DA").lotsOpen?.why).toMatch(/street lot pattern/);
      expect(ev.ranking).not.toContain("dual_occ_torrens:DA");
      // One title makes no new lots; the code and the SEPP set their own figures.
      for (const k of ["dual_occ:DA", "dual_occ_torrens:CDC", "dual_occ_torrens:LMR"]) expect([k, opt(ev, k).lotsOpen]).toEqual([k, undefined]);
      // Unread, nothing that rests on the map is ranked, whatever evidence there is.
      const unread = evOf({ lotSizeMap: null, lotSizeMapState: "unknown", lotEvidence: "x" });
      for (const k of ["dual_occ_torrens:DA", "semi_torrens:DA"]) expect(opt(unread, k).lotsOpen?.fix).toBe("look up planning again");
    });

    it("another council's pack: no minimum on the map and no figure elsewhere is held too", () => {
      const x = inputs.earlwood;
      const o = opt(run(x, { lotSizeMap: null, lotSizeMapState: "none" }, {}, NEW), "semi_torrens:DA");
      expect([o.lotsOpen?.why, o.tests.find((t) => t.id === "lot_min")!.result]).toEqual(["the LEP sets no minimum lot size here", "unconfirmed"]);
      // Its dual occupancy has the LEP's own 300 m² for each lot.
      expect(opt(run(x, { lotSizeMap: null, lotSizeMapState: "none" }, {}, NEW), "dual_occ_torrens:DA").lotsOpen).toBeUndefined();
    });

    it("evidence lets it be ranked, and it stays Marginal with the evidence beside the test", () => {
      const ev = evOf({ lotSizeMap: null, lotSizeMapState: "none", lotEvidence: "Pre-DA advice from the council, 2 Jan 2027: lots are acceptable" });
      for (const k of ["dual_occ_torrens:DA", "semi_torrens:DA"]) {
        const o = opt(ev, k);
        expect([o.lotsOpen, o.state, ev.ranking.includes(k)]).toEqual([undefined, "marginal", true]);
        expect(lot(o)).toMatchObject({ result: "unconfirmed", note: expect.stringMatching(/^Evidence: Pre-DA advice/) });
      }
      expect(ev.recommended).toBe(ev.ranking[0]);
      // It never turns a missed minimum into a pass.
      expect(semi(mapped(500, { lotEvidence: "x" })).state).toBe("no-go");
    });

    it("nothing is recommended while the option worth the most is held, and the next isn't promoted", () => {
      const ev = evOf({ lotSizeMap: null, lotSizeMapState: "none" });
      expect([ev.recommended, ev.close]).toEqual([null, []]);
      expect(ev.unranked).toMatch(/is worth the most, but its new lots aren't settled/);
    });

    it("a doubtful width holds everything side by side", () => {
      const ev = evOf({ lotSizeMap: null, lotSizeMapState: "none", lotEvidence: "x", widthProblem: "the site's width looks wrong: x" });
      expect([ev.ranking, ev.recommended]).toEqual([[], null]);
      expect(ev.unranked).toMatch(/width looks wrong.*deposited plan or survey/);
    });

    it("open space goes by each new lot's own width; under 8 m is a merit assessment, never a pass (s 2.4 C6)", () => {
      const pos = (o: Partial<PathwaySite>) => semi(o).tests.find((t) => t.measure === "open_space")!;
      expect(pos({})).toMatchObject({ result: "unconfirmed", limit: 16, note: expect.stringMatching(/^Merit assessment: a new lot would be 7\.5 m wide, under 8 m/) });
      expect(opt(evOf({}), "dual_occ_torrens:DA").tests.find((t) => t.measure === "open_space")).toMatchObject({ result: "unconfirmed", limit: 16 });
      const lots = (a: number, b: number) => ({ lots: [200, 200] as [number, number], lotFrontages: [a, b] as [number, number], lotsConfirmed: true });
      expect(pos(lots(8, 8))).toMatchObject({ result: "pass", limit: 16, detail: expect.stringMatching(/, lot 8 m wide$/) });
      expect(pos(lots(5, 9))).toMatchObject({ result: "unconfirmed", limit: 16, note: expect.stringMatching(/5 m wide, under 8 m/) });
      // The wider lot needs 24 m², and is the tighter of the two here.
      expect(pos(lots(8, 10.5))).toMatchObject({ result: "pass", limit: 24 });
      // The map's own width can show a narrow lot the frontage hides.
      expect(pos({ frontage: { value: 17, confirmed: true }, widths: [{ setbackM: 4.5, widthM: 11 }] }).result).toBe("unconfirmed");
    });

    it("says when the day is only planned", () => {
      expect(evOf({ lodgement: { application: "DA", date: "2027-03-01", planned: true } }).assumptions.join()).toMatch(/Planned, not lodged: a DA on 1 Mar 2027/);
      expect(evOf({ lodgement: { application: "DA", date: "2027-01-01", planned: false } }).assumptions.join()).not.toMatch(/Planned/);
    });
  });

  it("44 Bayview: equal lots are 7.8% short of 460 m², so a cl 4.6 variation; the real lots are 13.7% short, so No-go", () => {
    const equal = opt(run(inputs.bayview, { lots: undefined }), "semi_torrens:DA");
    expect([equal.state, equal.variation, equal.months.approve]).toEqual(["marginal", true, 7]);
    expect(opt(run(inputs.bayview), "semi_torrens:DA").state).toBe("no-go");
  });

  it("Inner West lot pattern: within 10% of the smallest approved is Marginal, below that No-go", () => {
    const at = (area: number) => opt(run(inputs.neville, { ...confirmedPattern(), area: { value: area, confirmed: true } }), "semi_torrens:DA");
    expect(result(at(2 * 193), "lot_pattern_area")).toBe("pass");
    expect(result(at(2 * 174), "lot_pattern_area")).toBe("unconfirmed");
    expect(result(at(2 * 173), "lot_pattern_area")).toBe("fail");
    // 74 Despointes St: 96 m² lots.
    expect(at(192)).toMatchObject({ state: "no-go", variation: false });
  });

  it("a survey of the street replaces the precedents", () => {
    const streetLots = [90, 92, 95, 250, 260, 300].map((area) => ({ area, frontage: 7 }));
    const o = opt(run(inputs.neville, { ...confirmedPattern(), area: { value: 192, confirmed: true }, streetLots, streetSurvey: { street: "NEVILLE ST", checkedAt: "2026-12-22" } }), "semi_torrens:DA");
    expect(o.tests.find((t) => t.id === "lot_pattern_area")).toMatchObject({
      result: "pass",
      label: "Street lot pattern: lot area (smallest of 6 lots in Neville St)",
      pattern: { basis: "street", count: 6, min: 90, median: 172.5, lowerQuartile: 92.75, atOrBelow: 3, reliesOnOutliers: false, street: "NEVILLE ST" },
    });
    const small = opt(run(inputs.neville, { streetLots: [{ area: 400, frontage: 12 }] }), "semi_torrens:DA");
    expect(small.state).toBe("no-go");
  });

  it("without a survey, the precedents' figure stands and says so", () => {
    const t = opt(run(inputs.neville, { area: { value: 2 * 193, confirmed: true } }), "semi_torrens:DA").tests.find((x) => x.id === "lot_pattern_area")!;
    expect(t).toMatchObject({ label: expect.stringContaining("approved in precedents"), pattern: { basis: "precedents", count: null, reliesOnOutliers: false } });
  });

  it("a lot that meets the smallest by leaning on one or two surveyed lots is Marginal (owner, 22 Dec 2026)", () => {
    const streetLots = [90, 95, 250, 260, 300, 320].map((area) => ({ area, frontage: 7 }));
    const at = (area: number) => opt(run(inputs.neville, { ...confirmedPattern(), area: { value: area, confirmed: true }, streetLots }), "semi_torrens:DA").tests.find((t) => t.id === "lot_pattern_area")!;
    // 96 m² lots: only the 90 and 95 m² lots are as small.
    expect(at(192)).toMatchObject({ result: "unconfirmed", pattern: { atOrBelow: 2, reliesOnOutliers: true }, note: expect.stringContaining("relies on outliers") });
    // 92 m²: only one.
    expect(at(184).pattern).toMatchObject({ atOrBelow: 1, reliesOnOutliers: true });
    // 125 m²: still two. 255 m²: three, so it no longer leans on outliers.
    expect(at(510)).toMatchObject({ result: "pass", pattern: { atOrBelow: 3, reliesOnOutliers: false } });
  });

  it("proposed lots replace the equal halves: the tighter lot is tested", () => {
    const base = { area: { value: 551.3, confirmed: true }, frontage: { value: 11.53, confirmed: true } };
    const halves = opt(run(inputs.neville, base), "semi_torrens:DA");
    const proposed = opt(run(inputs.neville, { ...base, lots: [278.6, 272.7], lotFrontages: [5.801, 5.731], lotsConfirmed: true }), "semi_torrens:DA");
    const front = (o: typeof halves) => o.tests.find((t) => t.id === "lot_pattern_frontage")!;
    expect(front(halves).detail).toMatch(/^5\.77 \/ 5\.73 m/);
    expect(front(proposed).detail).toMatch(/^5\.73 \/ 5\.73 m/);
    expect(proposed.tests.find((t) => t.id === "lot_pattern_area")!.detail).toMatch(/^272\.7 \/ 193 m/);
    // Unticked proposed lots hold the tests at Unconfirmed.
    const unticked = opt(run(inputs.neville, { ...base, lots: [278.6, 272.7], lotFrontages: [5.801, 5.731], lotsConfirmed: false }), "semi_torrens:DA");
    expect(front(unticked).result).toBe("unconfirmed");
  });
});

describe("what holds an option at Marginal", () => {
  const confirmed = (x: Inputs): Partial<PathwaySite> => ({ area: { value: 700, confirmed: true }, frontage: { value: 17, confirmed: true }, widths: [{ setbackM: 4.5, widthM: 17 }], widthConfirmed: true, controls: {}, ...(x.site.lots ? { lots: undefined } : {}) });

  it("with everything confirmed, a clear site is Go", () => {
    const ev = run(inputs.earlwood, confirmed(inputs.earlwood));
    expect([opt(ev, "dual_occ_torrens:DA").state, opt(ev, "dual_occ_torrens:CDC").state]).toEqual(["go", "go"]);
    expect(opt(ev, "dual_occ_torrens:CDC").checks.join(" ")).toMatch(/registered easement.*s10\.7/);
  });

  it("the site's own control: unticked, or different from the pack, holds it at Unconfirmed", () => {
    const base = confirmed(inputs.earlwood);
    const minLot = (value: number, accepted: boolean) => opt(run(inputs.earlwood, { ...base, controls: { minLot: { value, accepted } } }), "dual_occ_torrens:DA").tests.find((t) => t.id === "parent_lot_min")!;
    expect(minLot(600, true).result).toBe("pass");
    expect(minLot(600, false).result).toBe("unconfirmed");
    expect(minLot(650, true)).toMatchObject({ result: "unconfirmed", note: expect.stringContaining("650") });
  });

  it("state packs past their recheck date stop confirming", () => {
    const ev = run(inputs.earlwood, confirmed(inputs.earlwood), {}, "2027-07-02");
    expect([opt(ev, "dual_occ_torrens:DA").state, opt(ev, "dual_occ_torrens:CDC").state]).toEqual(["go", "marginal"]);
  });

  it("a confirmed narrow width can't be unlocked by a survey", () => {
    const ev = run(inputs.earlwood, { widthConfirmed: true });
    expect(result(opt(ev, "dual_occ_torrens:CDC"), "width_min")).toBe("fail");
    expect(ev.unlocks).toEqual([]);
  });
});

describe("the app's practical width (owner, 2 Jan 2027)", () => {
  const split = (w: number, more: Partial<PathwaySite> = {}) => run(inputs.neville ?? Object.values(inputs)[0], { lots: [275, 275], lotFrontages: [w, w], lotsConfirmed: true, ...more });
  const torrens = (ev: Done) => ev.options.filter((o) => /torrens/.test(o.key) && o.state !== "not-available");

  it("under 4 m a lot: every split is a No-go, evidence can't clear it, and nothing is recommended", () => {
    for (const ev of [split(3.05), split(3.05, { lotEvidence: "Pre-DA advice, 2 Jan 2027" })]) {
      expect(torrens(ev).map((o) => [o.state, result(o, "app_build_width")])).toEqual(torrens(ev).map(() => ["no-go", "fail"]));
      expect([ev.recommended, ev.ranking]).toEqual([null, []]);
      expect(ev.unranked).toMatch(/^Too narrow to build: each new lot would be 3\.05 m wide/);
    }
  });

  it("4 m to under 5 m: a warning, so never a Go", () => {
    for (const o of torrens(split(4.5))) expect([result(o, "app_build_width"), o.state === "go"]).toEqual(["warning", false]);
  });

  it("a stricter planning rule still decides", () => {
    const cdc = opt(split(5.5), "dual_occ_torrens:CDC");
    expect([result(cdc, "app_build_width"), cdc.state]).toEqual(["pass", "no-go"]);
  });

  it("one title isn't tested", () => {
    const ev = split(3.05);
    for (const o of ev.options.filter((x) => !/torrens/.test(x.key))) expect(result(o, "app_build_width")).toBeUndefined();
  });
});

describe("mapped land", () => {
  const found = (...classes: string[]) => ({ status: "found" as const, classes });
  it("matches the class, the noise contour, or any feature; unread is never clear", () => {
    const acid = { layer: "acidSulfate", match: ["Class 1", "Class 2"] };
    expect([onLand(acid, found("Class 5")), onLand(acid, found("Class 2")), onLand(acid, found("Class 10"))]).toEqual([false, true, false]);
    const noise = { layer: "airportNoise", from: 25 };
    expect([onLand(noise, found("20-25")), onLand(noise, found("25-30")), onLand(noise, found("")), onLand(noise, undefined)]).toEqual([false, true, null, null]);
    expect([onLand({ layer: "heritage" }, found("x")), onLand({ layer: "heritage" }, { status: "failed", classes: [] }), onLand({ layer: "heritage" }, { status: "not found", classes: [] })]).toEqual([true, null, false]);
  });

  it("a conservation area rules out the CDC, not the semi-detached DA; an unread map shows Couldn't check", () => {
    const land = { ...inputs.marrickville.site.land, heritage: found("Conservation Area - General") };
    const ev = run(inputs.marrickville, { land });
    expect(opt(ev, "dual_occ_torrens:CDC").binding.map((t) => t.id)).toEqual(["excluded_land"]);
    expect(opt(ev, "semi_torrens:DA").state).toBe("marginal");
    const unread = run(inputs.marrickville, { land: { ...land, heritage: { status: "failed", classes: [] } } });
    expect(opt(unread, "dual_occ_torrens:CDC").tests.find((t) => t.id === "excluded_land")).toMatchObject({ result: "unconfirmed", detail: "Couldn't check: heritage" });
  });

  it("an Inner West dual occupancy relies on s 166, so a heritage item rules it out", () => {
    const land = { ...inputs.neville.site.land, heritage: found("Item - General") };
    const o = opt(run(inputs.neville, { land }), "dual_occ_torrens:DA");
    expect([o.state, o.binding.map((t) => t.id)]).toEqual(["no-go", ["permission"]]);
  });
});

describe("where there's nothing to evaluate", () => {
  it("no pack, or a zone the pack doesn't cover", () => {
    const x = inputs.earlwood;
    expect(evaluatePathways({ ...x.site, zone: "R4" }, x.money, TODAY)).toMatchObject({ state: "no-pack", reason: expect.stringContaining("R2 only") });
    expect(evaluatePathways({ ...x.site, jurisdiction: { pack: null, reason: "No rule pack for Kiama LEP 2011 yet." } }, x.money, TODAY)).toEqual({ state: "no-pack", reason: "No rule pack for Kiama LEP 2011 yet." });
  });

  it("unknown area, frontage and width: Unconfirmed, never a pass or a crash", () => {
    const none = { value: null, confirmed: false };
    const ev = run(inputs.earlwood, { area: none, frontage: none, widths: [] });
    expect(ev.options.filter((o) => o.rankable && o.route !== "LMR").map((o) => o.state)).toEqual(["marginal", "marginal", "marginal"]);
    expect([ev.ranking, ev.unranked]).toEqual([[], "add the site area"]);
  });

  it("setbacks cap the floor area on a short site", () => {
    const ev = run(inputs.marrickville, { area: { value: 400, confirmed: true }, widths: [{ setbackM: 4.5, widthM: 20 }], cars: 1 });
    const o = opt(ev, "dual_occ_torrens:CDC");
    // 2 storeys × (20 − 1.8) × (20 − 12.5) = 273 m², under the formula's 400 m².
    expect(o.gfa).toEqual([136, 136]);
    expect(o.tests.find((t) => t.id === "floor_area")!.note).toMatch(/setbacks/);
  });
});
