import { describe, expect, it } from "vitest";
import { FINDING_STATE_TEXT, mapFindings, type Finding } from "./findings";
import { interpret, type LayerResult } from "./interpret";
import { lookUpPlanning } from "./lookup";
import { replayFetch, type FixtureName } from "./test-fetch";

const opts = { now: new Date("2026-12-07T10:00:00Z"), backoffMs: 0, attempts: 1 };
async function findings(name: FixtureName, address: string, override?: Parameters<typeof replayFetch>[1]) {
  const r = await lookUpPlanning(replayFetch([name], override), address, opts);
  return mapFindings(r, interpret(r.layers, "2026-12-07", r.lmr?.screen ?? null));
}
const row = (f: Finding[], field: string) => f.find((x) => x.field === field)!;

describe("mapFindings", () => {
  it("states the four labels exactly", () => {
    expect(FINDING_STATE_TEXT).toEqual({
      found: "Found on map",
      clear: "Not affected per map (confirm via s10.7)",
      unmapped: "Not on the map — check the LEP/DCP or council",
      unread: "Couldn't check — the map didn't load. Look up again.",
    });
  });

  it("Earlwood: every control and hazard has one row; FSR is not on the map, never clear", async () => {
    const f = await findings("earlwood", "43 Prince Edward Ave, Earlwood");
    expect(f.map((x) => x.field)).toEqual([
      "zone", "council", "maxFSR", "maxHt", "minSub", "lotDp", "siteArea",
      "localProvisions", "frontage", "siteType", "widthAtBuildingLine", "lmr",
      "check:Heritage item or conservation area", "check:Flood planning area", "check:Bushfire prone land",
      "check:Aircraft noise (ANEF 20+) – acoustic report", "check:Acid sulfate soils", "check:Slope, fill or geotech issues",
      "coastalEnvironment", "coastalUse",
    ]);
    expect(row(f, "zone")).toMatchObject({ state: "found", value: "R2 Low Density Residential" });
    expect(row(f, "maxHt")).toMatchObject({ state: "found", value: "8.5 m" });
    expect(row(f, "minSub")).toMatchObject({ state: "found", value: "460 m²" });
    expect(row(f, "maxFSR")).toMatchObject({ state: "unmapped", value: null, detail: expect.stringMatching(/No floor space ratio is mapped/) });
    expect(row(f, "check:Acid sulfate soils").state).toBe("found");
    expect(row(f, "check:Flood planning area")).toMatchObject({ state: "clear", detail: expect.stringMatching(/Flood Planning layer/) });
    // Controls are never "clear": only a hazard layer that was read can be.
    expect(f.filter((x) => x.group === "controls").every((x) => x.state !== "clear")).toBe(true);
  });

  it("Earlwood: Area 2, a 14.02 m frontage, mid-block; outside LMR (Hurlstone Park is near but not an LMR station)", async () => {
    const f = await findings("earlwood", "43 Prince Edward Ave, Earlwood");
    expect(row(f, "localProvisions")).toMatchObject({ state: "found", value: "Area 2" });
    expect(row(f, "frontage")).toMatchObject({ state: "found", value: "14.02 m", detail: expect.stringMatching(/^To Prince Edward Ave/) });
    expect(row(f, "siteType")).toMatchObject({ state: "found", value: "Mid-block (one street frontage)", detail: expect.stringMatching(/Confirm which side is the street/) });
    expect(row(f, "widthAtBuildingLine")).toMatchObject({ state: "found", value: "14.45 m at 4.5 m, 14.6 m at 6 m" });
    expect(row(f, "lmr")).toMatchObject({ state: "found", value: "Outside", detail: expect.stringMatching(/^Outside any low and mid-rise housing area/) });
  });

  it("59 Neville St: a road at the rear (Essex St)", async () => {
    const f = await findings("neville", "59 Neville St, Marrickville");
    expect(row(f, "frontage")).toMatchObject({ state: "found", value: "11.41 m" });
    expect(row(f, "siteType")).toMatchObject({ value: "Street frontage plus a road at the rear", detail: expect.stringMatching(/^Essex St: 11\.24 m \(at the rear\)\./) });
    expect(row(f, "localProvisions")).toMatchObject({ state: "unmapped" });
    expect(row(f, "lmr")).toMatchObject({ state: "unmapped", stateText: "Couldn't check: walking distance needed", detail: expect.stringMatching(/Petersham station \(an LMR station\) is 856 m away/) });
  });

  it("boundary queries that fail make frontage, site type and width Couldn't check; LMR too", async () => {
    const fail = () => ({ status: 502, body: "<html>" });
    const f = await findings("earlwood", "43 Prince Edward Ave, Earlwood", { "Land_Parcel_Property_Theme/FeatureServer/5/": fail, "FOI_Transport_Facilities": fail });
    for (const k of ["frontage", "siteType", "widthAtBuildingLine", "lmr"]) expect(row(f, k).state).toBe("unread");
    expect(row(f, "siteArea").state).toBe("found"); // the boundary itself still read
  });

  it("a layer that didn't load is Couldn't check, never clear (controls and hazards)", async () => {
    const fail = () => ({ status: 502, body: "<html>" });
    const f = await findings("earlwood", "43 Prince Edward Ave, Earlwood", { "Planning/Hazard/MapServer/1/": fail, "EPI_Primary_Planning_Layers/MapServer/5/": fail });
    expect(row(f, "check:Flood planning area")).toMatchObject({ state: "unread", value: null });
    expect(row(f, "maxHt")).toMatchObject({ state: "unread", value: null });
    expect(row(f, "check:Acid sulfate soils").state).toBe("found"); // the rest still read
  });

  it("several values or no lot are not on the map; a query never made is Couldn't check", () => {
    const layers: LayerResult[] = [
      { key: "height", label: "Height of Building", status: "found", features: [{ MAX_B_H_M: 8.5 }, { MAX_B_H_M: 9.5 }], url: "https://x/h" },
      { key: "flood", label: "Flood Planning", status: "not found", features: [], url: "https://x/f" },
    ];
    const f = mapFindings({ layers, lot: { status: "not found", lotDp: null, url: "https://x/l" }, property: null }, interpret(layers, "2026-12-07"));
    expect(row(f, "maxHt")).toMatchObject({ state: "unmapped", detail: expect.stringMatching(/More than one/) });
    expect(row(f, "lotDp").state).toBe("unmapped");
    expect(row(f, "siteArea").state).toBe("unread"); // property query never made
    expect(row(f, "zone").state).toBe("unread"); // layer missing
    expect(row(f, "check:Flood planning area").state).toBe("clear");
    expect(row(f, "check:Bushfire prone land").state).toBe("unread"); // never asked
    expect(f.filter((x) => x.state === "clear").map((x) => x.field)).toEqual(["check:Flood planning area"]);
  });
});
