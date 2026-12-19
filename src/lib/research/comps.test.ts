import { describe, expect, it } from "vitest";
import { addressKey, compFlags, distanceM, monthsBetween, planFileMerges, planSales, saleRow } from "./comps.ts";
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

describe("planSales asks about the sales it was given", () => {
  it("passes the original sale (not a merged copy) to the distance and register callbacks", () => {
    // Regression (research improvements part 1): every research sale was stored with no distance,
    // because the callers look sales up by object and planSales passed them a copy.
    const a = sale({ address: "37B Earlwood Avenue, Earlwood", url: "https://a.example/1" });
    const b = sale({ address: "5 Karool Avenue, Earlwood", soldDate: "2026-04-29", url: "https://a.example/2" });
    const dist = new Map([[a, 450], [b, 900]]);
    const official = new Map([[a, "37B EARLWOOD AVENUE EARLWOOD"], [b, "5 KAROOL AVENUE EARLWOOD"]]);
    const p = planSales([a, b], [], (s) => dist.get(s) ?? null, { sale: (s) => official.get(s) ?? null });
    expect(p.insert.map((s) => [s.address, s.distanceM, s.addressKey])).toEqual([
      ["37B Earlwood Avenue, Earlwood", 450, "37B EARLWOOD AVENUE EARLWOOD"],
      ["5 Karool Avenue, Earlwood", 900, "5 KAROOL AVENUE EARLWOOD"],
    ]);
  });

  it("records what a distance is measured from: the address unless told otherwise; none without a distance", () => {
    const a = sale({ address: "37B Earlwood Avenue, Earlwood", url: "https://a.example/1" });
    const b = sale({ address: "5 Karool Avenue, Earlwood", soldDate: "2026-04-29", url: "https://a.example/2" });
    const c = sale({ address: "9 Nowhere St, Earlwood", soldDate: "2026-03-29", url: "https://a.example/3" });
    const p = planSales([a, b, c], [], (s) => (s === c ? null : 500), { basis: (s) => (s === a ? "parent_lot" : null) });
    expect(p.insert.map((s) => s.distanceBasis)).toEqual(["parent_lot", "address", null]);
    expect(p.insert.map((s) => saleRow(s, { orgId: "o", siteId: "s", runId: "r" }).distance_basis)).toEqual(["parent_lot", "address", null]);
  });

  it("asks about the kept sale when two finds are the same sale", () => {
    const opened = sale({ url: "https://a.example/1", seenIn: "opened" });
    const repeat = sale({ url: "https://a.example/2", gfa: null, land: null, seenIn: "search_only" });
    const p = planSales([repeat, opened], [], (s) => (s === opened ? 300 : s === repeat ? 999 : null));
    expect(p.insert).toHaveLength(1);
    expect(p.insert[0].distanceM).toBe(300);
  });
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

  it("dates more than 60 days apart at a different price are different sales; at the same price, the same sale", () => {
    expect(planSales([sale({}), sale({ soldDate: "2025-02-01", price: 1_500_000 })], [], () => null).insert).toHaveLength(2);
    expect(planSales([sale({}), sale({ soldDate: "2025-02-01" })], [], () => null).insert).toHaveLength(1);
  });

  it("merges repeats in a run into the most complete record (opened first) and keeps every link", () => {
    const p = planSales(
      [
        sale({ address: "44A Bayview Avenue, Earlwood", soldDate: "2025-04-15", price: 3_000_000, seenIn: "search_only", land: null, url: "https://www.raineandhorne.com.au/44a" }),
        sale({ address: "44a Bayview Ave Earlwood NSW 2206", soldDate: "2025-04", precision: "month", price: 3_000_000, land: 330, gfa: null, url: "https://www.domain.com.au/44a" }),
        sale({ address: "44 Bayview Avenue, Earlwood", soldDate: "2025-03-27", price: 2_975_000, url: "https://www.raineandhorne.com.au/44" }),
      ],
      [],
      () => null,
    );
    expect(p.insert.map((s) => [s.address, s.urls])).toEqual([
      ["44a Bayview Ave Earlwood NSW 2206", ["https://www.raineandhorne.com.au/44a"]],
      ["44 Bayview Avenue, Earlwood", []], // 44 vs 44A: kept apart (flagged on the Sales tab)
    ]);
    expect(p.insert[0]).toMatchObject({ url: "https://www.domain.com.au/44a", seenIn: "opened", land: 330, gfa: 230 });
    expect(p.skipped).toEqual([{ address: "44A Bayview Avenue, Earlwood", why: "repeat" }]);
  });

  it("matches on the official register address where found", () => {
    const official = { sale: (s: ResearchSale) => (s.address.startsWith("Lot") ? "2/12 BANKS STREET EARLWOOD" : null) };
    const p = planSales([sale({}), sale({ address: "Lot 2, 12 Banks Road (the duplex)", url: "https://b.com/x" })], [], () => null, official);
    expect(p.insert).toHaveLength(1);
    expect(p.insert[0].addressKey).toBe("2/12 BANKS STREET EARLWOOD");
  });

  it("never merges 12A and 12B, or unit 1 and unit 2", () => {
    const p = planSales([sale({ address: "12A Banks St, Earlwood" }), sale({ address: "12B Banks St, Earlwood" }), sale({ address: "1/12 Banks St, Earlwood" })], [], () => null);
    expect(p.insert).toHaveLength(3);
  });

  it("a sale on file wins: links added, empty fields filled unless it's used in the price; a different price is a difference", () => {
    const row = { address: "44A Bayview Ave, Earlwood – luxury duplex", sold_date: "2025-04-01", sold_date_precision: "day", price: 3_000_000, source: "manual", source_url: null, source_urls: [], land_m2: null, beds: 4, updated_at: "t" };
    const found = sale({ address: "44A Bayview Avenue, Earlwood", soldDate: "2025-04-15", price: 3_000_000, land: 330, url: "https://r.com/44a" });
    const free = planSales([found], [{ ...row, id: "m", included: false }], () => null);
    expect(free.insert).toEqual([]);
    expect(free.update).toEqual([{ saleId: "m", updatedAt: "t", address: row.address, patch: expect.objectContaining({ source_url: "https://r.com/44a", land_m2: 330, gfa_m2: 230 }) }]);
    expect(free.update[0].patch).not.toHaveProperty("beds");
    const used = planSales([found], [{ ...row, id: "m", included: true }], () => null);
    expect(used.update[0].patch).toEqual({ source_url: "https://r.com/44a" });
    const dearer = planSales([{ ...found, price: 3_100_000, soldDate: "2025-04-20" }], [{ ...row, id: "m", included: true, source_url: "https://r.com/44a" }], () => null);
    expect(dearer.update).toEqual([]);
    expect(dearer.differs[0]).toMatchObject({ saleId: "m", current: { price: 3_000_000 } });
  });
});

describe("planFileMerges (staging clean-up)", () => {
  const row = (id: string, over: Record<string, unknown>) => ({ id, address: "", sold_date: null, price: null, updated_at: id, source_urls: [], ...over }) as never;
  it("merges your preview's 44A rows into the one used in the price, keeping the link; leaves 44 apart", () => {
    const { merges, kept } = planFileMerges([
      row("m", { address: "44A Bayview Ave, Earlwood – luxury duplex, Botany Bay views", sold_date: "2025-04-01", price: 3_000_000, beds: 4, included: true, source: "manual" }),
      row("c1", { address: "44A Bayview Avenue, Earlwood", sold_date: "2025-04-15", price: 3_000_000, beds: 4, source: "claude", seen_in: "search_only", source_url: "https://www.raineandhorne.com.au/44a", address_key: "44A BAYVIEW AVENUE EARLWOOD" }),
      row("c2", { address: "44 Bayview Avenue, Earlwood", sold_date: "2025-03-27", price: 2_975_000, land_m2: 397, source: "claude", source_url: "https://www.raineandhorne.com.au/44", address_key: "44 BAYVIEW AVENUE EARLWOOD" }),
    ]);
    expect(merges).toEqual([{ keep: { saleId: "m", updatedAt: "m", address: expect.stringMatching(/^44A Bayview Ave/), patch: { source_url: "https://www.raineandhorne.com.au/44a" } }, remove: [{ id: "c1", address: "44A Bayview Avenue, Earlwood" }] }]);
    expect(kept).toEqual([]);
  });
  it("keeps the most complete when none is used; never merges two used in the price or different prices", () => {
    const a = row("a", { address: "5 Hill St, Earlwood", sold_date: "2025-01-10", price: 2_000_000, source: "claude", seen_in: "search_only", source_url: "https://a.com" });
    const b = row("b", { address: "5 Hill Street Earlwood", sold_date: "2025-02-01", price: 2_000_000, source: "claude", seen_in: "opened", source_url: "https://b.com", land_m2: 300 });
    expect(planFileMerges([a, b]).merges[0]).toMatchObject({ keep: { saleId: "b", patch: { source_urls: ["https://a.com"] } }, remove: [{ id: "a" }] });
    expect(planFileMerges([{ ...(a as object), included: true } as never, { ...(b as object), included: true } as never]).kept[0].why).toBe("more than one is used in the price");
    expect(planFileMerges([a, { ...(b as object), price: 2_050_000 } as never]).kept[0].why).toBe("different prices");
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

describe("a sale whose link was dropped", () => {
  const ids = { orgId: "o", siteId: "s", runId: "r" };
  it("is stored with no link, marked; a repeat's good link is used instead when there is one", () => {
    const a = sale({ url: null, linkDropped: true });
    const row = saleRow(planSales([a], [], () => null).insert[0], ids);
    expect(row).toMatchObject({ source_url: null, source_urls: [], field_sources: { source_url: { source: "link didn't match the address" } } });
    const b = sale({ url: "https://a.example/2", seenIn: "search_only" });
    const both = saleRow(planSales([a, b], [], () => null).insert[0], ids);
    expect(both.source_url).toBe("https://a.example/2");
    expect("field_sources" in both).toBe(false);
  });
});
