import { describe, expect, it } from "vitest";
import { leviesExpired, packExpired, packSource, recheckedSource, sourceExpired } from "./label";
import { addMonths, checkOf, nextCheck, readPackChecks, withNewer, withPackCheck, type PackCheck } from "./pack-checks";
import { packById, PACKS } from "./packs";
import { packsOf } from "./versions";

const RW = packById("RANDWICK")!;
const DCP = { kind: "dcp" as const, title: "Madeup DCP 2027", date: "1 Mar 2027", url: "https://x.gov.au", note: null };
const check = (over: Partial<PackCheck> = {}): Omit<PackCheck, "version"> => ({ checkedOn: "2027-12-30", by: "u1", next: "2028-12-30", newer: [], note: null, ...over });

it("adds 12 months, to the month's last day where it's shorter", () => {
  expect([addMonths("2026-12-29", 12), addMonths("2028-02-29", 12), addMonths("2027-01-31", 1)]).toEqual(["2027-12-29", "2029-02-28", "2027-02-28"]);
});

describe("a check's record", () => {
  it("is kept by pack and version, beside the other defaults, and can be taken out again", () => {
    const one = withPackCheck({ targetMarginPct: 20 }, "RANDWICK", 1, check());
    const two = withPackCheck(one, "RANDWICK", 2, check({ newer: [DCP] }));
    expect(two.targetMarginPct).toBe(20);
    const checks = readPackChecks(two);
    expect(checkOf(checks, "RANDWICK", 1)).toMatchObject({ next: "2028-12-30", newer: [] });
    expect(checkOf(checks, "RANDWICK", 2)?.newer).toEqual([DCP]);
    expect(readPackChecks(withPackCheck(one, "RANDWICK", 1, null))).toEqual({});
  });
  it("anything malformed is ignored", () => {
    expect(readPackChecks({ packChecks: { X: [{ version: "1" }, { version: 1, checkedOn: "soon" }, 3], Y: 4 } })).toEqual({ X: [], Y: [] });
    expect(readPackChecks(null)).toEqual({});
  });
  it("the next date comes from the last check, else from the pack", () => {
    const pack = { ...RW, recheckBy: "2027-12-29" };
    expect(nextCheck(pack, {})).toBe("2027-12-29");
    expect(nextCheck(pack, { RANDWICK: [{ version: RW.version, ...check() }] })).toBe("2028-12-30");
    expect(nextCheck(pack, { RANDWICK: [{ version: RW.version, ...check({ next: null }) }] })).toBeNull();
    expect(nextCheck(RW, {})).toBeNull();
  });
});

describe("when values turn Unconfirmed", () => {
  const source = packSource(RW, RW.rules[0]);
  const found = (newer: PackCheck["newer"]) => packsOf({ rulePacks: withNewer([], withPackCheck({}, "RANDWICK", RW.version, check({ newer }))) });
  it("never by the recheck date alone", () => {
    const due = { ...RW, recheckBy: "2027-01-01" };
    expect(packExpired(due, "2030-01-01")).toBe(false);
    expect(sourceExpired(source, [due], "2030-01-01")).toBe(false);
  });
  it("once a newer LEP or DCP is found, until ticked again; other councils stay as they are", () => {
    const packs = found([DCP]);
    expect(sourceExpired(source, packs)).toBe(true);
    expect(sourceExpired(recheckedSource(source, "2027-12-31"), packs)).toBe(false);
    expect(packs.filter((p) => p.newer).map((p) => p.id)).toEqual(["RANDWICK"]);
    expect(packs).toHaveLength(PACKS.length);
  });
  it("a newer contributions plan puts only the contributions in doubt", () => {
    const rw = found([{ ...DCP, kind: "contributions" }]).find((p) => p.id === "RANDWICK")!;
    expect([packExpired(rw, "2028-01-01"), leviesExpired(rw)]).toEqual([false, true]);
  });
  it("another version's check says nothing about this one, and with none the built-in list is used as it is", () => {
    expect(withNewer([], withPackCheck({}, "RANDWICK", RW.version + 1, check({ newer: [DCP] })))).toEqual([]);
    expect(withNewer([], { targetMarginPct: 20 })).toEqual([]);
    expect(packsOf({ rulePacks: withNewer([], {}) })).toBe(PACKS);
  });
  it("a state pack still does from its date: a known amendment starts then", () => {
    const lmr = packById("STATE-LMR")!;
    expect([packExpired(lmr, "2027-01-31"), packExpired(lmr, "2027-02-01")]).toEqual([false, true]);
  });
});
