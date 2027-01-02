import { describe, expect, it } from "vitest";
import { packById, PACKS, ruleOf } from "../rules/packs";
import type { PathwayId } from "../rules/types";
import { chapterExclusions, onLand, permissionOf, type PermissionInput } from "./permission";
import type { MapLand } from "./types";

const TODAY = "2026-12-27";
const CLEAR: MapLand = { status: "not found", classes: [] };
const on = (...classes: string[]): MapLand => ({ status: "found", classes });
const chapter = ruleOf("STATE-LMR", "excluded_land");
const LAYERS = [...new Set(chapter.chapter!.flatMap((c) => [...(c.layers ?? []).map((l) => l.layer), ...(c.within ? [c.within] : [])]))];
const clearLand = Object.fromEntries(LAYERS.map((l) => [l, CLEAR])) as Record<string, MapLand>;
const at = (o: Partial<PermissionInput> = {}): PermissionInput => ({ pack: packById("IW")!, fromMap: true, zone: "R2", form: "attached", lga: "INNER WEST", land: clearLand, ...o });
const DUAL: PathwayId = "dual_occ_torrens";
const ask = (o: Partial<PermissionInput> = {}, p: PathwayId = DUAL) => permissionOf(at(o), p, TODAY);

describe("the LEP first, then Housing SEPP s 166 (D3)", () => {
  it("every council pack × pathway × form in R2 has an answer with a clause and source, and never a confirmed guess", () => {
    for (const pack of PACKS.filter((p) => p.kind === "council"))
      for (const pathway of ["dual_occ", "dual_occ_torrens", "semi_torrens"] as const)
        for (const form of ["attached", "detached", null] as const) {
          const a = permissionOf(at({ pack, form, lga: null }), pathway, TODAY)!;
          expect([pack.id, pathway, form, a.value]).not.toContain(undefined);
          expect(a.clause && a.source).toBeTruthy();
          if (a.via === "sepp") expect([pack.id, pathway, form, a.confirmed]).toEqual([pack.id, pathway, form, false]);
        }
  });

  it("permitted by the LEP: confirmed from the pack, unconfirmed when the pack was chosen by suburb", () => {
    const pack = packById("CB-Area2")!;
    expect(ask({ pack })).toMatchObject({ value: "Permitted", via: "lep", confirmed: true, source: expect.stringContaining("Land Use Table") });
    expect(ask({ pack, fromMap: false })).toMatchObject({ value: "Permitted", confirmed: false });
  });

  it("not in the LEP's table: via s 166, unconfirmed, listing what no map answers; confirmed once checked by hand", () => {
    const a = ask()!;
    expect(a).toMatchObject({ value: "Permitted", via: "sepp", confirmed: false });
    expect(a.detail).toMatch(/^Permitted via Housing SEPP s 166 – Unconfirmed \(exclusions not all checked: /);
    expect(a.unchecked.map((u) => u.clause)).toEqual(["s 164(i)"]);
    expect(ask({ permission: { confirmed: true } })).toMatchObject({ confirmed: true, result: "pass", detail: "Permitted via Housing SEPP s 166" });
  });

  it("no pack in R2: s 166, unconfirmed; another zone: no answer", () => {
    expect(ask({ pack: null, lga: "KIAMA" })).toMatchObject({ value: "Permitted", via: "sepp", confirmed: false });
    expect(ask({ pack: null, zone: "R3" })).toBeNull();
  });

  it("an unread map or an unknown council area is listed, never clear", () => {
    const { bushfire: _, ...land } = clearLand;
    void _;
    expect(ask({ land })!.unchecked.map((u) => u.text)).toContain("bush fire prone land");
    expect(ask({ lga: null })!.unchecked.map((u) => u.why).join()).toMatch(/council area isn't known/);
  });
});

describe("the land Chapter 6 leaves out (s 164)", () => {
  const excluded = (land: Partial<Record<string, MapLand>>, lga = "INNER WEST") => chapterExclusions(chapter, { land: { ...clearLand, ...land }, lga }).applied.map((a) => a.clause);

  it("bush fire, a heritage item, coastal land and transport oriented development exclude it", () => {
    for (const layer of ["bushfire", "coastalWetlands", "littoralRainforest", "todSites"]) expect([layer, excluded({ [layer]: on("x") }).length]).toEqual([layer, 1]);
    expect(excluded({ heritage: on("Item - General") })).toEqual(["s 164(d)"]);
  });

  it("a heritage conservation area doesn't", () => {
    expect(excluded({ heritage: on("Conservation Area - General") })).toEqual([]);
  });

  it.each(["BATHURST REGIONAL", "BLUE MOUNTAINS", "HAWKESBURY", "WOLLONDILLY"])("%s is left out whole", (lga) => {
    expect(excluded({}, lga)).toContain("s 164(e)");
    expect(ask({ pack: null, lga })).toMatchObject({ value: "Check", via: null, confirmed: false, detail: expect.stringContaining("doesn't apply") });
  });

  it("aircraft noise: 25 and over, or 20 and over on a concept map", () => {
    expect([excluded({ airportNoise: on("20-25") }), excluded({ airportNoise: on("25-30") }).length, excluded({ airportNoise: on("ANEC 20-25") }).length]).toEqual([[], 1, 1]);
    expect(onLand({ layer: "airportNoise", from: 25 }, on("contour"))).toBeNull();
  });

  it("flood planning area counts only in the listed council areas; the Georges River only in Canterbury-Bankstown", () => {
    const flood = { flood: on("Flood Planning Area") };
    expect(excluded(flood, "INNER WEST")).toEqual([]);
    const listed = chapter.chapter!.find((c) => c.lgas && c.layers?.some((l) => l.layer === "flood"))!;
    expect(listed.lgas).toHaveLength(23);
    for (const lga of listed.lgas!) {
      expect([lga, excluded(flood, lga).includes(listed.clause)]).toEqual([lga, true]);
      // Land in the same council outside a flood planning area isn't excluded.
      expect([lga, excluded({}, lga).includes(listed.clause)]).toEqual([lga, false]);
    }
  });

  it("an exclusion falls back to the LEP: prohibited there is No-go, even once 'checked by hand'", () => {
    const pack = packById("RANDWICK")!;
    const a = ask({ pack, form: "detached", lga: "RANDWICK", land: { ...clearLand, bushfire: on("Vegetation Category 1") }, permission: { confirmed: true } })!;
    expect(a).toMatchObject({ value: "Prohibited", via: "lep", result: "fail", detail: expect.stringContaining("bush fire prone land") });
  });

  it("s 168 and 169 belong to the dual occupancy's low and mid-rise route only: semi-detached has none", () => {
    const lmr = packById("STATE-LMR")!;
    expect(Object.keys(lmr.pathways).sort()).toEqual(["dual_occ", "dual_occ_torrens"]);
    const rules = (p: "dual_occ" | "dual_occ_torrens") => lmr.pathways[p]!.routes.LMR!.rules;
    // Torrens subdivision only: never on one title.
    expect(rules("dual_occ_torrens")!.filter((r) => !rules("dual_occ")!.includes(r))).toEqual(["torrens_lot_min", "torrens_lot_width", "torrens_road_frontage"]);
  });
});

describe("the s10.7 certificate", () => {
  it("confirms a s 166 answer, and a 'prohibited' certificate repeats the LEP so doesn't defeat it", () => {
    expect(ask({ permission: { certificate: "Permitted" } })).toMatchObject({ value: "Permitted", confirmed: true });
    expect(ask({ permission: { certificate: "Prohibited" } })).toMatchObject({ value: "Permitted", via: "sepp", confirmed: false });
  });

  it("differs from the LEP's 'permitted': unconfirmed, and says so", () => {
    expect(ask({ pack: packById("CB-Area2")!, permission: { certificate: "Prohibited" } })).toMatchObject({ value: "Permitted", confirmed: false, differs: "The s10.7 certificate says prohibited" });
  });

  it("answers where no rule does, for dual occupancy only", () => {
    expect(ask({ pack: null, zone: "R3", permission: { certificate: "Permitted" } })).toMatchObject({ value: "Permitted", via: "certificate" });
    expect(ask({ pack: null, zone: "R3", permission: { certificate: "Permitted" } }, "semi_torrens")).toBeNull();
  });
});
