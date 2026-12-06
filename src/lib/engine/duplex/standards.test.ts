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
