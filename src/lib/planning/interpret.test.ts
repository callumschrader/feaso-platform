import { describe, expect, it } from "vitest";
import { interpret, shortInstrument, type LayerResult } from "./interpret";
import { lookUpPlanning } from "./lookup";
import { replayFetch, type FixtureName } from "./test-fetch";

const opts = { now: new Date("2026-12-07T10:00:00Z"), backoffMs: 0, attempts: 1 };
const run = async (name: FixtureName, address: string) => {
  const r = await lookUpPlanning(replayFetch([name]), address, opts);
  return interpret(r.layers, "2026-12-07", r.lmr?.screen ?? null);
};

const layer = (key: LayerResult["key"], features: Record<string, unknown>[], status?: LayerResult["status"]): LayerResult => ({
  key,
  label: key,
  status: status ?? (features.length ? "found" : "not found"),
  features,
  url: `https://example/${key}`,
});

describe("interpret: recorded ITP 5 addresses", () => {
  it("Earlwood: R2, CB LEP 2023, 8.5 m; no FSR mapped (set by clause)", async () => {
    const i = await run("earlwood", "43 Prince Edward Ave, Earlwood");
    expect(i.zone?.value).toBe("R2 Low Density Residential");
    expect(i.council?.value).toBe("Canterbury-Bankstown LEP 2023");
    expect(i.maxHt).toMatchObject({ value: 8.5, source: "NSW Planning Portal, Height of Building (Canterbury-Bankstown LEP 2023, Clause 4.3)" });
    expect(i.maxHt!.sourceUrl).toMatch(/^https:\/\/mapprod3\.environment\.nsw\.gov\.au\//);
    expect(i.minSub?.value).toBe(460);
    expect(i.maxFSR).toBeUndefined();
    expect(i.gaps.map((g) => g.field)).toEqual(["maxFSR"]);
    expect(i.localProvisions).toMatchObject({ value: "Area 2", source: "NSW Planning Portal, Local Provisions (Clause Application) (Canterbury-Bankstown LEP 2023, Clause 1.3)" });
    expect(i.lmr).toMatchObject({ state: "outside", nearTownCentre: false, excluded: false });
    const acid = i.checklist.find((c) => c.item === "Acid sulfate soils")!;
    expect(acid.status).toBe("Needs review");
    expect(i.checklist.find((c) => c.item === "Flood planning area")).toMatchObject({ status: "", note: expect.stringContaining("Not affected per map (confirm via s10.7): nothing mapped") });
  });

  it("Marrickville: FSR 0.6 with the clause areas noted", async () => {
    const i = await run("marrickville", "10 Cary St, Marrickville");
    expect(i.council?.value).toBe("Inner West LEP 2022");
    expect(i.maxFSR?.value).toBe(0.6);
    expect(i.maxFSR?.note).toMatch(/Clause 4\.4 2D/);
  });

  it("Gerringong: Kiama LEP 2011, coastal use area noted", async () => {
    const i = await run("gerringong", "4 Morrow St, Gerringong");
    expect(i.council?.value).toBe("Kiama LEP 2011");
    expect(i.notes).toContain("In the Coastal Use Area (Resilience and Hazards SEPP).");
    expect(i.lmr.nearTownCentre).toBe(false);
    expect(i.gaps.map((g) => g.field)).toContain("localProvisions");
  });

  it("without a screen (a lookup from before P1) LMR is unread", async () => {
    const r = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", opts);
    expect(interpret(r.layers, "2026-12-07").lmr).toMatchObject({ state: "unread", nearTownCentre: null, note: expect.stringMatching(/Look up again/) });
  });
});

describe("interpret: unclear maps", () => {
  it("proposes nothing when two values are mapped", () => {
    const i = interpret([layer("height", [{ MAX_B_H_M: 8.5 }, { MAX_B_H_M: 9.5 }])], "d");
    expect(i.maxHt).toBeUndefined();
    expect(i.gaps[0]).toMatchObject({ field: "maxHt", note: expect.stringMatching(/More than one height of building.*8\.5, 9\.5/) });
  });
  it("reports an area set by clause", () => {
    const i = interpret([layer("fsr", [{ FSR: null, LAY_CLASS: "CA", LEGIS_REF_CLAUSE: "Clause 4.4 2C" }])], "d");
    expect(i.maxFSR).toBeUndefined();
    expect(i.gaps[0].note).toBe("The map shows CA under Clause 4.4 2C here, so the floor space ratio is set by clause. Check the LEP.");
  });
  it("converts a lot size in hectares", () => {
    expect(interpret([layer("lotSize", [{ LOT_SIZE: 2, UNITS: "ha" }])], "d").minSub?.value).toBe(20000);
  });
  it("skips failed layers without a note", () => {
    const i = interpret([layer("flood", [], "failed"), layer("height", [], "failed")], "d");
    expect(i.checklist).toEqual([]);
    expect(i.gaps).toEqual([]);
  });
  it("describes heritage and bushfire findings", () => {
    const i = interpret(
      [
        layer("heritage", [{ EPI_NAME: "X Local Environmental Plan 2020", LAY_CLASS: "Item - General", H_NAME: "House", SIG: "Local", H_ID: "I12", LEGIS_REF_CLAUSE: "Clause 5.10" }]),
        layer("bushfire", [{ d_Category: "Vegetation Buffer" }]),
      ],
      "2026-12-07",
    );
    expect(i.checklist).toContainEqual(expect.objectContaining({ item: "Heritage item or conservation area", status: "Needs review", note: expect.stringContaining("Item - General, House, Local significance, item I12") }));
    expect(i.checklist).toContainEqual(expect.objectContaining({ item: "Bushfire prone land", note: expect.stringContaining("Vegetation Buffer") }));
  });
  it("flags more than one zone", () => {
    const i = interpret([layer("zoning", [{ SYM_CODE: "R2", LAY_CLASS: "Low Density Residential" }, { SYM_CODE: "RE1", LAY_CLASS: "Public Recreation" }])], "d");
    expect(i.zone).toBeUndefined();
    expect(i.gaps[0].field).toBe("zone");
  });
});

describe("shortInstrument", () => {
  it("abbreviates LEPs and SEPPs", () => {
    expect(shortInstrument("Kiama Local Environmental Plan 2011")).toBe("Kiama LEP 2011");
    expect(shortInstrument("State Environmental Planning Policy (Housing) 2021")).toBe("SEPP (Housing) 2021");
  });
});
