import { describe, expect, it } from "vitest";
import { draftValue, rowItems, rowStatus, rowTone, saleItemIds, testWord } from "./rows.ts";
import type { StatusWord } from "./to-resolve.ts";

const item = (field: string, status: StatusWord, id = `${status}:${field}`) => ({ id, field, status });

describe("rowItems", () => {
  it("keeps only the items naming the row's fields", () => {
    const items = [item("zone", "Unconfirmed"), item("maxFSR", "Gap"), item("check:Flood planning area", "Flag")];
    expect(rowItems(items, ["zone"])).toEqual([items[0]]);
    expect(rowItems(items, ["maxFSR", "check:Flood planning area"])).toEqual([items[1], items[2]]);
  });
  it("a sale's row picks its own items by id (every sale item's field is \"sales\")", () => {
    const items = [item("sales", "Unconfirmed", "unconfirmed:sale:a"), item("sales", "Duplicate?", "duplicates:b"), item("sales", "Duplicate?", "duplicates:a")];
    expect(rowItems(items, [], saleItemIds("a")).map((i) => i.id)).toEqual(["unconfirmed:sale:a", "duplicates:a"]);
    expect(rowItems(items, [], saleItemIds("c"))).toEqual([]);
  });
  it("a row with no fields has no items", () => {
    expect(rowItems([item("zone", "Gap")], [])).toEqual([]);
  });
});

describe("rowStatus", () => {
  it("shows the most pressing word", () => {
    expect(rowStatus({ items: [item("x", "Unconfirmed"), item("x", "Differs")] })).toBe("Differs");
    expect(rowStatus({ items: [item("x", "Gap"), item("x", "Flag"), item("x", "Couldn't check")] })).toBe("Flag");
    expect(rowStatus({ items: [item("x", "Gap"), item("x", "Couldn't check")] })).toBe("Couldn't check");
    expect(rowStatus({ items: [item("x", "Duplicate?"), item("x", "Unconfirmed")] })).toBe("Duplicate?");
  });
  it("an item beats a ticked box", () => {
    expect(rowStatus({ items: [item("x", "Unconfirmed")], confirmed: true })).toBe("Unconfirmed");
  });
  it("Confirmed only on a ticked confirmable row", () => {
    expect(rowStatus({ items: [], confirmed: true })).toBe("Confirmed");
    expect(rowStatus({ items: [], confirmed: false })).toBeNull();
    expect(rowStatus({ items: [] })).toBeNull();
  });
});

describe("rowTone", () => {
  it("groups words by colour family", () => {
    expect(rowTone("Confirmed")).toBe("good");
    expect(rowTone("Complies")).toBe("good");
    expect(rowTone("Flag")).toBe("bad");
    expect(rowTone("Fails")).toBe("bad");
    expect(rowTone("Duplicate?")).toBe("bad");
    expect(rowTone("Used")).toBe("good");
    expect(rowTone("Not used")).toBe("plain");
    for (const w of ["Unconfirmed", "Differs", "Gap", "Couldn't check", "Check", "Fails: variation sought"] as const) expect(rowTone(w)).toBe("warn");
  });
});

describe("testWord", () => {
  it("reads like the old pill", () => {
    expect(testWord({ status: "pass" })).toBe("Complies");
    expect(testWord({ status: "fail" })).toBe("Fails");
    expect(testWord({ status: "unresolved" })).toBe("Check");
    expect(testWord({ status: "pass", unconfirmed: ["maxFSR"] })).toBe("Unconfirmed");
    expect(testWord({ status: "fail", unconfirmed: [], variation: "sought" })).toBe("Fails: variation sought");
    expect(testWord({ status: "pass", variation: "not-needed" })).toBe("Complies");
  });
});

describe("draftValue", () => {
  it("shows a dash when empty and joins the unit", () => {
    expect(draftValue("  ")).toBe("—");
    expect(draftValue("646", "m²")).toBe("646 m²");
    expect(draftValue("0.6", ":1")).toBe("0.6:1");
    expect(draftValue("R2")).toBe("R2");
  });
  it("money, percentages and months", () => {
    expect(draftValue("1250000", "$")).toBe("$1,250,000");
    expect(draftValue("3,400", "$/m²")).toBe("$3,400/m²");
    expect(draftValue("abc", "$")).toBe("abc");
    expect(draftValue("6.5", "%")).toBe("6.5%");
    expect(draftValue("7.25", "% p.a.")).toBe("7.25% p.a.");
    expect(draftValue("10", "months")).toBe("10 months");
  });
});

describe("a row accepted to check later (D1)", () => {
  it("says so, unless something more pressing is open on it", () => {
    expect(rowStatus({ items: [], later: 1, confirmed: false })).toBe("Check later");
    expect(rowStatus({ items: [{ status: "Differs" }], later: 1 })).toBe("Differs");
    expect(rowTone("Check later")).toBe("warn");
  });
});
