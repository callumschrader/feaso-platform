import { describe, expect, it } from "vitest";
import { rulesDay } from "./lodgement";
import { inForce } from "./resolve";

describe("which day's rules apply", () => {
  const today = "2027-03-01";
  it("today's, with nothing lodged", () => expect(rulesDay(null, "CDC", today)).toBe(today));
  it("the day it was lodged, for that kind of application only", () => {
    const l = { application: "CDC", date: "2027-01-31", planned: false } as const;
    expect([rulesDay(l, "CDC", today), rulesDay(l, "DA", today), rulesDay(l, "LMR", today)]).toEqual(["2027-01-31", today, today]);
  });
  it("an LMR option is a DA", () => expect(rulesDay({ application: "DA", date: "2026-12-31", planned: false }, "LMR", today)).toBe("2026-12-31"));
  it("a planned day counts until it has passed", () => {
    const l = (date: string) => ({ application: "CDC", date, planned: true }) as const;
    expect([rulesDay(l("2027-05-01"), "CDC", today), rulesDay(l("2027-02-01"), "CDC", today)]).toEqual(["2027-05-01", today]);
  });
  it("a rule ends the day before the next one starts", () => {
    const [was, now] = [{ lodged: { before: "2027-02-01" } }, { lodged: { from: "2027-02-01" } }];
    expect([inForce(was, "2027-01-31"), inForce(now, "2027-01-31"), inForce(was, "2027-02-01"), inForce(now, "2027-02-01"), inForce({}, "2020-01-01")]).toEqual([true, false, false, true, true]);
  });
});
