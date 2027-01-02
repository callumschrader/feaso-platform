import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { packById, PACKS, ruleNumber, ruleOf } from "./packs";
import type { RulePack } from "./types";
import { packIssues } from "./validate";

const IDS = PACKS.map((p) => p.id);

describe("rule packs", () => {
  it("every file in packs/ is loaded, and every pack is valid", () => {
    expect(readdirSync("src/lib/rules/packs").sort()).toEqual(IDS.map((i) => `${i.toLowerCase()}.json`).sort());
    expect(PACKS.flatMap((p) => packIssues(p, IDS))).toEqual([]);
  });

  it("every source and precedent document exists in the repo", () => {
    const docs = PACKS.flatMap((p) => [...p.rules.map((r) => r.source.split(" (")[0]), ...p.precedents]);
    for (const d of new Set(docs)) expect(existsSync(d), d).toBe(true);
  });

  it("both state packs already hold the 1 Feb 2027 rules, and are due again in July", () => {
    expect(PACKS.filter((p) => p.kind === "state").map((p) => [p.id, p.recheckBy])).toEqual([
      ["STATE-LRHDC", "2027-07-02"],
      ["STATE-LMR", "2027-07-02"],
    ]);
  });

  it("holds the approved Canterbury-Bankstown values", () => {
    const a2 = (id: string) => ruleNumber("CB-Area2", id);
    expect([a2("parent_lot_min"), a2("subdiv_lot_min"), a2("fsr_dual_occ"), a2("frontage_min"), a2("frontage_per_dwelling")]).toEqual([600, 300, 0.5, 15, 7.5]);
    const a1 = (id: string) => ruleNumber("CB-Area1", id);
    expect([a1("parent_lot_min_attached"), a1("frontage_min_attached"), a1("subdiv_lot_min_attached")]).toEqual([500, 15, 250]);
    expect([a1("parent_lot_min_detached"), a1("frontage_min_detached"), a1("subdiv_lot_min_detached")]).toEqual([700, 20, 350]);
    // The 15 m frontage is an LEP standard in Area 1 but only a DCP control in Area 2 (no cl 4.6).
    expect([ruleOf("CB-Area1", "frontage_min_attached").kind, ruleOf("CB-Area2", "frontage_min").kind]).toEqual(["standard", "dcp"]);
  });

  it("Canterbury-Bankstown parking and landscaping: both areas, except tandem and deep soil (Area 2 only); never tested", () => {
    const of = (id: string) => packById(id)!.rules.filter((r) => r.topic && r.topic !== "building").map((r) => r.id);
    const both = ["parking_spaces", "parking_spaces_house", "parking_count", "parking_excess", "driveway_one_way", "driveway_two_way", "canopy_trees"];
    expect(of("CB-Area1")).toEqual(both);
    expect(of("CB-Area2").filter((id) => !both.includes(id))).toEqual(["parking_tandem", "driveway_max", "deep_soil_setbacks"]);
    expect(["parking_spaces_house", "driveway_one_way", "driveway_two_way"].map((id) => ruleNumber("CB-Area1", id))).toEqual([2, 3, 5.5]);
    expect(PACKS.flatMap((p) => p.rules).filter((r) => r.topic).every((r) => r.kind === "dcp" && !r.measure && !r.control)).toBe(true);
    expect(ruleOf("CB-Area2", "parking_tandem").note).toContain("near the old council boundary");
    // The Ch 5.2 gap is closed: no percentage for a dual occupancy, the setbacks are the deep soil.
    expect(packById("CB-Area2")!.gaps).toEqual(["Zones other than R2"]);
    expect(ruleOf("CB-Area2", "deep_soil_setbacks").note).toMatch(/no site coverage, landscaped area or deep soil percentage/);
  });

  it("holds the approved Randwick values", () => {
    const r = (id: string) => ruleNumber("RANDWICK", id);
    expect([r("parent_lot_min"), r("frontage_min"), r("frontage_semi"), r("frontage_per_dwelling"), r("setback_front")]).toEqual([550, 15, 15, 7.5, 6]);
    expect(packById("RANDWICK")!.rules.filter((x) => x.instrument.includes("LEP")).every((x) => x.kind === "standard")).toBe(true);
    expect(packById("RANDWICK")!.rules.filter((x) => x.instrument.includes("DCP")).every((x) => x.kind === "dcp")).toBe(true);
    expect(packById("RANDWICK")!.priorChecks).toHaveLength(5);
    expect(packById("RANDWICK")!.contributions.map((c) => [c.id, c.perAdditionalDwelling, c.status])).toEqual([["s712", null, "VERIFY"], ["hpc", 13000, "VERIFY"]]);
  });

  it("the major road list: 36 roads, 7 of them in part", () => {
    const m = packById("CB-Area2")!.majorRoads!;
    expect([m.setback, m.roads.length, m.roads.filter((r) => r.section).length]).toEqual([9, 36, 7]);
  });

  it("the Inner West dual occupancy is prohibited by the LEP, semi-detached permitted", () => {
    const iw = packById("IW")!;
    expect(iw.pathways.dual_occ_torrens!.permission).toMatchObject({ value: "Prohibited", note: expect.stringContaining("s 166") });
    expect(iw.pathways.semi_torrens!.permission).toMatchObject({ value: "Permitted" });
  });
});

describe("packIssues", () => {
  const broken = (change: (p: RulePack) => void) => {
    const p = structuredClone(packById("CB-Area2")!) as RulePack;
    change(p);
    return packIssues(p, IDS).join("\n");
  };
  it("catches mistakes in a pack's data", () => {
    expect(broken((p) => (p.rules[0].status = "Sure" as never))).toMatch(/parent_lot_min: status/);
    expect(broken((p) => (p.rules[0].checked = "12 Dec"))).toMatch(/checked must be a date/);
    expect(broken((p) => (p.rules[0].clause = ""))).toMatch(/clause missing/);
    // D5: optional fields for packs read from uploaded documents.
    expect(broken((p) => Object.assign(p.rules[0], { page: 12, noVariation: true }))).toBe("");
    expect(broken((p) => (p.rules[0].page = 0))).toMatch(/page must be/);
    expect(broken((p) => (p.rules.find((r) => r.kind === "dcp")!.noVariation = true))).toMatch(/only for an LEP standard/);
    expect(broken((p) => (p.rules[0].topic = "land"))).toMatch(/information only/);
    expect(broken((p) => (p.rules[0].value = { type: "number", value: Number.NaN }))).toMatch(/value must be a number/);
    expect(broken((p) => (p.rules[0].control = "maxHt" as never))).toMatch(/can't fill/);
    expect(broken((p) => (p.rules[1].id = p.rules[0].id))).toMatch(/used twice/);
    expect(broken((p) => p.pathways.dual_occ!.routes.DA!.rules!.push("nope"))).toMatch(/no rule "nope"/);
    expect(broken((p) => (p.pathways.dual_occ!.routes.CDC!.ref = "NOPE"))).toMatch(/no pack "NOPE"/);
    expect(broken((p) => (p.rules[3].value = { type: "bands", basis: "per_lot", bands: [{ under: 600, value: 0.5 }, { under: 200, value: 0.6 }] }))).toMatch(/band 2: (the last band|out of order)/);
    expect(broken((p) => (p.rules.find((r) => r.id === "parking_spaces")!.measure = "gfa"))).toMatch(/information only/);
    expect(broken((p) => (p.contributions[0].percentOfCost = [{ percent: 1 }]))).toMatch(/s711: a levy/);
    expect(broken((p) => p.majorRoads!.roads.push({ name: "Bayview Avenue" }))).toMatch(/each road once/);
    expect(broken((p) => (p.rules.find((r) => r.id === "setback_front")!.measureOnSite = { item: "x", check: "nope" }))).toMatch(/measureOnSite/);
    expect(broken((p) => (p.recheckBy = "soon"))).toMatch(/recheckBy/);
  });
});
