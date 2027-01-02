import { describe, expect, it } from "vitest";
import { LMR_STATION_LIST, LMR_STATION_NAMES, screenLmr, STATION_REACH_M } from "./lmr";
import type { Pt } from "./plane";

const SITE: Pt[][] = [[[0, 0], [0, 40], [15, 40], [15, 0], [0, 0]]];

describe("screenLmr", () => {
  it("is outside when nothing is in reach in a straight line", () => {
    const r = screenLmr({ site: SITE, stations: [{ name: "TURRELLA RAILWAY STATION", point: [0, -1200] }], townCentres: [], excluded: false });
    expect(r.state).toBe("outside");
    expect(r.nearestStation).toEqual({ name: "Turrella", distanceM: 1200 });
    expect(r.note).toMatch(/^Outside/);
  });

  it("needs a walking-distance check when a station is within reach", () => {
    const r = screenLmr({ site: SITE, stations: [{ name: "MARRICKVILLE RAILWAY STATION", point: [7, 40 + STATION_REACH_M] }], townCentres: [], excluded: null });
    expect(r.state).toBe("check");
    expect(r.note).toMatch(/^Couldn't check: walking distance needed\. Marrickville station \(an LMR station\) is 1100 m away/);
  });

  it("ignores stations that aren't LMR stations", () => {
    const r = screenLmr({ site: SITE, stations: [{ name: "HURLSTONE PARK RAILWAY STATION", point: [7, 400] }], townCentres: [], excluded: false });
    expect(r.state).toBe("outside");
    expect(r.nearestStation).toBeNull();
  });

  it("uses the 59 stations in Schedule 11, and none of the department's 'station and town centre' entries", () => {
    expect(LMR_STATION_NAMES.size).toBe(59);
    expect(LMR_STATION_NAMES.has("TURRELLA RAILWAY STATION")).toBe(true);
    expect(LMR_STATION_NAMES.has("JUNIORS KINGSFORD LIGHT RAIL STOP")).toBe(true);
    // A town centre, not a Schedule 11 station: the Town Centres Map covers it (s 163(a)(i)).
    expect(LMR_STATION_NAMES.has("ROCKDALE RAILWAY STATION")).toBe(false);
    expect(LMR_STATION_NAMES.has("HURLSTONE PARK RAILWAY STATION")).toBe(false);
    expect(LMR_STATION_LIST).toMatchObject({ retrieved: "2027-01-02", status: "Confirmed" });
  });

  it("needs a check when a Town Centre is within 800 m", () => {
    const tc: Pt[][] = [[[500, 0], [500, 10], [600, 10], [600, 0], [500, 0]]];
    const r = screenLmr({ site: SITE, stations: [], townCentres: [{ label: "Dulwich Hill", rings: tc }], excluded: true });
    expect(r.state).toBe("check");
    expect(r.townCentre).toEqual({ label: "Dulwich Hill", distanceM: 485 });
    expect(r.note).toMatch(/Dulwich Hill Town Centre is 485 m away/);
    expect(r.note).toMatch(/Exclusion Map/);
  });

  it("is never outside when a map didn't load", () => {
    expect(screenLmr({ site: SITE, stations: null, townCentres: [], excluded: false }).state).toBe("unread");
    expect(screenLmr({ site: SITE, stations: [], townCentres: null, excluded: false }).state).toBe("unread");
  });
});
