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
const LATER = ["torrens_road_frontage", "dwelling_width_before", "flood_certified"];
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
      expect(semi(lots(400, 410, 420)).rules.controls.minSub).toBeUndefined();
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
