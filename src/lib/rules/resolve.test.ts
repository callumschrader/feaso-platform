import { PACKS } from "./packs";
import { describe, expect, it } from "vitest";
import { ruleOf } from "./packs";
import { resolvePack, ruleApplies, type Where } from "./resolve";

const at = (w: Partial<Where>) => resolvePack({ lep: null, localProvisions: null, fsrAreas: [], lotSizeAreas: [], address: null, ...w }, PACKS);
const CB = "Canterbury-Bankstown LEP 2023";
const IW = "Inner West LEP 2022";

describe("resolvePack", () => {
  it("Canterbury-Bankstown by its Clause Application area", () => {
    expect(at({ lep: CB, localProvisions: "Area 2" })).toMatchObject({ pack: { id: "CB-Area2" }, fromMap: true });
    expect(at({ lep: CB, localProvisions: "Area 1" })).toMatchObject({ pack: { id: "CB-Area1" }, fromMap: true });
    expect(at({ lep: CB })).toMatchObject({ pack: null, reason: expect.stringMatching(/area isn't known/) });
    expect(at({ lep: CB, localProvisions: "Area 9" })).toMatchObject({ pack: null, reason: expect.stringMatching(/Area 9/) });
  });

  it("Inner West by the map's area labels; Area 8 has none, so its clause names it", () => {
    const r = at({
      lep: IW,
      fsrAreas: [{ label: null, clause: "Clause 4.4 2D" }, { label: null, clause: "Clause 4.4 2C" }],
      lotSizeAreas: [{ label: "Area 1", clause: "Clause 4.1A" }],
      address: "1 Some St, Balmain",
    });
    expect(r).toMatchObject({ pack: { id: "IW" }, fromMap: true, fsrAreas: ["Area 8"], lotSizeAreas: ["Area 1"], note: null });
    expect(at({ lep: IW, fsrAreas: [{ label: "Area 7", clause: "Clause 4.4 2B (d)" }] })).toMatchObject({ fsrAreas: ["Area 7"] });
  });

  it("the suburb never overrides a map that was read", () => {
    expect(at({ lep: IW, fsrAreas: [], address: "10 Cary St, Marrickville NSW 2204" })).toMatchObject({ fromMap: true, fsrAreas: [], note: null });
  });

  it("the suburb only suggests, unconfirmed, when the FSR Map couldn't be read", () => {
    const r = at({ lep: IW, fsrAreas: null, address: "10 CARY STREET MARRICKVILLE" });
    expect(r).toMatchObject({ fromMap: false, fsrAreas: ["Area 8"], note: expect.stringMatching(/Marrickville suggests Area 8 .*unconfirmed/) });
    // Split suburbs and streets named after a suburb suggest nothing.
    for (const address of ["1 King St, Newtown NSW 2042", "5 Marrickville Rd, Ashfield NSW 2131"]) expect(at({ lep: IW, fsrAreas: null, address })).toMatchObject({ fromMap: false, fsrAreas: [] });
  });

  it("Randwick by its LEP alone, whether or not the FSR Map was read", () => {
    for (const fsrAreas of [[], null]) expect(at({ lep: "Randwick LEP 2012", fsrAreas })).toMatchObject({ pack: { id: "RANDWICK" }, fromMap: true, note: null });
  });

  it("other councils have no pack, and say so", () => {
    expect(at({ lep: "Kiama LEP 2011" })).toMatchObject({ pack: null, reason: expect.stringMatching(/No rule pack for Kiama LEP 2011/) });
    expect(at({})).toMatchObject({ pack: null, reason: expect.stringMatching(/LEP isn't known/) });
  });
});

describe("ruleApplies", () => {
  it("by form and by map area", () => {
    const none = { fsrAreas: [], lotSizeAreas: [] };
    const attached = ruleOf("CB-Area1", "parent_lot_min_attached");
    expect([ruleApplies(attached, none, "attached"), ruleApplies(attached, none, "detached"), ruleApplies(attached, none, null)]).toEqual([true, false, false]);
    const r = ruleOf("IW", "fsr_dual_occ_2_6");
    expect([["Area 2"], ["Area 6"], ["Area 8"]].map((fsrAreas) => ruleApplies(r, { ...none, fsrAreas }, null))).toEqual([true, true, false]);
    expect(ruleApplies(ruleOf("IW", "lot_min_area1"), { ...none, lotSizeAreas: ["Area 1"] }, null)).toBe(true);
  });
});
