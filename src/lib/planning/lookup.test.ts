import { describe, expect, it } from "vitest";
import { lotDpText, lookUpPlanning, searchAddresses } from "./lookup";
import { replayFetch } from "./test-fetch";

const fast = { backoffMs: 0, attempts: 2 };
const now = new Date("2026-12-07T10:00:00Z");

describe("lookUpPlanning (recorded responses)", () => {
  it("finds the address, lot, property area and every layer for Earlwood", async () => {
    const r = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now, ...fast });
    expect(r.address).toMatchObject({ status: "found", matched: "43 PRINCE EDWARD AVENUE EARLWOOD" });
    expect(r.address.point!.lat).toBeCloseTo(-33.9178, 3);
    expect(r.lot).toMatchObject({ status: "found", lotDp: "Lot 15 DP 13843" });
    expect(r.property).toMatchObject({ status: "found", propid: 1435382, lotCount: 1 });
    expect(r.property!.areaM2).toBeGreaterThan(600);
    expect(r.property!.areaM2).toBeLessThan(640);
    expect(r.layers).toHaveLength(20); // 6 for the Housing SEPP s 164 exclusions (D3)
    expect(r.layers.every((l) => l.status !== "failed")).toBe(true);
    expect(r.checkedAt).toBe("2026-12-07T10:00:00.000Z");
    expect(r.attribution.join(" ")).toMatch(/CC BY 4\.0/);
  });

  it("records a layer that keeps failing as failed and keeps the others", async () => {
    const fetchFn = replayFetch(["earlwood"], { "EPI_Primary_Planning_Layers/MapServer/5/": () => ({ status: 502, body: "<html>" }) });
    const r = await lookUpPlanning(fetchFn, "43 Prince Edward Ave, Earlwood", { now, ...fast });
    const height = r.layers.find((l) => l.key === "height")!;
    expect(height.status).toBe("failed");
    expect(height.error).toBe("HTTP 502");
    expect(r.layers.filter((l) => l.status === "failed")).toHaveLength(1);
    expect(r.layers.find((l) => l.key === "zoning")!.status).toBe("found");
  });

  it("stops after the address when it can't be found", async () => {
    const fetchFn = replayFetch([], { "Geocoded_Addressing": () => ({ status: 200, body: JSON.stringify({ features: [] }) }) });
    const r = await lookUpPlanning(fetchFn, "1 Nowhere St", { now, ...fast });
    expect(r.address.status).toBe("not found");
    expect(r.layers).toEqual([]);
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("asks for a choice when several addresses match", async () => {
    const pt = (address: string) => ({ attributes: { address }, geometry: { x: 151, y: -33 } });
    const fetchFn = replayFetch([], {
      "Geocoded_Addressing": () => ({ status: 200, body: JSON.stringify({ features: [pt("10 CARY STREET MARRICKVILLE"), pt("10 CARY STREET TOUKLEY")] }) }),
    });
    const r = await lookUpPlanning(fetchFn, "10 Cary St", { now, ...fast });
    expect(r.address.status).toBe("not found");
    expect(r.address.candidates).toEqual(["10 Cary Street Marrickville", "10 Cary Street Toukley"]);
  });
});

describe("searchAddresses", () => {
  it("returns readable suggestions without duplicates", async () => {
    const pt = (address: string) => ({ attributes: { address }, geometry: { x: 151, y: -33 } });
    const fetchFn = replayFetch([], {
      "Geocoded_Addressing": () => ({ status: 200, body: JSON.stringify({ features: [pt("43 PRINCE EDWARD AVENUE EARLWOOD"), pt("43 PRINCE EDWARD AVENUE EARLWOOD")] }) }),
    });
    const m = await searchAddresses(fetchFn, "43 prince edward ave", 8, fast);
    expect(m).toEqual([{ address: "43 PRINCE EDWARD AVENUE EARLWOOD", label: "43 Prince Edward Avenue Earlwood", point: { lng: 151, lat: -33 } }]);
    expect(new URL(fetchFn.calls[0]).searchParams.get("where")).toBe("address LIKE '43 PRINCE EDWARD AVENUE%'");
  });
});

describe("lotDpText", () => {
  it("formats lot, section and plan", () => {
    expect(lotDpText({ lotnumber: "15", planlabel: "DP13843" })).toBe("Lot 15 DP 13843");
    expect(lotDpText({ lotnumber: "1", sectionnumber: "2", planlabel: "DP1234" })).toBe("Lot 1 Sec 2 DP 1234");
    expect(lotDpText({ lotnumber: null, planlabel: "DP1" })).toBeNull();
  });
});
