import { describe, expect, it } from "vitest";
import type { FetchFn } from "../planning/arcgis.ts";
import { councilSuburbs, nearbySuburbs, rankSuburbs, suburbAt, suburbName, suburbQueryUrl } from "./suburbs.ts";

const SITE = { lng: 151.1253, lat: -33.9236 };
const f = (name: string, x: number, y: number) => ({ attributes: { suburbname: name }, centroid: { x, y } });
// Recorded from the NSW suburb layer near Earlwood (19 Dec 2026), shortened.
const FEATURES = [
  f("HURLSTONE PARK", 151.12893, -33.91018),
  f("ASHBURY", 151.11882, -33.90028),
  f("CLEMTON PARK", 151.10391, -33.92606),
  f("EARLWOOD", 151.12739, -33.92468),
  f("BARDWELL PARK", 151.12542, -33.93471),
  f("CANTERBURY", 151.11606, -33.91236),
  f("BARDWELL VALLEY", 151.13146, -33.9375),
  f("TURRELLA", 151.14222, -33.93025),
  f("MARRICKVILLE", 151.15546, -33.91116),
];

describe("rankSuburbs", () => {
  it("names the site's suburb from its address and lists six others, nearest first", () => {
    expect(rankSuburbs(FEATURES, SITE, "43 PRINCE EDWARD AVENUE EARLWOOD")).toEqual({
      own: "Earlwood",
      nearby: ["Bardwell Park", "Canterbury", "Hurlstone Park", "Bardwell Valley", "Turrella", "Clemton Park"],
    });
  });

  it("prefers the longer name an address ends with (Bardwell Park, not Park)", () => {
    expect(rankSuburbs([f("PARK", 151.2, -33.9), f("BARDWELL PARK", 151.3, -33.9)], SITE, "1 X STREET BARDWELL PARK").own).toBe("Bardwell Park");
  });

  it("without a matched address the nearest centre is the site's suburb; repeats and bad rows are dropped", () => {
    expect(rankSuburbs([f("EARLWOOD", 151.1274, -33.9247), f("EARLWOOD", 151.1274, -33.9247), { attributes: {} }], SITE, null)).toEqual({ own: "Earlwood", nearby: [] });
  });

  it("suburbName title-cases", () => {
    expect(suburbName("BEXLEY NORTH")).toBe("Bexley North");
  });
});

describe("nearbySuburbs", () => {
  it("queries the suburb layer around the site with centres", async () => {
    const urls: string[] = [];
    const fetchFn: FetchFn = async (url) => {
      urls.push(url);
      return { ok: true, status: 200, text: async () => JSON.stringify({ features: FEATURES }) };
    };
    expect((await nearbySuburbs(fetchFn, SITE, "43 PRINCE EDWARD AVENUE EARLWOOD")).own).toBe("Earlwood");
    expect(urls[0]).toBe(suburbQueryUrl(SITE));
    expect(urls[0]).toContain("returnCentroid=true");
    expect(urls[0]).toContain("distance=2500");
  });

  it("gives none when the service fails", async () => {
    const fetchFn: FetchFn = async () => ({ ok: false, status: 500, text: async () => "" });
    expect(await nearbySuburbs(fetchFn, SITE, null)).toEqual({ own: null, nearby: [] });
  });
});

describe("councilSuburbs (D5c)", () => {
  const square = [[[151, -34], [151.1, -34], [151.1, -33.9], [151, -33.9], [151, -34]]];
  const reply = (features: unknown[]) => new Response(JSON.stringify({ features }), { headers: { "content-type": "application/json" } });
  const fetchFn = (lga: unknown[]): FetchFn => async (url) => (String(url).includes("/8/query") ? reply(lga) : reply([f("PORT EASTON", 151.05, -33.95), f("BORDER", 151.2, -33.95), f("EASTON", 151.02, -33.98)]));
  const MADEUP = { attributes: { lganame: "MADEUP" }, geometry: { rings: square } };
  it("those centred inside the council, and those beside it", async () => {
    expect(await councilSuburbs(fetchFn([MADEUP]), "Madeup City Council, Area 2")).toEqual({ inside: ["Easton", "Port Easton"], near: ["Border"] });
    // The exact name wins over one that only contains it.
    expect(await councilSuburbs(fetchFn([{ ...MADEUP, attributes: { lganame: "NEW MADEUP" }, geometry: { rings: [] } }, MADEUP]), "Madeup")).toMatchObject({ near: ["Border"] });
  });
  it("none when the council isn't found or the layer doesn't answer", async () => {
    expect(await councilSuburbs(fetchFn([]), "Madeup")).toBeNull();
    expect(await councilSuburbs(async () => new Response("no", { status: 400 }), "Madeup")).toBeNull();
    expect(await councilSuburbs(fetchFn([MADEUP]), "City Council")).toBeNull();
  });
});

it("a suburb service that doesn't answer is tried twice, briefly, so it can't hold up a lookup", async () => {
  let tries = 0;
  const from = performance.now();
  expect(await suburbAt(async () => (tries++, new Response("no", { status: 502 })), { lat: -33.9, lng: 151.2 })).toBeNull();
  expect(tries).toBe(2);
  expect(performance.now() - from).toBeLessThan(2000);
});
