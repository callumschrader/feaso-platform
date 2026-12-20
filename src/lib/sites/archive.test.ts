import { describe, expect, it } from "vitest";
import { movesFrom, readArchive } from "./archive";
import { gatesCrossed } from "./stages";

const record = { reason: "Vendor sold to someone else", from: "prior_to_offer", by: "u", at: "2026-12-20T00:00:00.000Z" };

describe("readArchive", () => {
  it("reads a record; an unknown earlier stage, or Not proceeding itself, is null", () => {
    expect(readArchive(record)).toEqual(record);
    for (const from of [null, "sold", "not_proceeding"]) expect(readArchive({ ...record, from })?.from).toBeNull();
  });
  it("is null without a reason", () => {
    for (const v of [null, undefined, [], "x", { from: "full" }]) expect(readArchive(v as never)).toBeNull();
  });
});

describe("gates on restoring", () => {
  const from = (f: string | null) => movesFrom({ status: "not_proceeding", not_proceeding: { ...record, from: f } });
  it("none to the stage it came from or earlier; the later ones from there on", () => {
    expect(gatesCrossed(from("prior_to_offer"), "prior_to_offer")).toEqual([]);
    expect(gatesCrossed(from("prior_to_offer"), "full")).toEqual([]);
    expect(gatesCrossed(from("full"), "prior_to_offer")).toEqual(["full"]);
  });
  it("every gate when the earlier stage isn't known", () => {
    expect(gatesCrossed(from(null), "prior_to_offer")).toEqual(["quick", "full"]);
  });
  it("a site that isn't archived moves from its own stage", () => {
    expect(movesFrom({ status: "full", not_proceeding: record })).toBe("full");
  });
});
