import { describe, expect, it } from "vitest";
import { EngineInputError } from "../core/validate.ts";
import { applyTownhouseProduct, DEFAULT_TOWNHOUSE_RATES, validateTownhouseProduct, type TownhouseProduct } from "./product.ts";

const product: TownhouseProduct = { dwellings: 4, layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: 4, baths: 3, cars: 2 };
const bigSite = { siteArea: 5000, maxFSR: 1 };

describe("applyTownhouseProduct", () => {
  it("gives the worked example's lines (4 strata terraces, Premium, 4 bed 3 bath)", () => {
    expect(applyTownhouseProduct(product, { siteArea: 1000, maxFSR: 0.6 })).toEqual({
      dwellings: 4,
      buildRate: 4100,
      gfaEach: 150, // 156 capped at floor(1000 × 0.6 / 4)
      subdiv: 25000,
      external: 77000,
      contrib: 60000,
      architect: 80000,
      services: 48000,
    });
  });

  it("rounds the build rate to $50 after the layout adjustment", () => {
    expect(applyTownhouseProduct({ ...product, layout: "Rear lane or battle-axe" }, bigSite).buildRate).toBe(4250); // 4,264 → 4,250
    expect(applyTownhouseProduct({ ...product, layout: "Two rows with central driveway" }, bigSite).buildRate).toBe(4350); // 4,346 → 4,350
    expect(applyTownhouseProduct({ ...product, quality: "Standard" }, bigSite).buildRate).toBe(3400);
    expect(applyTownhouseProduct({ ...product, quality: "Luxury" }, bigSite).buildRate).toBe(5000);
  });

  it("sizes dwellings by bedrooms plus 6 m² per bathroom over two, capped by FSR", () => {
    expect(applyTownhouseProduct({ ...product, beds: 3, baths: 2 }, bigSite).gfaEach).toBe(125);
    expect(applyTownhouseProduct({ ...product, beds: 5, baths: 4 }, bigSite).gfaEach).toBe(192);
    expect(applyTownhouseProduct({ ...product, dwellings: 7 }, { siteArea: 1000, maxFSR: 0.6 }).gfaEach).toBe(85); // floor(600 / 7)
  });

  it("scales title creation by lot for each title type", () => {
    expect(applyTownhouseProduct({ ...product, title: "Community", dwellings: 6 }, bigSite).subdiv).toBe(25000 + 3000 * 6);
    expect(applyTownhouseProduct({ ...product, title: "Torrens", dwellings: 3 }, bigSite).subdiv).toBe(30000 + 5000 * 3);
  });

  it("scales common works, contributions, architect and services with the dwelling count", () => {
    const l = applyTownhouseProduct({ ...product, dwellings: 12 }, bigSite);
    expect(l).toMatchObject({ dwellings: 12, external: 45000 + 96000, contrib: 220000, architect: 160000, services: 128000 });
    const three = applyTownhouseProduct({ ...product, dwellings: 3 }, bigSite);
    expect(three).toMatchObject({ external: 69000, contrib: 40000, architect: 70000, services: 38000 });
  });

  it("uses the rates it's given", () => {
    const rates = { ...DEFAULT_TOWNHOUSE_RATES, buildRates: { Standard: 3000, Premium: 3610, Luxury: 4000 } };
    expect(applyTownhouseProduct(product, bigSite, rates).buildRate).toBe(3600);
  });
});

describe("validateTownhouseProduct", () => {
  it("accepts 3 to 12 dwellings", () => {
    expect(validateTownhouseProduct({ ...product, dwellings: 3 }).dwellings).toBe(3);
    expect(validateTownhouseProduct({ ...product, dwellings: 12 }).dwellings).toBe(12);
  });

  it("refuses every bad selector at once", () => {
    try {
      validateTownhouseProduct({ dwellings: 2, layout: "Tower", title: "Freehold", quality: "Basic", beds: 2, baths: 5, cars: 3 });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EngineInputError);
      expect((e as EngineInputError).issues).toHaveLength(7);
    }
    expect(() => validateTownhouseProduct({ ...product, dwellings: 13 })).toThrow(/3 to 12/);
    expect(() => validateTownhouseProduct({ ...product, dwellings: 4.5 })).toThrow(/3 to 12/);
    expect(() => validateTownhouseProduct(null)).toThrow(/must be an object/);
  });
});
