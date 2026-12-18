import { describe, expect, it } from "vitest";
import { draftValue, rowItems, rowStatus, rowTone, testWord } from "./rows.ts";
import type { StatusWord } from "./to-resolve.ts";

const item = (field: string, status: StatusWord) => ({ field, status });

describe("rowItems", () => {
  it("keeps only the items naming the row's fields", () => {
    const items = [item("zone", "Unconfirmed"), item("maxFSR", "Gap"), item("check:Flood planning area", "Flag")];
    expect(rowItems(items, ["zone"])).toEqual([items[0]]);
    expect(rowItems(items, ["maxFSR", "check:Flood planning area"])).toEqual([items[1], items[2]]);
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
});
