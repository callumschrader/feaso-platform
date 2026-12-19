import { describe, expect, it } from "vitest";
import { PACKS, ruleOf } from "./packs";
import { levyOn, levyText, ruleText, valueOf } from "./value";
import { packById } from "./packs";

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

  it("Randwick cl 4.4A: by lot size, with no figure below the table", () => {
    const dual = (siteArea: number) => valueOf(ruleOf("RANDWICK", "fsr_dual_occ"), { siteArea });
    expect([549, 550, 599, 600].map(dual)).toEqual([null, 0.65, 0.65, 0.6]);
    const semi = (lotArea: number) => valueOf(ruleOf("RANDWICK", "fsr_dwelling"), { lotArea });
    expect([274, 275, 300, 301].map(semi)).toEqual([null, 0.65, 0.65, 0.6]);
    const house = (lotArea: number) => valueOf(ruleOf("RANDWICK", "fsr_house_existing"), { lotArea });
    expect([300, 450, 600, 601].map(house)).toEqual([0.65, 0.75, 0.65, 0.6]);
  });

  it("Randwick side setback, every frontage and height band; rear setback", () => {
    const r = ruleOf("RANDWICK", "setback_side");
    const at = (frontage: number, height: number) => valueOf({ ...r, value: { ...r.value, height } as typeof r.value }, { frontage });
    expect([5.9, 6, 8.9].map((f) => at(f, 7))).toEqual([null, 0.9, 0.9]);
    expect(at(8, 8)).toBeCloseTo(1.9, 9);
    expect([at(10, 4.5), at(10, 6.5), at(10, 8)]).toEqual([0.9, 1.4, 3.5]);
    expect([at(12, 4.5), at(12, 6.5), at(12, 8)]).toEqual([1.2, 1.7, 3.8]);
    expect(valueOf(r, { frontage: 15 })).toBeCloseTo(1.825, 9); // the 7 m wall it's modelled on
    const rear = (depth: number) => valueOf(ruleOf("RANDWICK", "setback_rear"), { depth });
    expect([rear(20), rear(32), rear(50), valueOf(ruleOf("RANDWICK", "setback_rear"), {})]).toEqual([5, 8, 8, null]);
  });

  it("Canterbury-Bankstown Tables 7 and 8, open space and wall height", () => {
    const at = (id: string, ctx: object) => valueOf(ruleOf("CB-Area2", id), ctx);
    expect([12.4, 12.5].map((lotWidth) => [at("setback_front_semi", { lotWidth }), at("setback_side_semi", { lotWidth })])).toEqual([[5.5, 0.9], [6, 1.2]]);
    expect([7.4, 7.5].map((lotWidth) => at("pos_min_semi", { lotWidth }))).toEqual([40, 50]);
    expect([8.5, 9.5].map((heightMap) => at("wall_height_max", { heightMap }))).toEqual([7, 8]);
  });

  it("the s7.12 levy applies one rate to the whole cost", () => {
    const bands = packById("RANDWICK")!.contributions[0].percentOfCost!;
    expect([100_000, 100_001, 200_000, 200_001, 1_600_000].map((c) => levyOn(bands, c).amount)).toEqual([0, 500, 1000, 2000, 16000]);
    expect(levyText(bands)).toBe("Nil up to $100,000; 0.5% up to $200,000; 1% above that, on the whole building cost with GST");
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
    expect(ruleText(ruleOf("RANDWICK", "fsr_dual_occ"))).toBe("550 to under 600 m²: 0.65:1; Larger: 0.6:1");
    expect(ruleText(ruleOf("RANDWICK", "setback_rear"))).toBe("25% of the lot's depth, at most 8 m");
    expect(ruleText(ruleOf("RANDWICK", "deep_soil"))).toBe("Up to 300 m²: 30%; Up to 450 m²: 35%; Up to 600 m²: 40%; Larger: 45%");
    expect(ruleText(ruleOf("CB-Area2", "setback_side_semi"))).toBe("Under 12.5 m wide (each lot): 0.9 m; Wider: 1.2 m");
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
