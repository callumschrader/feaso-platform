import { describe, expect, it } from "vitest";
import { PACKS, ruleOf } from "./packs";
import { ruleText, valueOf } from "./value";

describe("valueOf", () => {
  it("Inner West cl 4.4(2C): bands by lot, each boundary in the lower band, no 0.5 band", () => {
    const r = ruleOf("IW", "fsr_dwelling_area8");
    const at = (lotArea: number) => valueOf(r, { lotArea, siteArea: 9999 });
    expect([100, 150, 150.1, 200, 200.1, 250, 250.1, 300, 300.1, 350, 350.1, 900].map(at)).toEqual([1.1, 1.1, 1, 1, 0.9, 0.9, 0.8, 0.8, 0.7, 0.7, 0.6, 0.6]);
    expect(at(193)).toBe(1); // Holmesdale St: the table, not the 0.9 Council applied
    expect(valueOf(r, { siteArea: 551.3 })).toBeNull(); // per lot: the whole site's area never stands in
  });

  it("Inner West cl 4.4(2B): bands by the whole site, each boundary in the upper band", () => {
    const at = (id: string, siteArea: number) => valueOf(ruleOf("IW", id), { siteArea });
    expect([149, 150, 299, 300, 449, 450].map((a) => at("fsr_dual_occ_2_6", a))).toEqual([0.9, 0.8, 0.8, 0.7, 0.7, 0.6]);
    expect([149, 150, 300, 450].map((a) => at("fsr_dual_occ_3_4", a))).toEqual([1, 0.9, 0.8, 0.7]);
    expect([149, 150, 300, 450].map((a) => at("fsr_dual_occ_5", a))).toEqual([0.8, 0.7, 0.6, 0.5]);
    expect([149, 150, 300, 450].map((a) => at("fsr_dual_occ_7", a))).toEqual([0.9, 0.8, 0.7, 0.7]);
  });

  it("Canterbury-Bankstown cl 4.4(2B)(b): 200 and 600 m² fall in the upper band", () => {
    const r = ruleOf("CB-Area2", "fsr_dwelling");
    expect([199, 200, 599, 600].map((lotArea) => valueOf(r, { lotArea }))).toEqual([0.65, 0.55, 0.55, 0.5]);
  });

  it("CDC floor area: 25% + 300 m² (the acceptance sites), capped over 2,000 m², none under 400 m²", () => {
    const r = ruleOf("STATE-LRHDC", "gfa_max");
    const at = (siteArea: number) => valueOf(r, { siteArea });
    expect([624, 677, 848].map((a) => Math.round(at(a)!))).toEqual([456, 469, 512]);
    expect([399, 400, 2000, 2001].map(at)).toEqual([null, 400, 800, 800]);
    expect(valueOf(ruleOf("STATE-LRHDC", "landscaped_min"), { siteArea: 624 })).toBe(212);
  });

  it("CDC lot minimums come from the council pack, with the code's own floor and fallback", () => {
    const parent = ruleOf("STATE-LRHDC", "parent_lot_min");
    expect(valueOf(parent, { council: { minLot: 600 } })).toBe(600);
    expect(valueOf(parent, { council: { minLot: 350 } })).toBe(400);
    expect(valueOf(parent, {})).toBeNull();
    const torrens = ruleOf("STATE-LRHDC", "torrens_lot_min");
    expect([valueOf(torrens, { council: { minSub: 300 } }), valueOf(torrens, {})]).toEqual([300, 200]);
  });

  it("reads the LEP's own maps, or nothing when they have no value", () => {
    expect(valueOf(ruleOf("CB-Area2", "lot_min"), { lotSizeMap: 460 })).toBe(460);
    expect(valueOf(ruleOf("IW", "lot_min"), {})).toBeNull();
  });
});

describe("ruleText", () => {
  it("parking by bedrooms", () => {
    const r = ruleOf("CB-Area2", "parking_spaces");
    expect(ruleText(r)).toBe("Up to 2 bedrooms: 1 space; 3 or more bedrooms: 2 spaces");
    expect([1, 2, 3, 5].map((bedrooms) => valueOf(r, { bedrooms }))).toEqual([1, 1, 2, 2]);
    expect(valueOf(r, { siteArea: 624, lotArea: 312 })).toBeNull(); // an area never stands in for bedrooms
  });
  it("writes each kind of rule in words", () => {
    expect(ruleText(ruleOf("CB-Area2", "parent_lot_min"))).toBe("600 m²");
    expect(ruleText(ruleOf("STATE-LMR", "fsr_max"))).toBe("0.65:1");
    expect(ruleText(ruleOf("CB-Area2", "fsr_dwelling"))).toBe("Under 200 m²: 0.65:1; Under 600 m²: 0.55:1; Larger: 0.5:1");
    expect(ruleText(ruleOf("STATE-LRHDC", "gfa_max"))).toBe("25% of the lot plus 300 m²; over 2,000 m², 800 m²");
    expect(ruleText(ruleOf("STATE-LRHDC", "landscaped_min"))).toBe("50% of the lot less 100 m²");
    expect(ruleText(ruleOf("STATE-LRHDC", "parent_lot_min"))).toBe("As the council's dual occupancy minimum, at least 400 m²");
    expect(ruleText(ruleOf("STATE-LRHDC", "torrens_lot_min"))).toBe("As the council's dual occupancy minimum, or 200 m² if none");
    expect(PACKS.flatMap((p) => p.rules).every((r) => ruleText(r).length > 0)).toBe(true);
  });
});
