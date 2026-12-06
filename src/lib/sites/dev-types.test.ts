import { describe, expect, it } from "vitest";
import { configFor, devTypeOf, duplexRatesFrom, productFromJson, productIssues, townhouseRatesFrom } from "./dev-types";
import { ORG_DEFAULTS } from "./test-bundle";

describe("devTypeOf", () => {
  it("reads the scenario's type; no scenario counts as duplex; unknown types are null", () => {
    expect(devTypeOf({ scenario: { dev_type: "townhouses" } })).toBe("townhouses");
    expect(devTypeOf({ scenario: { dev_type: "duplex" } })).toBe("duplex");
    expect(devTypeOf({ scenario: null })).toBe("duplex");
    expect(devTypeOf({ scenario: { dev_type: "apartments" } })).toBeNull();
  });
});

describe("duplex config (unchanged from before 4c)", () => {
  const d = configFor("duplex");
  it("keeps the duplex defaults, exits, controls and wording", () => {
    expect(d.defaultProduct).toEqual({ type: "Attached side-by-side", title: "Torrens", quality: "Premium", beds: "4", baths: "3", cars: "1", pool: "None" });
    expect(d.defaultExit).toBe("Sell both");
    expect(d.scenarioName).toBe("Duplex – sell both");
    expect(d.controlKeys).toEqual(["minLot", "minFront", "maxFSR", "maxHt", "minSub"]);
    expect(d.variableTests).toEqual(["siteArea", "frontage", "fsr", "height", "subdivision"]);
    expect(d.controlLabels.minLot).toBe("Min lot size for dual occupancy");
    expect(d.extraSaleInputs).toEqual([]);
  });

  it("reads the product in the same key order as before", () => {
    expect(Object.keys(productFromJson({ pool: "None", type: "Front & back" }).stored)).toEqual(["type", "title", "quality", "beds", "baths", "cars", "pool"]);
  });

  it("sets the same product lines as before", () => {
    const typed = productFromJson(d.defaultProduct).typed;
    expect(d.productLines(typed, 600, 0.5, ORG_DEFAULTS)).toEqual({ buildRate: 4200, gfaEach: 150, subdiv: 30000, extras: 0 });
  });
});

describe("townhouse config", () => {
  const t = configFor("townhouses");

  it("has the townhouse controls, tests, exits and default product", () => {
    expect(t.controlKeys).toEqual(["minLot", "sitePerDwelling", "minFront", "maxFSR", "maxHt", "minSub"]);
    expect(t.variableTests).toContain("sitePerDwelling");
    expect(t.exits).toEqual(["Sell all", "Sell all but N, keep N"]);
    expect(t.defaultProduct).toMatchObject({ dwellings: "4", title: "Strata" });
    expect(t.productFields.find((f) => f.key === "dwellings")!.options).toEqual(["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
    expect(t.extraSaleInputs).toEqual(["keep", "salesTiming"]);
  });

  it("notes land tax and contributions", () => {
    expect(t.inputHints.landTax).toMatch(/company vs trust/);
    expect(t.inputHints.contrib).toMatch(/contributions plan/);
  });

  it("reads dwellings, beds, baths and cars as whole numbers", () => {
    expect(productFromJson(t.defaultProduct, "townhouses").typed).toMatchObject({ dwellings: 4, beds: 4, baths: 3, cars: 2, layout: "Terraces facing street" });
  });

  it("sets the worked example's lines, capped at the FSR share once it's known", () => {
    const typed = productFromJson(t.defaultProduct, "townhouses").typed;
    expect(t.productLines(typed, 1000, 0.6, ORG_DEFAULTS)).toEqual({
      dwellings: 4,
      buildRate: 4100,
      gfaEach: 150,
      subdiv: 25000,
      external: 77000,
      contrib: 60000,
      architect: 80000,
      services: 48000,
    });
    expect(t.productLines(typed, 1000, null, ORG_DEFAULTS).gfaEach).toBe(156);
  });

  it("uses the organisation's townhouse rates and layout adjustments", () => {
    const typed = productFromJson({ ...t.defaultProduct, layout: "Two rows with central driveway" }, "townhouses").typed;
    const org = { buildRates: { townhouses: { Standard: 3000, Premium: 4000, Luxury: 5000 } }, layoutAdj: { "Two rows with central driveway": 1.1 } };
    expect(t.productLines(typed, 1000, 1, org).buildRate).toBe(4400);
  });
});

describe("rates from the organisation defaults", () => {
  it("falls back to the defaults for anything missing or malformed", () => {
    expect(townhouseRatesFrom(null).buildRates).toEqual({ Standard: 3400, Premium: 4100, Luxury: 5000 });
    expect(townhouseRatesFrom({ buildRates: { townhouses: { Premium: "x" } } }).buildRates.Premium).toBe(4100);
    expect(townhouseRatesFrom({ layoutAdj: { "Rear lane or battle-axe": 1.1 } }).layoutAdj["Rear lane or battle-axe"]).toBe(1.1);
    expect(duplexRatesFrom(null).buildRates.Premium).toBe(4200);
  });
});

describe("productIssues", () => {
  it("lists problems in plain words, or none", () => {
    expect(productIssues(configFor("townhouses").defaultProduct, "townhouses")).toEqual([]);
    expect(productIssues({ ...configFor("townhouses").defaultProduct, dwellings: "2" }, "townhouses")).toEqual(["Product: dwellings: must be a whole number from 3 to 12"]);
    expect(productIssues(configFor("townhouses").defaultProduct, "duplex").length).toBeGreaterThan(0);
  });
});
