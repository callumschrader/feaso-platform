import { describe, expect, it } from "vitest";
import type { FetchFn } from "../planning/arcgis.ts";
import { lotIdString, locateSale, nearForm, parentAddress, pickMatch, placementSummary, ringCentre } from "./locate.ts";
import { propertyKey, relation } from "./dedupe.ts";

const at = (address: string, lng = 151.13, lat = -33.92) => ({ address, label: address, point: { lng, lat } });
const features = (...addresses: string[]) => JSON.stringify({ features: addresses.map((a, i) => ({ attributes: { address: a }, geometry: { x: 151.13 + i / 1000, y: -33.92 } })) });

/** Answers each request in turn: a body, or "timeout" (waits for the abort) / "500". */
function register(...answers: string[]): FetchFn & { calls: number } {
  let i = 0;
  const fn = (async (_url: string, init?: { signal?: AbortSignal }) => {
    fn.calls++;
    const a = answers[Math.min(i++, answers.length - 1)];
    if (a === "timeout") {
      await new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    }
    if (a === "500") return { ok: false, status: 500, text: async () => "" };
    return { ok: true, status: 200, text: async () => a };
  }) as FetchFn & { calls: number };
  fn.calls = 0;
  return fn;
}

describe("nearForm", () => {
  it("spells out every street type, drops punctuation and joins a lettered number", () => {
    expect(nearForm("37 B Earlwood Ave., Earlwood")).toBe("37B EARLWOOD AVENUE EARLWOOD");
    expect(nearForm("10 ST JOHNS RD EARLWOOD")).toBe("10 STREET JOHNS ROAD EARLWOOD");
    expect(nearForm("10 St Johns Road Earlwood")).toBe(nearForm("10 ST JOHNS RD EARLWOOD"));
  });

  it("keeps street names that are also street types, so Grove Street and Grove Avenue differ", () => {
    expect(nearForm("44 GROVE STREET EARLWOOD")).not.toBe(nearForm("44 GROVE AVENUE EARLWOOD"));
  });
});

describe("pickMatch", () => {
  it("takes the exact match first", () => {
    expect(pickMatch("37B EARLWOOD AVENUE EARLWOOD", [at("37 EARLWOOD AVENUE EARLWOOD"), at("37B EARLWOOD AVENUE EARLWOOD")])).toMatchObject({ why: "exact", placed: { official: "37B EARLWOOD AVENUE EARLWOOD" } });
  });

  it("accepts a single near match", () => {
    expect(pickMatch("10 ST JOHNS ROAD EARLWOOD", [at("10 ST JOHNS RD EARLWOOD")])).toMatchObject({ why: "near", placed: { official: "10 ST JOHNS RD EARLWOOD" } });
  });

  it("never accepts a merely similar address, even when it's the only candidate", () => {
    expect(pickMatch("37B EARLWOOD AVENUE EARLWOOD", [at("37 EARLWOOD AVENUE EARLWOOD")])).toEqual({ placed: null, why: "no match", basis: null });
    expect(pickMatch("44 GROVE STREET EARLWOOD", [at("44 GROVE AVENUE EARLWOOD")])).toEqual({ placed: null, why: "no match", basis: null });
    expect(pickMatch("1 X STREET EARLWOOD", [])).toEqual({ placed: null, why: "no match", basis: null });
  });

  it("places nothing when two candidates are equally near", () => {
    expect(pickMatch("10 ST JOHNS ROAD EARLWOOD", [at("10 ST JOHNS RD EARLWOOD"), at("10 ST. JOHNS RD EARLWOOD", 151.2)])).toEqual({ placed: null, why: "several matches", basis: null });
  });
});

describe("locateSale", () => {
  it("places a sale found on the register", async () => {
    const r = await locateSale(register(features("37B EARLWOOD AVENUE EARLWOOD")), "37B Earlwood Avenue, Earlwood");
    expect(r).toEqual({ why: "exact", basis: "address", placed: { official: "37B EARLWOOD AVENUE EARLWOOD", point: { lng: 151.13, lat: -33.92 } } });
  });

  it("retries once after a timeout and places the sale", async () => {
    const fetch = register("timeout", features("5 KAROOL AVENUE EARLWOOD"));
    expect(await locateSale(fetch, "5 Karool Avenue, Earlwood", { timeoutMs: 20, backoffMs: 1 })).toMatchObject({ why: "exact" });
    expect(fetch.calls).toBe(2);
  });

  it("says why when the register keeps failing", async () => {
    const slow = register("timeout");
    expect(await locateSale(slow, "5 Karool Avenue, Earlwood", { timeoutMs: 20, backoffMs: 1 })).toEqual({ placed: null, why: "timeout", basis: null });
    expect(slow.calls).toBe(2);
    expect(await locateSale(register("500"), "5 Karool Avenue, Earlwood", { backoffMs: 1 })).toEqual({ placed: null, why: "error", basis: null });
  });

  it("drops a listing description before searching", async () => {
    expect(await locateSale(register(features("4A FLEET AVENUE EARLWOOD")), "4A Fleet Ave, Earlwood – as-new duplex, 323 m² land")).toMatchObject({ why: "exact" });
  });
});

describe("lettered addresses and Lot/DP (part 3)", () => {
  const lot = JSON.stringify({ features: [{ attributes: { lotidstring: "2//DP1300001" }, geometry: { rings: [[[151.1, -33.9], [151.102, -33.9], [151.102, -33.902], [151.1, -33.902], [151.1, -33.9]]] } }] });
  const none = JSON.stringify({ features: [] });

  it("parentAddress drops the letter of a lettered number only", () => {
    expect(parentAddress("37B Earlwood Ave, Earlwood")).toBe("37 Earlwood Ave, Earlwood");
    expect(parentAddress("37 B Earlwood Ave, Earlwood")).toBe("37 Earlwood Ave, Earlwood");
    expect(parentAddress("37 Bayview Ave, Earlwood")).toBeNull();
    expect(parentAddress("2/37 Bayview Ave")).toBeNull();
    expect(parentAddress("37 Earlwood Ave")).toBeNull();
  });

  it("lotIdString reads Lot/DP and Lot/Section/DP; ringCentre finds the middle", () => {
    expect(lotIdString("Lot 2 DP 1300001")).toBe("2//DP1300001");
    expect(lotIdString("lot 1, sec 2, dp 1234")).toBe("1/2/DP1234");
    expect(lotIdString("Lot 2")).toBeNull();
    expect(lotIdString("Lot 1 DP 1'; drop")).toBeNull();
    expect(ringCentre([[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]])).toEqual({ lng: 1, lat: 1 });
    expect(ringCentre(undefined)).toBeNull();
  });

  it("a new 37B not on the register is measured from 37, with no official address", async () => {
    const fetch = register(features("37A EARLWOOD AVENUE EARLWOOD"), features("37 EARLWOOD AVENUE EARLWOOD"));
    const r = await locateSale(fetch, "37B Earlwood Ave, Earlwood", { backoffMs: 1 });
    expect(r).toEqual({ why: "parent lot", basis: "parent_lot", placed: { official: null, point: { lng: 151.13, lat: -33.92 } } });
  });

  it("then the Lot/DP's centre, when the parent isn't found either", async () => {
    const r = await locateSale(register(none, none, lot), "37B Earlwood Ave, Earlwood", { backoffMs: 1, lotDp: "Lot 2 DP 1300001" });
    expect(r).toMatchObject({ why: "lot", basis: "lot", placed: { official: null } });
    expect(r.placed!.point.lng).toBeCloseTo(151.101, 6);
    expect(r.placed!.point.lat).toBeCloseTo(-33.901, 6);
  });

  it("nothing found anywhere says why from the address itself", async () => {
    expect(await locateSale(register(none), "37B Earlwood Ave, Earlwood", { backoffMs: 1 })).toEqual({ placed: null, why: "no match", basis: null });
  });

  it("37A and 37B placed on the parent lot are still two properties (the key keeps the letter)", async () => {
    const a = await locateSale(register(none, features("37 EARLWOOD AVENUE EARLWOOD")), "37A Earlwood Ave, Earlwood", { backoffMs: 1 });
    const b = await locateSale(register(none, features("37 EARLWOOD AVENUE EARLWOOD")), "37B Earlwood Ave, Earlwood", { backoffMs: 1 });
    const ka = propertyKey("37A Earlwood Ave, Earlwood", a.placed?.official);
    const kb = propertyKey("37B Earlwood Ave, Earlwood", b.placed?.official);
    expect([ka, kb]).toEqual(["37A EARLWOOD AVENUE EARLWOOD", "37B EARLWOOD AVENUE EARLWOOD"]);
    expect(relation({ key: ka, date: "2026-09-25", price: 2582500 }, { key: kb, date: "2026-09-25", price: 2582500 })).toBeNull();
  });
});

describe("placementSummary", () => {
  it("counts the sales placed and lists the others with why", () => {
    const placed = { placed: { point: { lng: 1, lat: 1 }, official: "A" }, why: "exact" as const, basis: "address" as const };
    const parent = { placed: { point: { lng: 1, lat: 1 }, official: null }, why: "parent lot" as const, basis: "parent_lot" as const };
    expect(placementSummary([{ address: "1 A St", located: placed }, { address: "2 B St", located: { placed: null, why: "timeout", basis: null } }, { address: "37B C St", located: parent }])).toEqual({
      placed: 2,
      of: 3,
      misses: [{ address: "2 B St", why: "timeout" }],
      approx: [{ address: "37B C St", why: "parent lot" }],
    });
  });
});
