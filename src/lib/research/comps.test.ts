import { describe, expect, it } from "vitest";
import { addressKey, compFlags, distanceM, monthsBetween, planSales, saleRow } from "./comps.ts";
import type { ResearchSale } from "./validate.ts";

const sale = (over: Partial<ResearchSale>): ResearchSale => ({
  address: "2/12 Banks St, Earlwood",
  soldDate: "2026-08-14",
  precision: "day",
  price: 1950000,
  land: 310,
  gfa: 230,
  beds: 4,
  baths: 3,
  cars: 1,
  newBuild: true,
  product: "duplex half",
  title: "Torrens",
  buildYear: 2024,
  description: "New duplex half.",
  adjustmentPct: 2,
  adjReason: "Smaller lot.",
  url: "https://www.domain.com.au/x",
  seenIn: "opened",
  ...over,
});

describe("addressKey", () => {
  it("normalises case, punctuation, state, postcode and street types", () => {
    expect(addressKey("2/12 Banks St., Earlwood NSW 2206")).toBe("2/12 BANKS STREET EARLWOOD");
    expect(addressKey("2 / 12 BANKS STREET EARLWOOD")).toBe("2/12 BANKS STREET EARLWOOD");
    expect(addressKey("Unit 2, 12 Banks St Earlwood")).toBe("2/12 BANKS STREET EARLWOOD");
  });

  it("keeps unit numbers and letters apart (the two halves of a duplex are two sales)", () => {
    expect(addressKey("1/12 Banks St, Earlwood")).not.toBe(addressKey("2/12 Banks St, Earlwood"));
    expect(addressKey("12A Banks St, Earlwood")).not.toBe(addressKey("12 Banks St, Earlwood"));
  });

  it("doesn't expand a leading St in a street name", () => {
    expect(addressKey("10 St Johns Rd, Glebe")).toBe("10 ST JOHNS ROAD GLEBE");
  });
});

describe("planSales", () => {
  it("adds new sales, skips repeats in the run, and keeps the sale on file", () => {
    const existing = [
      { id: "a", address: "1/12 Banks Street Earlwood", sold_date: "2026-07-03", price: 1890000, updated_at: "" },
      { id: "b", address: "5 Hill St, Earlwood", sold_date: "2026-05-02", price: 2000000, updated_at: "" },
    ];
    const found = [
      sale({}),
      sale({ address: "2/12 Banks Street Earlwood NSW 2206", soldDate: "2026-08-20" }),
      sale({ address: "1/12 Banks St, Earlwood", soldDate: "2026-07-01", precision: "month", price: 1890000 }),
      sale({ address: "5 Hill St, Earlwood", soldDate: "2026-05-02", price: 2100000 }),
    ];
    const p = planSales(found, existing, () => 850);
    expect(p.insert.map((s) => s.addressKey)).toEqual(["2/12 BANKS STREET EARLWOOD"]);
    expect(p.insert[0].distanceM).toBe(850);
    expect(p.skipped).toEqual([
      { address: "2/12 Banks Street Earlwood NSW 2206", why: "repeat" },
      { address: "1/12 Banks St, Earlwood", why: "on file" },
    ]);
    expect(p.differs).toHaveLength(1);
    expect(p.differs[0]).toMatchObject({ saleId: "b", current: { price: 2000000 } });
  });

  it("different months are different sales", () => {
    const p = planSales([sale({}), sale({ soldDate: "2025-02-01" })], [], () => null);
    expect(p.insert).toHaveLength(2);
  });
});

describe("saleRow", () => {
  it("arrives unconfirmed, not used in the price, licensed, from Claude", () => {
    const [s] = planSales([sale({ seenIn: "search_only", precision: "month", soldDate: "2026-07-01" })], [], () => null).insert;
    expect(saleRow(s, { orgId: "o", siteId: "s", runId: "r" })).toMatchObject({
      source: "claude",
      accepted: false,
      included: false,
      licensed: true,
      seen_in: "search_only",
      sold_date: "2026-07-01",
      sold_date_precision: "month",
      adjustment_pct: 2,
      adj_reason: "Smaller lot.",
      address_key: "2/12 BANKS STREET EARLWOOD",
      run_id: "r",
      distance_m: null,
    });
  });
});

describe("distance and flags", () => {
  it("measures great-circle distance in metres", () => {
    // 0.01° of latitude ≈ 1,112 m.
    expect(distanceM({ lat: -33.9, lng: 151.1 }, { lat: -33.91, lng: 151.1 })).toBe(1112);
  });

  it("flags far, old and unlocated sales (context only)", () => {
    expect(monthsBetween("2024-06-01", "2026-12-09")).toBe(30);
    expect(compFlags({ source: "claude", distance_m: 1600, sold_date: "2024-06-01" }, "2026-12-09", true)).toEqual(["far", "old"]);
    expect(compFlags({ source: "claude", distance_m: null, sold_date: "2026-06-01" }, "2026-12-09", true)).toEqual(["not-found"]);
    expect(compFlags({ source: "manual", distance_m: null, sold_date: "2026-06-01" }, "2026-12-09", true)).toEqual([]);
    expect(compFlags({ source: "claude", distance_m: null, sold_date: null }, "2026-12-09", false)).toEqual([]);
  });
});
