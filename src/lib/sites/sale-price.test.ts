import { priceArea, withoutAssumed } from "./sale-price";
import { describe, expect, it } from "vitest";
import { applyEdit, parseEdit } from "./edit";
import { buildEngineRequest } from "./engine-request";
import { evaluateSite, requestHash } from "./results";
import {
  appraisalProblem, appraisalStale, appraisalStaleFrom, appraisalSupports, choosePrice, isAssumed, isDay, MAX_PRICE_HISTORY, priceBase, priceBreakdown, priceInUse, readAppraisal, readSalePrice, requestPrice, suggestPrice,
} from "./sale-price";
import { benchmarkBundle } from "./test-bundle";
import type { Json, SaleRow, SiteBundle } from "./types";

const CTX = { userId: "u1", at: "2026-12-27T00:00:00.000Z" };
const sale = (id: string, price: number, gfa: number | null, x: Partial<SaleRow> = {}): SaleRow => ({ ...benchmarkBundle(1).sales[0], id, address: `${id} Test St`, price, gfa_m2: gfa, adjustment_pct: 0, included: true, ...x });
const THREE = [sale("a", 2_000_000, 160), sale("b", 2_200_000, 170), sale("c", 2_400_000, 180)];
const site = (sales: SaleRow[], inputs: Record<string, unknown> = {}): SiteBundle => benchmarkBundle(1, { sales, inputs: { priceOverride: 0, gfaEach: 190, ...inputs } });
const save = (b: SiteBundle, price: Parameters<typeof applyEdit>[1]["price"]) => applyEdit(b, { price }, CTX).bundle;
const own = (b: SiteBundle, price: number, gfa: number | null, reason = "Agent's advice") => save(b, { choice: "typed", price, gfa, reason });
const inputs = (b: SiteBundle) => b.scenario!.inputs as Record<string, number>;
const scaled = (gfa: number) => Math.round(2_200_000 * Math.pow(gfa / 170, 0.75));

describe("without a record", () => {
  it("the request is exactly as before: the price typed, else the plain median, however similar the sales", () => {
    const b = site(THREE);
    expect(requestPrice(b)).toBeNull();
    expect(buildEngineRequest(b).inputs.priceOverride).toBe(0);
    expect(priceInUse(b)).toBe(2_200_000);
    const hash = requestHash(buildEngineRequest(b));
    expect(requestHash(buildEngineRequest({ ...b, scenario: { ...b.scenario!, sale_price: null, appraisal: null } }))).toBe(hash);
  });
  it("a record that no longer describes the inputs is ignored", () => {
    const b = own(site(THREE), 2_500_000, 190);
    expect(readSalePrice(b.scenario)).toMatchObject({ price: 2_500_000, gfa: 190 });
    expect(readSalePrice({ ...b.scenario!, inputs: { ...inputs(b), priceOverride: 2_600_000 } as Json })).toBeNull();
    for (const bad of [null, [], {}, { choice: "guess" }]) expect(readSalePrice({ ...b.scenario!, sale_price: bad as Json })).toBeNull();
  });
});

describe("the median-adjusted price", () => {
  it("scales from 3 similar-size sales, and the result uses it", () => {
    const b = save(site([...THREE, sale("far", 9_000_000, 400)]), { choice: "median" });
    expect(inputs(b).priceOverride).toBe(0);
    expect(requestPrice(b)).toBe(scaled(190));
    expect(evaluateSite(b).analysis!.pricePerDwelling).toBe(scaled(190));
    expect(priceBreakdown(b)).toMatchObject({ basis: "Median-adjusted price", scaling: `The median of the 3 similar-size sales, $2,200,000 at 170 m², scaled to 190 m² by floor area to the power of 0.75` });
  });
  it("fewer than 3 similar sizes: the plain median, and it says so", () => {
    const b = save(site([...THREE.slice(0, 2), sale("far", 2_400_000, 400), sale("none", 2_300_000, null)]), { choice: "median" });
    expect(requestPrice(b)).toBeNull();
    expect(priceInUse(b)).toBe(2_250_000);
    expect(priceBreakdown(b)).toMatchObject({ basis: "Plain median of the sales", scaling: "None: 2 of the 3 sales it needs have a floor area within 25% of 190 m², so this is the plain median" });
  });
  it("stays at the floor area it was chosen for when the product changes", () => {
    const b = save(site(THREE), { choice: "median" });
    const bigger = { ...b, scenario: { ...b.scenario!, inputs: { ...inputs(b), gfaEach: 210 } as Json } };
    expect(priceInUse(bigger)).toBe(scaled(190));
    expect(priceInUse(save(bigger, { choice: "median" }))).toBe(scaled(210));
  });
});

describe("typing a price", () => {
  it("records the floor area, the reason, who and when; the one before goes to the history", () => {
    const b = own(own(site(THREE), 2_500_000, 190), 2_600_000, 200, "Second agent");
    expect(readSalePrice(b.scenario)).toMatchObject({ price: 2_600_000, gfa: 200, reason: "Second agent", by: "u1", at: CTX.at, history: [{ price: 2_500_000, by: "u1" }, { choice: "median", price: 2_200_000, at: null }] });
    expect(priceBreakdown(b)).toMatchObject({ price: 2_600_000, basis: "Entered by hand", scaling: "None: your own price is never scaled", median: 2_200_000, gfa: 200 });
  });
  it(`keeps ${MAX_PRICE_HISTORY} earlier prices`, () => {
    let b = site(THREE);
    for (let i = 0; i < 14; i++) b = own(b, 2_000_000 + i, 190);
    expect(readSalePrice(b.scenario)!.history).toHaveLength(MAX_PRICE_HISTORY);
    expect(readSalePrice(b.scenario)!.history[0].price).toBe(2_000_012);
  });
  it("the Sales step wants a reason; neither screen needs the floor area", () => {
    const typed = { choice: "typed", price: 2_500_000, gfa: null, reason: null };
    expect(parseEdit("sales", { price: typed })).toMatchObject({ ok: false, errors: [expect.stringMatching(/^Reason/)] });
    expect(parseEdit("quick", { price: typed })).toEqual({ ok: true, value: { price: typed } });
    expect(parseEdit("quick", { price: { choice: "assumed" } }).ok).toBe(false);
    expect(parseEdit("costs", { price: typed }).ok).toBe(false);
    expect(parseEdit("sales", { inputs: { priceOverride: 1 } }).ok).toBe(false);
    for (const x of [{ ...typed, price: 0 }, { ...typed, price: "2" }, { choice: "x" }, null]) expect(parseEdit("quick", { price: x }).ok, JSON.stringify(x)).toBe(false);
    // The app's own words can't be typed.
    expect(parseEdit("sales", { price: { ...typed, gfa: 190, reason: "Assumed, from my head" } }).ok).toBe(false);
  });
});

describe("the assumed price", () => {
  it("scales from the typed price's own floor area, else the product's, unconfirmed", () => {
    expect(priceBase(own(site(THREE), 2_500_000, 160))).toMatchObject({ from: "typed", price: 2_500_000, gfa: 160 });
    expect(priceBase(own(site(THREE), 2_500_000, null))).toMatchObject({ from: "typed", price: 2_500_000, gfa: 190, unsized: true });
    expect(priceBase(site(THREE))).not.toHaveProperty("unsized");
    expect(priceBase(site([], { priceOverride: 0 }))).toBeNull();
  });
  it("priceArea: nothing is confirmed until a person records it, and it follows the product until then", () => {
    const b = own(site(THREE), 2_500_000, null);
    expect(priceArea(b)).toEqual({ gfa: 190, confirmed: false });
    expect(priceArea({ ...b, scenario: { ...b.scenario!, inputs: { ...inputs(b), gfaEach: 210 } as Json } })).toEqual({ gfa: 210, confirmed: false });
    expect(priceArea(own(b, 2_500_000, 190))).toEqual({ gfa: 190, confirmed: true });
    expect(priceArea(site(THREE))).toBeNull();
    expect(priceBreakdown(b)).toMatchObject({ gfa: 190, gfaConfirmed: false });
    // The engine never reads it.
    expect(requestHash(buildEngineRequest(own(b, 2_500_000, 190)))).toBe(requestHash(buildEngineRequest(b)));
  });
  it("never offers a price from sales of another size, though they can rank", () => {
    const big = [sale("x", 2_650_000, 255), sale("y", 2_500_000, 235)];
    const at = (sales: SaleRow[], gfa: number | null) => (gfa === null ? site(sales, { gfaEach: 154 }) : own(site(sales, { gfaEach: 154 }), 2_650_000, gfa));
    expect(priceBase(at(big, null))).toMatchObject({ gfa: 245, sales: 2, far: true, confirmed: false });
    expect(suggestPrice(at(big, null))).toBeNull();
    expect(priceBase(at([sale("n", 2_000_000, null)], null))).toMatchObject({ gfa: 154, sales: 1, unsized: true });
    expect(suggestPrice(at([sale("n", 2_000_000, null)], null))).toBeNull();
    // Mixed: only the similar one counts, not a middle of the two.
    expect(priceBase(at([...big, sale("z", 2_000_000, 160)], null))).toMatchObject({ gfa: 160, sales: 1 });
    // The edge: 25% of 154 is 38.5.
    expect(priceBase(at([sale("e", 2_000_000, 192.5)], null))).toMatchObject({ gfa: 192.5 });
    expect(priceBase(at([sale("e", 2_000_000, 192.5)], null))).not.toHaveProperty("far");
    expect(priceBase(at([sale("e", 2_000_000, 193)], null))).toMatchObject({ far: true });
    // Its own floor area recorded: it scales from that.
    expect(priceBase(at(big, 154))).toMatchObject({ from: "typed", gfa: 154 });
  });
  it("is offered, and used only when chosen", () => {
    const b = own(site(THREE), 2_500_000, 160);
    const s = suggestPrice(b)!;
    expect(s).toMatchObject({ gfa: 190, text: "Assumed, from $2,500,000 at 160 m²", far: false, price: Math.round(2_500_000 * Math.pow(190 / 160, 0.75)) });
    expect(priceInUse(b)).toBe(2_500_000);
    const used = save(b, { choice: "assumed" });
    expect(priceInUse(used)).toBe(s.price);
    expect(isAssumed(readSalePrice(used.scenario))).toBe(true);
    expect(suggestPrice(used)).toBeNull();
    expect(suggestPrice(b, 300)!.far).toBe(true);
    expect(suggestPrice(own(site(THREE), 2_500_000, 190))).toBeNull();
  });
  it("keeps one or two sales' figures out of the stored reason", () => {
    const used = save(site(THREE.slice(0, 1)), { choice: "assumed" });
    expect(readSalePrice(used.scenario)!.reason).toBe("Assumed, from 1 sale with a floor area");
  });
});

describe("priceBreakdown", () => {
  it("lists the sales with their adjustments, and flags an adoption's old scaled price", () => {
    const b = site([...THREE, sale("adj", 2_000_000, 185, { adjustment_pct: 5 }), sale("out", 1, 1, { included: false })], { priceOverride: 2_700_000 });
    const x = priceBreakdown(b, 2_700_000);
    expect(x.sales).toHaveLength(4);
    expect(x.sales[3]).toMatchObject({ adjustment: 5, adjusted: 2_100_000, similar: true });
    expect(x.basis).toBe("Scaled when the pathway was adopted");
    expect(priceBreakdown(b).basis).toBe("Entered by hand");
    expect(priceBreakdown(site([]))).toMatchObject({ price: null, basis: "No price yet", median: null });
  });
});

describe("choosePrice", () => {
  it("doesn't touch the other inputs", () => {
    const b = site(THREE);
    const w = choosePrice(b, { choice: "typed", price: 1, gfa: 190, reason: "x", by: null, at: null });
    expect(w.inputs).toEqual({ ...inputs(b), priceOverride: 1 });
  });
});

describe("appraisals", () => {
  const A = { kind: "valuer", value: 2_600_000, low: null, high: null, gfa: 190, productGfa: 190, issued: "2026-11-30", runId: null, by: "u1", at: CTX.at };
  const withA = (b: SiteBundle, a: object) => ({ ...b, scenario: { ...b.scenario!, appraisal: { ...A, ...a } as Json } });
  const b = own(site([]), 2_600_000, 190);
  it("supports a price at or under its top figure, for a similar floor area, whatever its age", () => {
    expect(appraisalSupports(b)).toBe(false);
    expect(appraisalSupports(withA(b, {}))).toBe(true);
    expect(appraisalSupports(withA(b, { issued: "2020-01-01" }))).toBe(true);
    expect(appraisalSupports(withA(b, { gfa: null }))).toBe(true);
    expect(appraisalSupports(withA(b, { value: 2_500_000, high: 2_600_000 }))).toBe(true);
    const why = (a: object) => appraisalProblem(b, readAppraisal(withA(b, a).scenario!.appraisal)!);
    expect(why({ value: 2_500_000 })).toBe("the price is above it");
    expect(why({ gfa: 120 })).toBe("it's for 120 m², and the product is 190 m²");
    expect(why({ gfa: null, productGfa: null })).toBe("it doesn't say what floor area it's for");
  });
  it("goes stale after three calendar months", () => {
    expect(appraisalStaleFrom("2026-11-30")).toBe("2027-02-28");
    expect(appraisalStaleFrom("2026-12-27")).toBe("2027-03-27");
    const a = readAppraisal(A as Json)!;
    expect([appraisalStale(a, "2027-02-28"), appraisalStale(a, "2027-03-01")]).toEqual([false, true]);
  });
  it("reads only a complete one", () => {
    for (const x of [null, {}, { ...A, kind: "friend" }, { ...A, value: 0 }, { ...A, issued: "2026-02-30" }]) expect(readAppraisal(x as Json)).toBeNull();
    expect([isDay("2026-02-28"), isDay("2026-02-30"), isDay("x"), isDay(null)]).toEqual([true, false, false, false]);
  });
});

describe("withoutAssumed: undoing an adoption (D2)", () => {
  const AT = "2026-12-27T00:00:00.000Z";
  const typed = { choice: "typed", price: 2_100_000, gfa: 140, reason: "Agent", by: "u", at: "2026-12-26T00:00:00.000Z" };
  const b = { scenario: { ...benchmarkBundle(1).scenario!, inputs: { priceOverride: 2_277_544, gfaEach: 156 }, appraisal: null, sale_price: { choice: "typed", price: 2_277_544, gfa: 156, reason: "Assumed, from $2,100,000 at 140 m²", by: "u", at: AT, history: [typed] } }, sales: [], orgDefaults: {}, site: benchmarkBundle(1).site };
  it("takes off the price the adoption set, even for the same floor area", () => {
    expect(withoutAssumed(b, 156, AT)).toMatchObject({ inputs: { priceOverride: 2_100_000 }, sale_price: { price: 2_100_000, history: [] } });
  });
  it("keeps an assumed price chosen at another time for this floor area, and drops one for another", () => {
    expect(withoutAssumed(b, 156, "2026-12-28T00:00:00.000Z")).toBeNull();
    expect(withoutAssumed(b, 180, "2026-12-28T00:00:00.000Z")).toMatchObject({ inputs: { priceOverride: 2_100_000 } });
  });
});
