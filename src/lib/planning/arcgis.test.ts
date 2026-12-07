import { describe, expect, it } from "vitest";
import { pointQueryUrl, queryFeatures, ServiceError, whereQueryUrl, type FetchFn } from "./arcgis";

const seq = (answers: ({ status: number; body: string } | Error)[]): FetchFn & { n: number } => {
  const fn = (async () => {
    const a = answers[Math.min(fn.n++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return { ok: a.status < 300, status: a.status, text: async () => a.body };
  }) as unknown as FetchFn & { n: number };
  fn.n = 0;
  return fn;
};
const fast = { backoffMs: 0 };

describe("query URLs", () => {
  it("builds a WGS84 point query, optionally with a search distance", () => {
    const u = new URL(pointQueryUrl("https://x/MapServer/2", { lng: 151.1, lat: -33.9 }, "A,B", { distanceM: 800 }));
    expect(u.pathname).toBe("/MapServer/2/query");
    expect(JSON.parse(u.searchParams.get("geometry")!)).toEqual({ x: 151.1, y: -33.9, spatialReference: { wkid: 4326 } });
    expect(u.searchParams.get("distance")).toBe("800");
    expect(u.searchParams.get("outFields")).toBe("A,B");
    expect(u.searchParams.get("returnGeometry")).toBe("false");
  });
  it("builds an attribute query", () => {
    const u = new URL(whereQueryUrl("https://x/FeatureServer/1", "address LIKE 'A%'", "address", { limit: 8, returnGeometry: true }));
    expect(u.searchParams.get("where")).toBe("address LIKE 'A%'");
    expect(u.searchParams.get("resultRecordCount")).toBe("8");
  });
});

describe("queryFeatures", () => {
  it("returns the features", async () => {
    const f = seq([{ status: 200, body: JSON.stringify({ features: [{ attributes: { A: 1 } }] }) }]);
    expect(await queryFeatures(f, "u", fast)).toEqual([{ attributes: { A: 1 } }]);
  });
  it("retries the gateway's 502 page, an ArcGIS error and a network error", async () => {
    const f = seq([
      { status: 502, body: "<html>502</html>" },
      { status: 200, body: JSON.stringify({ error: { code: 500 } }) },
      new Error("socket"),
      { status: 200, body: JSON.stringify({ features: [] }) },
    ]);
    expect(await queryFeatures(f, "u", fast)).toEqual([]);
    expect(f.n).toBe(4);
  });
  it("gives up after the last attempt", async () => {
    const f = seq([{ status: 200, body: "<html>" }]);
    await expect(queryFeatures(f, "u", { ...fast, attempts: 2 })).rejects.toThrow(ServiceError);
    expect(f.n).toBe(2);
  });
});
