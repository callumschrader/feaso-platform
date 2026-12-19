import { describe, expect, it } from "vitest";
import type { Frontage } from "../planning/boundaries";
import { majorRoadAt, siteRoads } from "./major-roads";
import { packById } from "./packs";

const cb = packById("CB-Area2")!;
const f = (road: string, role: Frontage["role"]): Frontage => ({ road, role, lengthM: 10, lane: false, majorRoad: false, a: [0, 0], b: [1, 1] });
const at = (fs: Frontage[], address: string | null = null) => majorRoadAt(cb, siteRoads({ frontages: fs }, address));

describe("majorRoadAt", () => {
  it("44 Bayview Ave and 24C Wardell Rd: 9 m, and the section to confirm", () => {
    expect(at([f("BAYVIEW AVE", "primary")])).toMatchObject({ road: "Bayview Ave", setback: 9, front: true, text: expect.stringMatching(/9 m front setback .*Confirm the street section\.$/) });
    expect(at([f("RIVERVIEW RD", "corner"), f("WARDELL RD", "primary")])).toMatchObject({ road: "Wardell Rd", front: true });
  });
  it("says which stretch the list covers", () => {
    expect(at([f("HOMER ST", "primary")])!.text).toContain("the list covers Bexley Rd to the Cooks River only");
  });
  it("a side or rear street is noted but doesn't change the front setback", () => {
    expect(at([f("PRINCE EDWARD AVE", "primary"), f("HOMER ST", "corner")])).toMatchObject({ road: "Homer St", front: false });
  });
  it("matches whole names only, and ignores minor boundaries", () => {
    expect(at([f("PRINCE EDWARD AVE", "primary")])).toBeNull();
    expect(at([f("KING LANE", "primary")])).toBeNull();
    expect(at([f("OTHER ST", "primary"), f("KING ST", "minor")])).toBeNull();
    expect(at([f("NEW CANTERBURY RD", "primary")])!.road).toBe("New Canterbury Rd");
  });
  it("falls back to the address only when there's no frontage", () => {
    expect(at([], "24C WARDELL ROAD EARLWOOD")).toMatchObject({ road: "Wardell Rd", front: true });
    expect(at([], "5 Waterloo St, King Street Wharf")).toBeNull();
    expect(at([f("OTHER ST", "primary")], "24C WARDELL ROAD EARLWOOD")).toBeNull();
    expect(at([], null)).toBeNull();
  });
  it("councils with no list never match", () => {
    expect(majorRoadAt(packById("RANDWICK")!, siteRoads(null, "1 King St"))).toBeNull();
  });
});
