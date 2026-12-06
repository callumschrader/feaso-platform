import { describe, expect, it } from "vitest";
import { analyse } from "../core/analyse.ts";
import { EngineInputError } from "../core/validate.ts";
import { TOWNHOUSE_DEFAULTS, townhouseModule, townhouseToCore, townhouseWithDefaults } from "./index.ts";
import { applyTownhouseProduct } from "./product.ts";
import type { TownhouseSite } from "./standards.ts";

const lines = applyTownhouseProduct(
  { dwellings: 4, layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: 4, baths: 3, cars: 2 },
  { siteArea: 1000, maxFSR: 0.6 },
);
const inputs = townhouseWithDefaults({ ...lines, purchase: 1500000, priceOverride: 1750000 });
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
  proposedHeight: 8.5,
};
const issues = (x: unknown) => {
  try {
    townhouseToCore(x);
    return [];
  } catch (e) {
    if (e instanceof EngineInputError) return e.issues;
    throw e;
  }
};

describe("townhouseWithDefaults", () => {
  it("uses the townhouse programme and costs ahead of the organisation's duplex-sized settings", () => {
    const x = townhouseWithDefaults({ dwellings: 4 }, { programme: { approve: 3, build: 10, sell: 2 }, marketing: 25000, ratePct: 9 });
    expect(x).toMatchObject({ mApprove: 4, mBuild: 12, mSell: 3, marketing: 40000, landTax: 18000, rate: 9, scenario: "Sell all", salesTiming: "end" });
  });

  it("scales architect, services, contributions, common works and subdivision with the dwelling count", () => {
    expect(townhouseWithDefaults({ dwellings: 6 })).toMatchObject({ architect: 100000, services: 68000, contrib: 100000, external: 93000, subdiv: 30000 });
  });

  it("leaves the scaled lines missing (not duplex-sized) when the dwelling count isn't valid", () => {
    const x = townhouseWithDefaults({ dwellings: 2 }) as Record<string, unknown>;
    for (const k of ["architect", "services", "contrib", "external", "subdiv"]) expect(x[k]).toBeUndefined();
  });

  it("takes the townhouse target, falling back to the general target", () => {
    expect(townhouseWithDefaults({}, { targetMarginPct: 18 }).target).toBe(18);
    expect(townhouseWithDefaults({}, { targetMarginPct: 18, targetMarginByType: { townhouses: 22.5 } }).target).toBe(22.5);
    expect(townhouseWithDefaults({}).target).toBe(20);
  });

  it("keeps scenario values ahead of every default", () => {
    expect(townhouseWithDefaults({ dwellings: 4, mApprove: 6, architect: 1, salesTiming: "staged" })).toMatchObject({ mApprove: 6, architect: 1, salesTiming: "staged" });
  });

  it("exposes the approved defaults", () => {
    expect(TOWNHOUSE_DEFAULTS).toMatchObject({ dd: 8000, engineers: 35000, surveyor: 8000, reports: 25000, approval: 35000, rates: 5000, insur: 8000 });
  });
});

describe("townhouseToCore", () => {
  it("sells all by default", () => {
    expect(townhouseToCore(inputs)).toMatchObject({ dwellings: 4, sold: 4, salesTiming: "end" });
  });

  it("keeps N", () => {
    expect(townhouseToCore({ ...inputs, scenario: "Sell all but N, keep N", keep: 2 })).toMatchObject({ dwellings: 4, sold: 2 });
    expect(issues({ ...inputs, scenario: "Sell all but N, keep N", keep: 4 })).toEqual(["keep: must be a whole number from 1 to 3"]);
    expect(issues({ ...inputs, scenario: "Sell all but N, keep N" })).toEqual(["keep: must be a whole number from 1 to 3"]);
  });

  it("ignores keep and a sold count passed in when selling all", () => {
    expect(townhouseToCore({ ...inputs, keep: 2, sold: 1 })).toMatchObject({ sold: 4 });
  });

  it("refuses duplex exits, bad dwelling counts and bad timings together", () => {
    expect(issues({ ...inputs, scenario: "Sell both", dwellings: 2, salesTiming: "later" })).toEqual([
      "dwellings: must be a whole number from 3 to 12",
      'scenario: must be one of "Sell all", "Sell all but N, keep N"',
      "salesTiming: must be one of end, staged",
    ]);
  });

  it("needs a sales timing", () => {
    expect(issues({ ...inputs, salesTiming: undefined })).toEqual(["salesTiming: must be one of end, staged"]);
  });
});

describe("townhouseModule", () => {
  const core = townhouseToCore(inputs);

  it("runs the standards on all dwellings", () => {
    expect(townhouseModule.standards(site, core).map((t) => t.id)).toEqual(["permissibility", "siteArea", "sitePerDwelling", "frontage", "fsr", "height"]);
  });

  it("gates the quick screen on permissibility, site area, site area per dwelling and frontage", () => {
    const qc = townhouseModule.quickChecks(site, core, analyse(core));
    expect(qc.gating.map((t) => t.id)).toEqual(["permissibility", "siteArea", "sitePerDwelling", "frontage"]);
    expect(qc.other).toEqual([{ id: "saleEvidence", label: "Sale price evidence", status: "pass", detail: "Price override" }]);
  });
});
