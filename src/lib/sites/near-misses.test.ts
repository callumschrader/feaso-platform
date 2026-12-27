import { describe, expect, it } from "vitest";
import type { Json } from "./types.ts";
import { bedDifference, distanceText, nearMissKey, nearMissRow, openNearMisses, parseNearMissAdd, priceEnteredByHand, productSpec, readNearMisses, splitNearMisses, type NearMissView } from "./near-misses.ts";

const TODAY = "2026-12-19";
const RUN = "11111111-1111-4111-8111-111111111111";
const URL = "https://www.adrianwilliam.com.au/sold/37b-earlwood-avenue";

const stored: Json = {
  output: {
    nearMisses: [
      { address: "37B Earlwood Ave, Earlwood", reason: "price not published", note: "Price withheld", soldDate: "2026-09-25", precision: "day", price: null, beds: 5, gfa: 210, land: 300, product: "duplex half", description: "New duplex half.", url: URL, seenIn: "opened" },
      { address: "9 Bad Rd", reason: "no such reason", url: URL },
      { address: "40 Earlwood Ave, Earlwood", reason: "outside distance", note: "1.7 km", soldDate: "2026-07", url: "javascript:alert(1)", seenIn: "search_only" },
    ],
  },
};

describe("readNearMisses", () => {
  it("reads the stored list, dropping unknown reasons and unsafe links", () => {
    const list = readNearMisses(stored);
    expect(list.map((m) => m.address)).toEqual(["37B Earlwood Ave, Earlwood", "40 Earlwood Ave, Earlwood"]);
    expect(list[0]).toMatchObject({ reason: "price not published", soldDate: "2026-09-25", precision: "day", price: null, beds: 5, url: URL, seenIn: "opened", product: "duplex half" });
    expect(list[1]).toMatchObject({ soldDate: null, precision: null, url: null, seenIn: "search_only" });
  });

  it("older runs and nonsense read as none", () => {
    expect(readNearMisses({ output: {} })).toEqual([]);
    expect(readNearMisses(null)).toEqual([]);
    expect(readNearMisses("x")).toEqual([]);
  });
});

describe("openNearMisses", () => {
  it("hides one already on file (by property key) and keeps the run's positions", () => {
    const list = readNearMisses(stored);
    expect(openNearMisses(list, [{ address: "37B Earlwood Avenue, Earlwood NSW 2206" }]).map((o) => o.index)).toEqual([1]);
    expect(openNearMisses(list, [{ address: "anything", address_key: "40 EARLWOOD AVENUE EARLWOOD" }]).map((o) => o.index)).toEqual([0]);
    // 37A is another dwelling: 37B stays.
    expect(openNearMisses(list, [{ address: "37A Earlwood Ave, Earlwood" }]).map((o) => o.index)).toEqual([0, 1]);
  });
});

describe("productSpec and bedDifference", () => {
  it("reads bedrooms and bathrooms from the selectors and floor area from the inputs", () => {
    const spec = productSpec({ product: { type: "Attached duplex", beds: "4", baths: "3" }, inputs: { gfaEach: 154 } }, "duplex");
    expect(spec?.gfaEach).toBe(154);
    expect(productSpec(null, "duplex")).toBeNull();
  });

  it("says how a sale's bedrooms differ from the product", () => {
    expect(bedDifference(5, 4)).toBe("5 bedrooms, 1 more than your product");
    expect(bedDifference(3, 4)).toBe("3 bedrooms, 1 fewer than your product");
    expect(bedDifference(4, 4)).toBeNull();
    expect(bedDifference(null, 4)).toBeNull();
    expect(bedDifference(4, null)).toBeNull();
  });
});

describe("distanceText", () => {
  it("rounds and names the basis", () => {
    expect(distanceText(648, "address")).toBe("650 m from the site");
    expect(distanceText(1530, "parent_lot")).toBe("1.5 km from the site (from the parent lot)");
    expect(distanceText(200, "lot")).toBe("200 m from the site (from the lot)");
    expect(distanceText(null, "address")).toBeNull();
  });
});

describe("parseNearMissAdd", () => {
  const good = { runId: RUN, index: 0, address: "37B Earlwood Ave, Earlwood", price: 2582500, soldDate: "2026-09-25", beds: 5, baths: "", adjustmentPct: 0, adjReason: " One more bedroom " };

  it("accepts a completed sale", () => {
    const r = parseNearMissAdd(good, TODAY);
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ price: 2582500, soldDate: "2026-09-25", precision: "day", beds: 5, baths: null, adjReason: "One more bedroom" }) });
  });

  it("requires a price in range and a date not in the future", () => {
    const errs = (over: Record<string, unknown>) => {
      const r = parseNearMissAdd({ ...good, ...over }, TODAY);
      return r.ok ? [] : r.errors;
    };
    expect(errs({ price: null })).toEqual(["Price: enter the sale price"]);
    expect(errs({ price: Number.NaN })).toEqual(["Price: enter the sale price"]);
    expect(errs({ price: 50_000 })).toEqual(["Price: must be between $100,000 and $50,000,000"]);
    expect(errs({ soldDate: "" })).toEqual(["Sold date: enter the date it sold"]);
    expect(errs({ soldDate: "2027-01-01" })).toEqual(["Sold date: can't be in the future"]);
    expect(errs({ beds: 2.5 })).toEqual(["Beds: must be a whole number between 0 and 20"]);
    expect(errs({ runId: "x" })).toEqual(["This near miss can't be found. Reload the page."]);
    expect(errs({ index: 15 })).toEqual(["This near miss can't be found. Reload the page."]);
  });
});

describe("nearMissRow", () => {
  it("is a research sale: licensed, unconfirmed, not used, its link the source, its price entered by hand", () => {
    const nm = readNearMisses(stored)[0] as NearMissView;
    const add = (parseNearMissAdd({ runId: RUN, index: 0, address: nm.address, price: 2582500, soldDate: "2026-09-25", beds: 5 }, TODAY) as { ok: true; value: never }).value;
    const row = nearMissRow(nm, add, { addressKey: "37B EARLWOOD AVENUE EARLWOOD", distanceM: 480, distanceBasis: "address" }, { orgId: "o", siteId: "s", userId: "u", at: "2026-12-19T00:00:00Z" });
    expect(row).toMatchObject({
      source: "claude",
      licensed: true,
      accepted: false,
      included: false,
      run_id: RUN,
      source_url: URL,
      seen_in: "opened",
      price: 2582500,
      distance_m: 480,
      distance_basis: "address",
      address_key: "37B EARLWOOD AVENUE EARLWOOD",
      field_sources: { price: { source: "Entered by hand", at: "2026-12-19T00:00:00Z", by: "u" } },
    });
    expect(priceEnteredByHand(row.field_sources)).toBe(true);
    expect(priceEnteredByHand({})).toBe(false);
    expect(nearMissRow(nm, add, { addressKey: "k", distanceM: null, distanceBasis: "address" }, { orgId: "o", siteId: "s", userId: "u", at: "t" }).distance_basis).toBeNull();
  });
});

describe("ignoring a near miss (D1)", () => {
  const list = readNearMisses(stored);
  it("moves it to Ignored, whatever run finds the same property again, and only on this site", () => {
    const site = { id: "s1", ignored_near_misses: [nearMissKey("s1", "37B Earlwood Avenue, Earlwood")] };
    const s = splitNearMisses(site, list, []);
    expect([s.ignored.map((x) => x.index), s.shown.map((x) => x.index)]).toEqual([[0], [1]]);
    expect(splitNearMisses({ ...site, id: "s2" }, list, []).ignored).toEqual([]);
    expect(splitNearMisses({ id: "s1" }, list, []).shown).toHaveLength(2);
  });
  it("never stores the address: Viewers can read the site", () => {
    expect(nearMissKey("s1", "37B Earlwood Ave, Earlwood")).toMatch(/^[0-9a-z]+$/);
  });
  it("one already in Sales is on neither list", () => {
    const s = splitNearMisses({ id: "s1", ignored_near_misses: [nearMissKey("s1", list[0].address)] }, list, [{ address: "37B Earlwood Ave, Earlwood" }]);
    expect([...s.shown, ...s.ignored].map((x) => x.index)).toEqual([1]);
  });
});
