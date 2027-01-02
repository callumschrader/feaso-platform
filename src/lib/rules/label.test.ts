import { describe, expect, it } from "vitest";
import { isPackSource, packOfSource, packSource, recheckedSource, ruleConfirmed, sourceExpired, sydneyDay } from "./label";
import { PACKS, packById, ruleOf } from "./packs";

const cb = packById("CB-Area2")!;
const lmr = packById("STATE-LMR")!;
const LMR_SOURCE = packSource(lmr, ruleOf("STATE-LMR", "lot_min"));

describe("pack labels", () => {
  it("names the pack, the clause and the day it was checked, and finds the pack again", () => {
    const s = packSource(cb, ruleOf("CB-Area2", "subdiv_lot_min"));
    expect(s).toBe("From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.1A(5), checked 12 Dec 2026");
    expect(packOfSource(s, PACKS)?.id).toBe("CB-Area2");
    expect(isPackSource(s)).toBe(true);
    for (const other of [null, "imported", "NSW Planning Portal, checked 1 Jan 2020", "From rule pack"]) expect(isPackSource(other)).toBe(false);
  });

  it("every label fits the 200 characters a source may have, even once rechecked", () => {
    for (const p of [cb, packById("CB-Area1")!, packById("IW")!]) {
      for (const r of p.rules) expect(recheckedSource(packSource(p, r), "2027-02-28").length).toBeLessThanOrEqual(200);
    }
  });
});

describe("recheck-by date", () => {
  it("a value is out of date from the recheck-by day, until it's checked again", () => {
    const due = [{ ...lmr, recheckBy: "2027-02-01" }];
    expect(sourceExpired(LMR_SOURCE, due, "2027-01-31")).toBe(false);
    expect(sourceExpired(LMR_SOURCE, due, "2027-02-01")).toBe(true);
    const again = recheckedSource(LMR_SOURCE, "2027-02-03");
    expect(again).toBe("From rule pack STATE-LMR: Housing SEPP s 168, checked 2 Jan 2027, rechecked 3 Feb 2027");
    expect(sourceExpired(again, due, "2027-02-04")).toBe(false);
    expect(recheckedSource(again, "2027-03-09")).toMatch(/checked 2 Jan 2027, rechecked 9 Mar 2027$/);
  });

  it("checking the pack again (a later recheck-by date) clears it without touching the site", () => {
    expect(sourceExpired(LMR_SOURCE, [{ ...lmr, recheckBy: "2027-08-01" }], "2027-02-10")).toBe(false);
  });

  it("packs with no recheck-by date, and other sources, never expire", () => {
    expect(sourceExpired(packSource(cb, cb.rules[0]), PACKS, "2040-01-01")).toBe(false);
    expect(sourceExpired("imported", PACKS, "2040-01-01")).toBe(false);
    expect(sourceExpired(null, PACKS, "2040-01-01")).toBe(false);
  });

  it("a rule is confirmed only if it's Confirmed and its pack is in date", () => {
    expect(ruleConfirmed(lmr, lmr.rules[0], "2027-07-01")).toBe(true);
    expect(ruleConfirmed(lmr, lmr.rules[0], "2027-07-02")).toBe(false);
    expect(ruleConfirmed(packById("CB-Area1")!, ruleOf("CB-Area1", "fsr_map"), "2026-12-14")).toBe(false);
  });

  it("the day is Sydney's", () => {
    expect(sydneyDay(new Date("2027-01-31T14:00:00Z"))).toBe("2027-02-01");
  });
});
