import { describe, expect, it } from "vitest";
import { analyseBoundaries, roadKey, type NeighbourLot, type RoadCorridor, type RoadLine } from "./boundaries";
import { lookUpPlanning } from "./lookup";
import type { Pt } from "./plane";
import { replayFetch, type FixtureName } from "./test-fetch";

const opts = { now: new Date("2026-12-12T10:00:00Z"), backoffMs: 0, attempts: 1 };
const lookup = (name: FixtureName, address: string) => lookUpPlanning(replayFetch([name]), address, opts);

describe("analyseBoundaries on recorded cadastre geometry", () => {
  it("43 Prince Edward Ave: 624 m², one 14.02 m frontage; the 3.97 m rear step is a neighbour, not a corner", async () => {
    const r = await lookup("earlwood", "43 Prince Edward Ave, Earlwood");
    expect(r.schema).toBe(2);
    expect(r.property).toMatchObject({ status: "found", areaM2: 624 });
    const a = r.site!.analysis!;
    expect(a.siteType).toBe("mid_block");
    expect(a.frontages).toEqual([expect.objectContaining({ road: "PRINCE EDWARD AVE", lengthM: 14.02, role: "primary", lane: false, majorRoad: false })]);
    expect(a.boundaries.map((b) => [b.kind, b.lengthM])).toEqual([
      ["road", 14.02],
      ["lot", 41.19],
      ["lot", 3.97],
      ["lot", 13.41],
      ["lot", 39.74],
    ]);
    expect(a.boundaries[2].neighbour).toBe("Lot 51 DP 12239");
    expect(a.widths.find((w) => w.setbackM === 4.5)?.widthM).toBe(14.45);
    expect(a.widths.find((w) => w.setbackM === 6)?.widthM).toBe(14.6);
    expect(a.notes).toEqual([]);
  });

  it("76 Minnamorra Ave: 677 m², 17.37 m, mid-block", async () => {
    const r = await lookup("minnamorra", "76 Minnamorra Ave, Earlwood");
    // The property layer returns the same property three times: still one property.
    expect(r.property).toMatchObject({ status: "found", areaM2: 677 });
    expect(r.site!.analysis).toMatchObject({ siteType: "mid_block", frontages: [expect.objectContaining({ road: "MINNAMORRA AVE", lengthM: 17.37 })] });
  });

  it("59 Neville St: 540 m² on the cadastre, Neville St in front (from the address), Essex St at the rear", async () => {
    const r = await lookup("neville", "59 Neville St, Marrickville");
    expect(r.property?.areaM2).toBe(540);
    const a = r.site!.analysis!;
    expect(a.siteType).toBe("rear_road");
    expect(a.frontages.map((f) => [f.road, f.lengthM, f.role, f.lane])).toEqual(
      expect.arrayContaining([
        ["NEVILLE ST", 11.41, "primary", false],
        ["ESSEX ST", 11.24, "rear", false],
      ]),
    );
  });

  it("44 Bayview Ave: since subdivided, the address point is on the 397 m² lot", async () => {
    const r = await lookup("bayview", "44 Bayview Ave, Earlwood");
    expect(r.property?.areaM2).toBe(397);
    expect(r.site!.analysis).toMatchObject({ siteType: "mid_block", frontages: [expect.objectContaining({ road: "BAYVIEW AVE", lengthM: 7.71 })] });
  });
});

// Synthetic: a 15 × 40 m lot at the origin, street along y = 0 (south), drawn clockwise.
const LOT: Pt[] = [[0, 0], [0, 40], [15, 40], [15, 0], [0, 0]];
const box = (x0: number, y0: number, x1: number, y1: number): Pt[][] => [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]];
const southRoad: RoadCorridor = { name: "SMITH ST", rings: box(-100, -20, 100, 0) };
const neighbours: NeighbourLot[] = [
  { id: "Lot 1", rings: box(-15, 0, 0, 40) },
  { id: "Lot 3", rings: box(15, 0, 30, 40) },
  { id: "Lot 9", rings: box(0, 40, 15, 80) },
];
const line = (name: string, hierarchy: number, from: Pt, to: Pt): RoadLine => ({ name, hierarchy, paths: [[from, to]] });

describe("analyseBoundaries rules", () => {
  it("a lane behind the lot gives rear-lane access", () => {
    const lane: RoadCorridor = { name: "SMITH LANE", rings: box(-100, 40, 100, 46) };
    const a = analyseBoundaries({ ring: LOT, neighbours: neighbours.slice(0, 2), corridors: [southRoad, lane], roads: [line("SMITH LANE", 7, [-100, 43], [100, 43])], address: "5 SMITH STREET TOWN" });
    expect(a.siteType).toBe("rear_lane");
    expect(a.frontages.find((f) => f.road === "SMITH LANE")).toMatchObject({ role: "rear", lane: true, lengthM: 15 });
  });

  it("a road along the side makes a corner; the address picks the street", () => {
    const side: RoadCorridor = { name: "JONES RD", rings: box(15, -20, 30, 100) };
    const a = analyseBoundaries({ ring: LOT, neighbours: [neighbours[0], neighbours[2]], corridors: [southRoad, side], roads: [line("JONES ROAD", 3, [22, -20], [22, 100])], address: "5 SMITH STREET TOWN" });
    expect(a.siteType).toBe("corner");
    expect(a.frontages.find((f) => f.role === "primary")?.road).toBe("SMITH ST");
    expect(a.frontages.find((f) => f.road === "JONES RD")).toMatchObject({ role: "corner", majorRoad: true });
  });

  it("a road boundary under 3 m doesn't make a corner", () => {
    // A 2 m splay at the north-east corner touching a side road.
    const ring: Pt[] = [[0, 0], [0, 40], [13, 40], [15, 38], [15, 0], [0, 0]];
    const splay: RoadCorridor = { name: "JONES RD", rings: [[[13.5, 40.5], [16, 40.5], [16, 38.5], [15.5, 38.5], [13.5, 40.5]]] };
    const a = analyseBoundaries({ ring, neighbours, corridors: [southRoad, splay], roads: [], address: "5 SMITH STREET" });
    expect(a.siteType).toBe("mid_block");
    expect(a.frontages.find((f) => f.road === "JONES RD")?.role).toBe("minor");
    expect(a.notes.join(" ")).toMatch(/too short to count as a frontage/);
  });

  it("without the street in the address, takes the longest road boundary and says so", () => {
    const a = analyseBoundaries({ ring: LOT, neighbours, corridors: [southRoad], roads: [], address: null });
    expect(a.frontages[0].role).toBe("primary");
    expect(a.notes.join(" ")).toMatch(/Confirm which side is the street/);
  });

  it("no road at all: no_road, and land that is neither a lot nor a road is noted", () => {
    const a = analyseBoundaries({ ring: LOT, neighbours, corridors: [], roads: [], address: "5 SMITH STREET" });
    expect(a.siteType).toBe("no_road");
    expect(a.frontages).toEqual([]);
    expect(a.widths.every((w) => w.widthM === null)).toBe(true);
    expect(a.notes.join(" ")).toMatch(/neither a lot nor a road/);
  });
});

describe("roadKey", () => {
  it("spells out suffixes", () => {
    expect(roadKey("Prince Edward Ave")).toBe("PRINCE EDWARD AVENUE");
    expect(roadKey("ESSEX ST")).toBe("ESSEX STREET");
    expect(roadKey("Smith La")).toBe("SMITH LANE");
  });
});
