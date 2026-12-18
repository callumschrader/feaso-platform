import { describe, expect, it } from "vitest";
import { MAX_DISTINCT, MAX_LINKS, mergeChoice, parseKeepBothRequest, parseMergeRequest, planKeepBoth, planMerge } from "./merge-sales.ts";
import type { SaleRow } from "./types.ts";

const sale = (id: string, patch: Partial<SaleRow> = {}): SaleRow => ({
  id,
  address: "5 Main St, Earlwood",
  sold_date: "2026-05-20",
  price: 2_400_000,
  land_m2: null,
  gfa_m2: null,
  beds: null,
  baths: null,
  cars: null,
  adjustment_pct: 0,
  source: "manual",
  source_url: null,
  source_urls: [],
  licensed: false,
  included: false,
  accepted: true,
  updated_at: "2026-12-18T00:00:00Z",
  ...patch,
});

describe("mergeChoice", () => {
  it("only the row used in the price may be kept", () => {
    expect(mergeChoice(sale("a", { included: true }), sale("b")).keepable).toEqual(["a"]);
    expect(mergeChoice(sale("a"), sale("b", { included: true })).keepable).toEqual(["b"]);
  });
  it("both or neither used: either may be kept", () => {
    expect(mergeChoice(sale("a"), sale("b")).keepable).toEqual(["a", "b"]);
    expect(mergeChoice(sale("a", { included: true }), sale("b", { included: true })).keepable).toEqual(["a", "b"]);
  });
  it("notices a different price or date", () => {
    expect(mergeChoice(sale("a"), sale("b")).differs).toBe(false);
    expect(mergeChoice(sale("a"), sale("b", { price: 2_450_000 })).differs).toBe(true);
    expect(mergeChoice(sale("a"), sale("b", { sold_date: "2026-05-01" })).differs).toBe(true);
  });
});

describe("parseMergeRequest", () => {
  it("accepts a well-formed request only", () => {
    expect(parseMergeRequest({ keep: "a", remove: "b", price: "keep" })).toEqual({ keep: "a", remove: "b", price: "keep" });
    expect(parseMergeRequest({ keep: "a", remove: "a", price: "keep" })).toBeNull();
    expect(parseMergeRequest({ keep: "a", remove: "b", price: "maybe" })).toBeNull();
    expect(parseMergeRequest(null)).toBeNull();
  });
});

describe("planMerge", () => {
  it("keeps the row in the price unchanged, takes the other's links and fills empty details", () => {
    const kept = sale("a", { included: true, source_url: "https://www.domain.com.au/a", gfa_m2: 210 });
    const dup = sale("b", {
      price: 2_450_000,
      sold_date: "2026-05-01",
      source: "claude",
      source_url: "https://www.realestate.com.au/b",
      source_urls: ["https://www.domain.com.au/a", "https://example.com/c"],
      gfa_m2: 199,
      beds: 4,
      description: "New semi",
      licensed: true,
      address_key: "5 MAIN STREET EARLWOOD",
    });
    const p = planMerge([kept, dup], { keep: "a", remove: "b", price: "keep" });
    if (!p.ok) throw new Error(p.error);
    expect(p.before).toEqual({
      source_urls: ["https://www.realestate.com.au/b", "https://example.com/c"],
      beds: 4,
      description: "New semi",
      licensed: true,
    });
    // Rejecting the other price: the kept row's price and date stand. The address key waits until the duplicate is gone.
    expect(p.after).toEqual({ address_key: "5 MAIN STREET EARLWOOD" });
  });

  it("accepting the other's price takes its price and date (after the duplicate is removed)", () => {
    const p = planMerge([sale("a", { included: true }), sale("b", { price: 2_450_000, sold_date: "2026-05-01", sold_date_precision: "month" })], { keep: "a", remove: "b", price: "other" });
    if (!p.ok) throw new Error(p.error);
    expect(p.after).toEqual({ price: 2_450_000, sold_date: "2026-05-01", sold_date_precision: "month" });
  });

  it("a kept row with no link takes the other's main link", () => {
    const p = planMerge([sale("a"), sale("b", { source_url: "https://x.com/1", source_urls: ["https://x.com/2"] })], { keep: "a", remove: "b", price: "keep" });
    if (!p.ok) throw new Error(p.error);
    expect(p.before).toMatchObject({ source_url: "https://x.com/1", source_urls: ["https://x.com/2"] });
  });

  it("keeps at most 20 further links", () => {
    const many = Array.from({ length: 25 }, (_, i) => `https://x.com/${i}`);
    const p = planMerge([sale("a", { source_url: "https://main.com" }), sale("b", { source_urls: many })], { keep: "a", remove: "b", price: "keep" });
    if (!p.ok) throw new Error(p.error);
    expect((p.before.source_urls as string[]).length).toBe(MAX_LINKS);
  });

  it("refuses to keep the row that isn't in the price, a pair that isn't flagged, or a sale that's gone", () => {
    expect(planMerge([sale("a", { included: true }), sale("b")], { keep: "b", remove: "a", price: "keep" })).toEqual({ ok: false, error: "Keep the sale used in the price." });
    expect(planMerge([sale("a"), sale("b", { address: "12B Banks St, Earlwood", sold_date: "2020-01-01" })], { keep: "a", remove: "b", price: "keep" }).ok).toBe(false);
    expect(planMerge([sale("a")], { keep: "a", remove: "b", price: "keep" }).ok).toBe(false);
    expect(planMerge([sale("a", { distinct_from: ["b"] }), sale("b")], { keep: "a", remove: "b", price: "keep" }).ok).toBe(false);
  });

  it("the kept row takes the duplicate's \"not a duplicate\" decisions", () => {
    const p = planMerge([sale("a", { distinct_from: ["x"] }), sale("b", { distinct_from: ["y", "x"] })], { keep: "a", remove: "b", price: "keep" });
    if (!p.ok) throw new Error(p.error);
    expect(p.before.distinct_from).toEqual(["x", "y"]);
  });
});

describe("planKeepBoth", () => {
  it("each row lists the other, keeping earlier decisions", () => {
    const p = planKeepBoth([sale("a", { distinct_from: ["x"] }), sale("b")], { a: "a", b: "b" });
    if (!p.ok) throw new Error(p.error);
    expect(p.writes.map((w) => [w.sale.id, w.distinct_from])).toEqual([
      ["a", ["x", "b"]],
      ["b", ["a"]],
    ]);
  });
  it("refuses a pair that isn't flagged (already kept apart, or not alike), a missing sale, or too many decisions", () => {
    expect(planKeepBoth([sale("a", { distinct_from: ["b"] }), sale("b")], { a: "a", b: "b" }).ok).toBe(false);
    expect(planKeepBoth([sale("a"), sale("b", { address: "12B Banks St, Earlwood", sold_date: "2020-01-01" })], { a: "a", b: "b" }).ok).toBe(false);
    expect(planKeepBoth([sale("a")], { a: "a", b: "b" }).ok).toBe(false);
    const full = Array.from({ length: MAX_DISTINCT }, (_, i) => `z${i}`);
    expect(planKeepBoth([sale("a", { distinct_from: full }), sale("b")], { a: "a", b: "b" }).ok).toBe(false);
  });
  it("parses a well-formed request only", () => {
    expect(parseKeepBothRequest({ a: "a", b: "b" })).toEqual({ a: "a", b: "b" });
    expect(parseKeepBothRequest({ a: "a", b: "a" })).toBeNull();
    expect(parseKeepBothRequest({ a: 1, b: "b" })).toBeNull();
  });
});
