import { describe, expect, it } from "vitest";
import { cleanAddress, daysApart, duplicatePairs, groupSame, mergeRecords, possibleDuplicates, propertyKey, relation, splitKey } from "./dedupe.ts";

const sale = (address: string, date: string, price: number | null, precision: "day" | "month" = "day", official: string | null = null) => ({
  key: propertyKey(address, official),
  date,
  precision,
  price,
});

describe("property keys", () => {
  it("drops a description after a dash or in brackets", () => {
    expect(cleanAddress("44A Bayview Ave, Earlwood – luxury duplex, Botany Bay views")).toBe("44A Bayview Ave, Earlwood");
    expect(cleanAddress("1B Wolli Ave, Earlwood - contemporary duplex (off-market)")).toBe("1B Wolli Ave, Earlwood");
    expect(cleanAddress("12-14 Smith St, Earlwood")).toBe("12-14 Smith St, Earlwood"); // a range, not a description
  });
  it("uses the official address where the register found it", () => {
    expect(propertyKey("44A Bayview Ave, Earlwood – luxury duplex", null)).toBe("44A BAYVIEW AVENUE EARLWOOD");
    expect(propertyKey("44a Bayview Avenue, Earlwood NSW 2206", "44A BAYVIEW AVENUE EARLWOOD")).toBe("44A BAYVIEW AVENUE EARLWOOD");
    expect(propertyKey("Unit 2, 10 Smith St Earlwood", "2/10 SMITH STREET EARLWOOD")).toBe("2/10 SMITH STREET EARLWOOD");
  });
  it("splits unit, number, letter and street", () => {
    expect(splitKey("2/44A BAYVIEW AVENUE EARLWOOD")).toEqual({ unit: "2", number: "44", suffix: "A", street: "BAYVIEW AVENUE EARLWOOD" });
    expect(splitKey("44 BAYVIEW AVENUE EARLWOOD")).toEqual({ unit: "", number: "44", suffix: "", street: "BAYVIEW AVENUE EARLWOOD" });
  });
});

describe("daysApart", () => {
  it("counts a month-only date as any day of its month", () => {
    expect(daysApart({ date: "2025-04-15", price: 1 }, { date: "2025-04-01", precision: "month", price: 1 })).toBe(0);
    expect(daysApart({ date: "2025-06-10", price: 1 }, { date: "2025-04-01", precision: "month", price: 1 })).toBe(41);
    expect(daysApart({ date: "2025-03-27", price: 1 }, { date: "2025-04-15", price: 1 })).toBe(19);
    expect(daysApart({ date: null, price: 1 }, { date: "2025-04-15", price: 1 })).toBeNull();
  });
});

describe("relation", () => {
  it("same property and same price, or dates within 60 days (contract vs settlement): the same sale", () => {
    expect(relation(sale("44A Bayview Ave, Earlwood – luxury duplex", "2025-04-01", 3_000_000, "month"), sale("44A Bayview Avenue, Earlwood", "2025-04-15", 3_000_000))).toBe("same");
    expect(relation(sale("5 Hill St, Earlwood", "2025-01-10", 2_000_000), sale("5 Hill Street Earlwood NSW 2206", "2025-03-01", 2_050_000))).toBe("same");
    expect(relation(sale("5 Hill St, Earlwood", "2024-01-10", 2_000_000), sale("5 Hill St, Earlwood", "2026-03-01", 2_000_000))).toBe("same"); // same price
  });
  it("same property, different price and dates far apart: possible duplicate, never merged", () => {
    expect(relation(sale("5 Hill St, Earlwood", "2023-01-10", 1_700_000), sale("5 Hill St, Earlwood", "2026-03-01", 2_100_000))).toBe("possible");
  });
  it("never relates different dwellings: 12A vs 12B, Unit 1 vs Unit 2", () => {
    expect(relation(sale("12A Banks St, Earlwood", "2026-08-14", 1_950_000), sale("12B Banks St, Earlwood", "2026-08-14", 1_950_000))).toBeNull();
    expect(relation(sale("Unit 1, 12 Banks St, Earlwood", "2026-08-14", 1_950_000), sale("Unit 2, 12 Banks St, Earlwood", "2026-08-14", 1_950_000))).toBeNull();
    expect(relation(sale("1/12 Banks St, Earlwood", "2026-08-14", 1_950_000), sale("2/12 Banks St, Earlwood", "2026-08-14", 1_950_000))).toBeNull();
    expect(relation(sale("12 Banks St, Earlwood", "2026-08-14", 1_950_000), sale("14 Banks St, Earlwood", "2026-08-14", 1_950_000))).toBeNull();
  });
  it("44 vs 44A at a similar price or date: possible duplicate (unsure), never the same sale", () => {
    expect(relation(sale("44 Bayview Avenue, Earlwood", "2025-03-27", 2_975_000), sale("44A Bayview Avenue, Earlwood", "2025-04-15", 3_000_000))).toBe("possible");
    expect(relation(sale("44 Bayview Avenue, Earlwood", "2022-03-27", 1_500_000), sale("44A Bayview Avenue, Earlwood", "2025-04-15", 3_000_000))).toBeNull();
  });
});

describe("groupSame and mergeRecords", () => {
  type R = { address: string; date: string; precision: "day" | "month"; price: number; seenIn: string; land: number | null; beds: number | null; description: string; urls: string[] };
  const r = (over: Partial<R>): R => ({ address: "44A Bayview Avenue, Earlwood", date: "2025-04-15", precision: "day", price: 3_000_000, seenIn: "search_only", land: null, beds: null, description: "", urls: [], ...over });
  const view = (x: R) => ({ key: propertyKey(x.address, null), date: x.date, precision: x.precision, price: x.price });

  it("groups the same sale; keeps 44 and 12A/12B apart", () => {
    const items = [
      r({ urls: ["https://a.com/1"] }),
      r({ address: "44A Bayview Ave, Earlwood", date: "2025-04", precision: "month", urls: ["https://b.com/2"] }),
      r({ address: "44 Bayview Avenue, Earlwood", price: 2_975_000, date: "2025-03-27" }),
      r({ address: "12A Banks St, Earlwood" }),
      r({ address: "12B Banks St, Earlwood" }),
    ];
    expect(groupSame(items, view).map((g) => g.length)).toEqual([2, 1, 1, 1]);
  });

  it("keeps the most complete record (opened page first), fills its gaps and keeps every link", () => {
    const { merged, urls } = mergeRecords(
      [
        r({ land: 300, beds: 4, description: "x", urls: ["https://search.com/a"] }),
        r({ seenIn: "opened", beds: 5, urls: ["https://opened.com/b", "https://search.com/a"] }),
      ],
      (x) => x.urls,
      ["land", "beds", "description"],
    );
    expect(merged).toMatchObject({ seenIn: "opened", beds: 5, land: 300, description: "x" });
    expect(urls).toEqual(["https://opened.com/b", "https://search.com/a"]);
  });
});

describe("possibleDuplicates (the Sales tab flag)", () => {
  it("flags the unsure pairs on a site, both ways, and leaves different dwellings alone", () => {
    const rows = [
      { id: "m", address: "44A Bayview Ave, Earlwood – luxury duplex", sold_date: "2025-04-01", sold_date_precision: "month", price: 3_000_000 },
      { id: "c", address: "44 Bayview Avenue, Earlwood", address_key: "44 BAYVIEW AVENUE EARLWOOD", sold_date: "2025-03-27", price: 2_975_000 },
      { id: "a", address: "12A Banks St, Earlwood", sold_date: "2026-08-14", price: 1_950_000 },
      { id: "b", address: "12B Banks St, Earlwood", sold_date: "2026-08-14", price: 1_950_000 },
    ];
    const d = possibleDuplicates(rows);
    expect(d.get("m")).toEqual(["44 Bayview Avenue, Earlwood"]);
    expect(d.get("c")).toEqual(["44A Bayview Ave, Earlwood"]);
    expect(d.has("a") || d.has("b")).toBe(false);
    expect(duplicatePairs(rows)).toEqual([["m", "c"]]);
  });
  it("a pair marked \"not a duplicate\" on either side is never flagged again; other pairs still are", () => {
    const rows = [
      { id: "x", address: "5 Main St, Earlwood", sold_date: "2026-01-10", price: 2_000_000, distinct_from: ["y"] },
      { id: "y", address: "5 Main St, Earlwood", sold_date: "2026-05-20", price: 2_400_000 },
      { id: "z", address: "5 Main St, Earlwood", sold_date: "2026-06-01", price: 2_400_000 },
    ];
    expect(duplicatePairs(rows)).toEqual([
      ["x", "z"],
      ["y", "z"],
    ]);
    expect(duplicatePairs([rows[0], { ...rows[1], distinct_from: ["x"] }])).toEqual([]);
    expect(duplicatePairs([{ ...rows[0], distinct_from: [] }, rows[1]])).toEqual([["x", "y"]]);
    expect(possibleDuplicates(rows.slice(0, 2)).size).toBe(0);
  });
});
