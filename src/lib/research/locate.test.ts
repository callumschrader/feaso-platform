import { describe, expect, it } from "vitest";
import type { FetchFn } from "../planning/arcgis.ts";
import { locateSale, nearForm, pickMatch, placementSummary } from "./locate.ts";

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
    expect(pickMatch("37B EARLWOOD AVENUE EARLWOOD", [at("37 EARLWOOD AVENUE EARLWOOD")])).toEqual({ placed: null, why: "no match" });
    expect(pickMatch("44 GROVE STREET EARLWOOD", [at("44 GROVE AVENUE EARLWOOD")])).toEqual({ placed: null, why: "no match" });
    expect(pickMatch("1 X STREET EARLWOOD", [])).toEqual({ placed: null, why: "no match" });
  });

  it("places nothing when two candidates are equally near", () => {
    expect(pickMatch("10 ST JOHNS ROAD EARLWOOD", [at("10 ST JOHNS RD EARLWOOD"), at("10 ST. JOHNS RD EARLWOOD", 151.2)])).toEqual({ placed: null, why: "several matches" });
  });
});

describe("locateSale", () => {
  it("places a sale found on the register", async () => {
    const r = await locateSale(register(features("37B EARLWOOD AVENUE EARLWOOD")), "37B Earlwood Avenue, Earlwood");
    expect(r).toEqual({ why: "exact", placed: { official: "37B EARLWOOD AVENUE EARLWOOD", point: { lng: 151.13, lat: -33.92 } } });
  });

  it("retries once after a timeout and places the sale", async () => {
    const fetch = register("timeout", features("5 KAROOL AVENUE EARLWOOD"));
    expect(await locateSale(fetch, "5 Karool Avenue, Earlwood", { timeoutMs: 20, backoffMs: 1 })).toMatchObject({ why: "exact" });
    expect(fetch.calls).toBe(2);
  });

  it("says why when the register keeps failing", async () => {
    const slow = register("timeout");
    expect(await locateSale(slow, "5 Karool Avenue, Earlwood", { timeoutMs: 20, backoffMs: 1 })).toEqual({ placed: null, why: "timeout" });
    expect(slow.calls).toBe(2);
    expect(await locateSale(register("500"), "5 Karool Avenue, Earlwood", { backoffMs: 1 })).toEqual({ placed: null, why: "error" });
  });

  it("drops a listing description before searching", async () => {
    expect(await locateSale(register(features("4A FLEET AVENUE EARLWOOD")), "4A Fleet Ave, Earlwood – as-new duplex, 323 m² land")).toMatchObject({ why: "exact" });
  });
});

describe("placementSummary", () => {
  it("counts the sales placed and lists the others with why", () => {
    const placed = { placed: { point: { lng: 1, lat: 1 }, official: "A" }, why: "exact" as const };
    expect(placementSummary([{ address: "1 A St", located: placed }, { address: "2 B St", located: { placed: null, why: "timeout" } }])).toEqual({ placed: 1, of: 2, misses: [{ address: "2 B St", why: "timeout" }] });
  });
});
