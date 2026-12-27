import { describe, expect, it } from "vitest";
import { EngineInputError } from "../core/validate.ts";
import { townhouseSiteWithDefaults, townhouseStandards, validateTownhouseSite, type TownhouseSite } from "./standards.ts";

const site: TownhouseSite = {
  siteArea: 1000,
  frontage: 20,
  minLot: 700,
  minFront: 15,
  sitePerDwelling: 200,
  maxFSR: 0.6,
  maxHt: 9.5,
  title: "Strata",
  permit: "Permitted",
  zone: "R3 Medium Density",
  proposedHeight: 8.5,
};
const run = (s: TownhouseSite, n = 4, gfaEach = 150) => townhouseStandards(s, n, gfaEach);
const status = (s: TownhouseSite, n = 4, gfaEach = 150) => Object.fromEntries(run(s, n, gfaEach).map((t) => [t.id, t.status]));

describe("townhouseStandards", () => {
  it("passes the worked example, with FSR exactly on the limit and no subdivision test for strata", () => {
    expect(status(site)).toEqual({ permissibility: "pass", siteArea: "pass", sitePerDwelling: "pass", frontage: "pass", fsr: "pass", height: "pass" });
    expect(run(site).map((t) => t.detail)).toEqual(["R3 Medium Density", "1000 / 700 m²", "250 / 200 m²", "20 / 15 m", "600 / 600 m²", "8.5 / 9.5 m"]);
  });

  it("undetermined: a lot minimum nobody knows is unresolved (D3)", () => {
    const { minLot: _a, ...rest } = site;
    void _a;
    const s = validateTownhouseSite({ ...rest, title: "Torrens", minSub: undefined, undetermined: ["siteArea", "subdivision"] } as never);
    const t = townhouseStandards(s, 150, 4);
    for (const id of ["siteArea", "subdivision"]) expect(t.find((x) => x.id === id)).toMatchObject({ status: "unresolved", detail: "Not known – check later" });
    expect(validateTownhouseSite(site)).not.toHaveProperty("undetermined");
  });

  it("omit leaves out tests the council has no minimum for, and their minimums aren't needed", () => {
    const { minLot, minFront, ...rest } = site;
    void minLot;
    void minFront;
    const s = validateTownhouseSite({ ...rest, title: "Torrens", omit: ["siteArea", "frontage", "subdivision"] });
    expect(run(s).map((t) => t.id)).toEqual(["permissibility", "sitePerDwelling", "fsr", "height"]);
    expect(() => validateTownhouseSite(rest)).toThrow(EngineInputError);
    expect(() => validateTownhouseSite({ ...site, omit: ["fsr"] } as never)).toThrow(EngineInputError);
    expect(validateTownhouseSite(site)).not.toHaveProperty("omit");
  });

  it("labels permissibility for multi dwelling housing", () => {
    expect(run(site)[0].label).toBe("Multi dwelling housing permitted in zone");
    expect(status({ ...site, permit: "Prohibited" }).permissibility).toBe("fail");
    expect(status({ ...site, permit: "Check" }).permissibility).toBe("unresolved");
  });

  it("checks site area per dwelling, and leaves it out when there's no such control", () => {
    expect(status(site, 5).sitePerDwelling).toBe("pass"); // 200 ≥ 200
    expect(status(site, 6, 100).sitePerDwelling).toBe("fail"); // 167 < 200
    const noControl = { ...site };
    delete noControl.sitePerDwelling;
    expect(run(noControl).map((t) => t.id)).not.toContain("sitePerDwelling");
  });

  it("checks FSR on all dwellings", () => {
    expect(status(site, 4, 151).fsr).toBe("fail");
    expect(status(site, 5, 120).fsr).toBe("pass");
    expect(status(site, 5, 121).fsr).toBe("fail");
  });

  it("passes at the limits and fails just beyond them", () => {
    expect(status({ ...site, siteArea: 700, sitePerDwelling: 175 }).siteArea).toBe("pass");
    expect(status({ ...site, siteArea: 699 }).siteArea).toBe("fail");
    expect(status({ ...site, frontage: 14.9 }).frontage).toBe("fail");
    expect(status({ ...site, proposedHeight: 9.6 }).height).toBe("fail");
  });

  it("tests Torrens lots only for Torrens title", () => {
    expect(status({ ...site, title: "Community", minSub: 300 })).not.toHaveProperty("subdivision");
    expect(status({ ...site, title: "Torrens", minSub: 250 }).subdivision).toBe("pass");
    expect(status({ ...site, title: "Torrens", minSub: 251 }).subdivision).toBe("fail");
    expect(run({ ...site, title: "Torrens", minSub: 250 }).at(-1)).toMatchObject({ label: "Torrens lots ≥ min", detail: "250 / 250 m²" });
  });

  it("makes a test relying on an unconfirmed value unresolved", () => {
    const r = run({ ...site, unconfirmed: ["sitePerDwelling", "maxHt"] });
    expect(r.find((t) => t.id === "sitePerDwelling")).toMatchObject({ status: "unresolved", unconfirmed: ["sitePerDwelling"] });
    expect(r.find((t) => t.id === "height")).toMatchObject({ status: "unresolved", unconfirmed: ["maxHt"] });
    expect(r.find((t) => t.id === "siteArea")!.status).toBe("pass");
    const all = run({ ...site, unconfirmed: ["siteArea"] });
    expect(all.filter((t) => t.status === "unresolved").map((t) => t.id)).toEqual(["siteArea", "sitePerDwelling", "fsr"]);
  });

  it("treats a failed test with a variation sought as unresolved, including site area per dwelling", () => {
    const r = run({ ...site, variations: ["sitePerDwelling", "frontage"] }, 6, 100);
    expect(r.find((t) => t.id === "sitePerDwelling")).toMatchObject({ status: "unresolved", variation: "sought" });
    expect(r.find((t) => t.id === "frontage")).toMatchObject({ status: "pass", variation: "not-needed" });
  });
});

describe("validateTownhouseSite", () => {
  it("accepts the site and keeps only known keys", () => {
    expect(validateTownhouseSite({ ...site, extra: 1 })).toEqual(site);
  });

  it("allows site area per dwelling and min subdivision to be absent for strata", () => {
    const s = validateTownhouseSite({ ...site, sitePerDwelling: undefined });
    expect("sitePerDwelling" in s).toBe(false);
    expect("minSub" in s).toBe(false);
  });

  it("needs min subdivision for Torrens title", () => {
    expect(() => validateTownhouseSite({ ...site, title: "Torrens" })).toThrow(/minSub: missing \(needed for Torrens title\)/);
  });

  it("lists every problem", () => {
    try {
      validateTownhouseSite({ ...site, siteArea: "1000", maxHt: undefined, sitePerDwelling: -1, title: "Freehold", permit: "Yes", unconfirmed: ["zone"], variations: ["permissibility"] });
      expect.unreachable();
    } catch (e) {
      expect((e as EngineInputError).issues).toEqual([
        "site.siteArea: must be a number",
        "site.maxHt: missing",
        "site.sitePerDwelling: must not be negative",
        "site.title: must be one of Strata, Community, Torrens",
        "site.permit: must be one of Permitted, Prohibited, Check",
        'site.unconfirmed: "zone" can\'t be marked unconfirmed',
        'site.variations: no variation can be sought for "permissibility"',
      ]);
    }
  });

  it("de-duplicates the unconfirmed and variation lists", () => {
    const s = validateTownhouseSite({ ...site, unconfirmed: ["minLot", "minLot"], variations: ["fsr", "fsr"] });
    expect(s.unconfirmed).toEqual(["minLot"]);
    expect(s.variations).toEqual(["fsr"]);
  });
});

describe("townhouseSiteWithDefaults", () => {
  it("defaults the proposed height to 8.5 m and keeps a given one", () => {
    expect(townhouseSiteWithDefaults({ siteArea: 1 }).proposedHeight).toBe(8.5);
    expect(townhouseSiteWithDefaults({ proposedHeight: 9 }).proposedHeight).toBe(9);
  });
});
