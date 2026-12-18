import { describe, expect, it } from "vitest";
import { backfillPatch } from "./backfill-distances.ts";

const SITE = { lat: -33.92, lng: 151.13 };
const at = { lng: 151.1305, lat: -33.9205 };

describe("backfillPatch", () => {
  it("own address: distance, basis and the register's key when it differs", () => {
    const p = backfillPatch({ address: "37B Earlwood Ave, Earlwood", address_key: "37B EARLWOOD AVE EARLWOOD" }, { placed: { point: at, official: "37B EARLWOOD AVENUE EARLWOOD" }, why: "exact", basis: "address" }, SITE);
    expect(p).toEqual({ distance_m: expect.any(Number), distance_basis: "address", address_key: "37B EARLWOOD AVENUE EARLWOOD" });
    expect(p!.distance_m).toBeGreaterThan(60);
    expect(p!.distance_m).toBeLessThan(90);
  });

  it("the key isn't rewritten when it's already the register's", () => {
    const p = backfillPatch({ address: "5 Karool Ave", address_key: "5 KAROOL AVENUE EARLWOOD" }, { placed: { point: at, official: "5 KAROOL AVENUE EARLWOOD" }, why: "exact", basis: "address" }, SITE);
    expect(p).not.toHaveProperty("address_key");
  });

  it("parent lot: distance and basis only (the key keeps the letter)", () => {
    const p = backfillPatch({ address: "37B Earlwood Ave", address_key: "37B EARLWOOD AVENUE EARLWOOD" }, { placed: { point: at, official: null }, why: "parent lot", basis: "parent_lot" }, SITE);
    expect(p).toEqual({ distance_m: expect.any(Number), distance_basis: "parent_lot" });
  });

  it("nothing when not placed or the site has no point", () => {
    expect(backfillPatch({ address: "x", address_key: null }, { placed: null, why: "no match", basis: null }, SITE)).toBeNull();
    expect(backfillPatch({ address: "x", address_key: null }, { placed: { point: at, official: "X" }, why: "exact", basis: "address" }, null)).toBeNull();
  });
});
