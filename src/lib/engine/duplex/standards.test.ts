import { describe, expect, it } from "vitest";
import { EngineInputError } from "../core/validate.ts";
import { type DuplexSite, duplexSiteWithDefaults, duplexStandards, validateDuplexSite } from "./standards.ts";

const site: DuplexSite = {
  siteArea: 600,
  frontage: 15,
  minLot: 450,
  minFront: 12,
  maxFSR: 0.6,
  maxHt: 9.5,
  minSub: 250,
  permit: "Permitted",
  zone: "R2 Low Density",
  proposedHeight: 8.5,
};
const status = (s: DuplexSite, gfaEach = 150) => Object.fromEntries(duplexStandards(s, gfaEach).map((t) => [t.id, t.status]));

describe("duplexStandards", () => {
  it("passes a compliant site", () => {
    expect(status(site)).toEqual({ permissibility: "pass", siteArea: "pass", frontage: "pass", fsr: "pass", height: "pass", subdivision: "pass" });
  });

  it("gives details like the current tool", () => {
    expect(duplexStandards(site, 150).map((t) => t.detail)).toEqual(["R2 Low Density", "600 / 450 m²", "15 / 12 m", "300 / 360 m²", "8.5 / 9.5 m", "300 / 250 m²"]);
  });

  it("undetermined: a lot minimum nobody knows is unresolved, needs no figure, and changes nothing else (D3)", () => {
    const { minLot: _a, minSub: _b, ...rest } = site;
    void [_a, _b];
    const s = validateDuplexSite({ ...rest, undetermined: ["siteArea", "subdivision"], unconfirmed: ["siteArea"] } as never);
    const t = duplexStandards(s, 150);
    for (const id of ["siteArea", "subdivision"]) expect(t.find((x) => x.id === id)).toEqual({ id, label: expect.any(String), status: "unresolved", detail: "Not known – check later" });
    expect(t.filter((x) => x.status === "pass").map((x) => x.id)).toEqual(["permissibility", "frontage", "height"]); // the FSR rests on the unconfirmed area
    expect(validateDuplexSite(site)).not.toHaveProperty("undetermined");
    expect(() => validateDuplexSite({ ...site, undetermined: ["fsr"] } as never)).toThrow(EngineInputError);
    expect(() => validateDuplexSite(rest as never)).toThrow(EngineInputError);
  });

  it("maps permissibility to pass, fail or unresolved", () => {
    expect(status({ ...site, permit: "Prohibited" }).permissibility).toBe("fail");
    expect(status({ ...site, permit: "Check" }).permissibility).toBe("unresolved");
  });

  it("passes at the limits and fails just beyond them", () => {
    expect(status({ ...site, siteArea: 450 }).siteArea).toBe("pass");
    expect(status({ ...site, siteArea: 449 }).siteArea).toBe("fail");
    expect(status({ ...site, frontage: 11.9 }).frontage).toBe("fail");
    expect(status(site, 180).fsr).toBe("pass");
    expect(status(site, 181).fsr).toBe("fail");
    expect(status({ ...site, minSub: 301 }).subdivision).toBe("fail");
  });

  it("fails the height test when the proposed height exceeds the limit", () => {
    expect(status({ ...site, maxHt: 8.5 }).height).toBe("pass");
    expect(status({ ...site, maxHt: 8 }).height).toBe("fail");
    expect(status({ ...site, proposedHeight: 9.6 }).height).toBe("fail");
  });
});

describe("adopted pathways (P4): optional keys", () => {
  const valid = (x: Partial<DuplexSite>) => validateDuplexSite({ ...site, ...x });

  it("without them the validated site has no new keys", () => {
    for (const k of ["pathway", "omit", "frontageBasis", "maxGfa", "assumed"]) expect(valid({})).not.toHaveProperty(k);
  });

  it("semi-detached: no site area test, each lot's half of the frontage, FSR per lot", () => {
    const { minLot: _m, ...rest } = site;
    void _m;
    const s = validateDuplexSite({ ...rest, pathway: "semi_torrens", omit: ["siteArea"], frontageBasis: "each", minFront: 7 });
    const tests = duplexStandards(s, 150);
    expect(tests.map((t) => t.id)).toEqual(["permissibility", "frontage", "fsr", "height", "subdivision"]);
    expect(tests.find((t) => t.id === "frontage")).toMatchObject({ label: "Frontage of each lot ≥ min", detail: "7.5 / 7 m", status: "pass" });
    expect(duplexStandards({ ...s, minFront: 7.6 }, 150).find((t) => t.id === "frontage")!.status).toBe("fail");
    expect(tests.find((t) => t.id === "subdivision")!.label).toBe("Each lot ≥ min lot");
  });

  it("a floor area limit replaces the FSR, at the limit and just over", () => {
    const { maxFSR: _f, ...rest } = site;
    void _f;
    const s = validateDuplexSite({ ...rest, maxGfa: 450 });
    expect(duplexStandards(s, 225).find((t) => t.id === "fsr")).toMatchObject({ status: "pass", detail: "450 / 450 m²", label: "GFA within the CDC limit" });
    expect(duplexStandards(s, 225.5).find((t) => t.id === "fsr")!.status).toBe("fail");
  });

  it("a contributions plan that isn't known is one more unresolved test, and the rest don't move", () => {
    const tests = duplexStandards(valid({ assumed: ["contributions"] }), 150);
    expect(tests.at(-1)).toMatchObject({ id: "contributionsPlan", status: "unresolved" });
    expect(tests.slice(0, -1)).toEqual(duplexStandards(valid({}), 150));
  });
  it("an assumed floor area and price are unresolved", () => {
    const tests = duplexStandards(valid({ assumed: ["gfaEach", "price"] }), 150);
    expect(tests.find((t) => t.id === "fsr")).toMatchObject({ status: "unresolved", unconfirmed: ["gfaEach"] });
    expect(tests.find((t) => t.id === "priceEvidence")).toMatchObject({ status: "unresolved" });
    // A floor area over the limit still fails.
    expect(duplexStandards(valid({ assumed: ["gfaEach"] }), 400).find((t) => t.id === "fsr")!.status).toBe("fail");
  });

  it("a left-out minimum is still needed when its test isn't left out; bad keys are refused", () => {
    const { minLot: _m, ...rest } = site;
    void _m;
    expect(() => validateDuplexSite(rest)).toThrow(EngineInputError);
    for (const x of [{ omit: ["fsr"] }, { pathway: "kdr" }, { frontageBasis: "half" }, { maxGfa: -1 }, { assumed: ["profit"] }]) expect(() => valid(x as never), JSON.stringify(x)).toThrow(EngineInputError);
  });
});

describe("duplexSiteWithDefaults", () => {
  it("defaults the proposed height to 8.5 m", () => {
    expect(duplexSiteWithDefaults({ siteArea: 1 }).proposedHeight).toBe(8.5);
    expect(duplexSiteWithDefaults({ proposedHeight: 7 }).proposedHeight).toBe(7);
  });
});

describe("validateDuplexSite", () => {
  it("accepts a valid site, zone optional", () => {
    expect(validateDuplexSite({ ...site, other: 1 })).toEqual(site);
    const noZone: Partial<DuplexSite> = { ...site };
    delete noZone.zone;
    expect(validateDuplexSite(noZone)).toEqual(noZone);
  });

  it("lists every problem", () => {
    try {
      validateDuplexSite({ ...site, siteArea: "600", frontage: -1, maxHt: undefined, permit: "Maybe", zone: 2 });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EngineInputError);
      expect((e as EngineInputError).issues).toEqual([
        "site.siteArea: must be a number",
        "site.frontage: must not be negative",
        "site.maxHt: missing",
        "site.permit: must be one of Permitted, Prohibited, Check",
        "site.zone: must be text",
      ]);
    }
  });

  it("refuses a non-object", () => {
    expect(() => validateDuplexSite(undefined)).toThrow(/site must be an object/);
  });
});

describe("unconfirmed values (Q3)", () => {
  const ids = (s: DuplexSite) => duplexStandards(s, 150);

  it("makes every test that relies on an unconfirmed value unresolved, even if it would pass or fail", () => {
    const t = ids({ ...site, unconfirmed: ["frontage"] });
    expect(t.find((x) => x.id === "frontage")).toMatchObject({ status: "unresolved", unconfirmed: ["frontage"] });
    const failing = ids({ ...site, frontage: 5, unconfirmed: ["minFront"] });
    expect(failing.find((x) => x.id === "frontage")).toMatchObject({ status: "unresolved", unconfirmed: ["minFront"] });
    expect(t.filter((x) => x.status === "unresolved")).toHaveLength(1);
  });

  it("site area affects the site area, FSR and subdivision tests", () => {
    const t = ids({ ...site, unconfirmed: ["siteArea"] });
    expect(t.filter((x) => x.unconfirmed).map((x) => x.id)).toEqual(["siteArea", "fsr", "subdivision"]);
  });

  it("maps each control to its test", () => {
    const by = (k: "minLot" | "maxFSR" | "maxHt" | "minSub") => ids({ ...site, unconfirmed: [k] }).filter((x) => x.unconfirmed).map((x) => x.id);
    expect(by("minLot")).toEqual(["siteArea"]);
    expect(by("maxFSR")).toEqual(["fsr"]);
    expect(by("maxHt")).toEqual(["height"]);
    expect(by("minSub")).toEqual(["subdivision"]);
  });

  it("changes nothing when everything is confirmed", () => {
    expect(ids({ ...site, unconfirmed: [] })).toEqual(ids(site));
  });

  it("validates and de-duplicates the list", () => {
    expect(validateDuplexSite({ ...site, unconfirmed: ["maxHt", "maxHt"] }).unconfirmed).toEqual(["maxHt"]);
    expect(validateDuplexSite({ ...site, unconfirmed: [] })).toEqual(site);
    expect(() => validateDuplexSite({ ...site, unconfirmed: ["permit"] })).toThrow(/"permit" can't be marked unconfirmed/);
    expect(() => validateDuplexSite({ ...site, unconfirmed: "maxHt" })).toThrow(/must be a list/);
  });
});

describe("variation sought (4b-2)", () => {
  const t = (s: DuplexSite) => Object.fromEntries(duplexStandards(s, 150).map((x) => [x.id, x]));

  it("turns a failed test into unresolved, marked as sought", () => {
    const r = t({ ...site, frontage: 10, variations: ["frontage"] });
    expect(r.frontage).toMatchObject({ status: "unresolved", variation: "sought" });
    expect(r.frontage.unconfirmed).toBeUndefined();
  });

  it("ignores a variation on a test that passes (not needed)", () => {
    const r = t({ ...site, variations: ["height"] });
    expect(r.height).toMatchObject({ status: "pass", variation: "not-needed" });
  });

  it("touches only the tests named", () => {
    const r = t({ ...site, frontage: 10, proposedHeight: 12, variations: ["frontage"] });
    expect(r.height.status).toBe("fail");
    expect(r.height.variation).toBeUndefined();
  });

  it("with an unconfirmed value too: still unresolved, showing both", () => {
    const r = t({ ...site, frontage: 10, variations: ["frontage"], unconfirmed: ["minFront"] });
    expect(r.frontage).toMatchObject({ status: "unresolved", variation: "sought", unconfirmed: ["minFront"] });
  });

  it("covers every variable test", () => {
    const failing: DuplexSite = { ...site, siteArea: 300, frontage: 10, proposedHeight: 12 };
    const r = t({ ...failing, variations: ["siteArea", "frontage", "fsr", "height", "subdivision"] });
    for (const id of ["siteArea", "frontage", "fsr", "height", "subdivision"]) expect(r[id]).toMatchObject({ status: "unresolved", variation: "sought" });
  });

  it("changes nothing with an empty list", () => {
    expect(duplexStandards({ ...site, frontage: 10, variations: [] }, 150)).toEqual(duplexStandards({ ...site, frontage: 10 }, 150));
  });

  it("validates and de-duplicates the list; permissibility can't be varied", () => {
    expect(validateDuplexSite({ ...site, variations: ["fsr", "fsr"] }).variations).toEqual(["fsr"]);
    expect(validateDuplexSite({ ...site, variations: [] })).toEqual(site);
    expect(() => validateDuplexSite({ ...site, variations: ["permissibility"] })).toThrow(/no variation can be sought for "permissibility"/);
    expect(() => validateDuplexSite({ ...site, variations: "fsr" })).toThrow(/must be a list/);
  });
});
