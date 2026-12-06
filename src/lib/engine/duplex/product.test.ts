import { describe, expect, it } from "vitest";
import { EngineInputError } from "../core/validate.ts";
import { applyDuplexProduct, type DuplexProduct, validateDuplexProduct } from "./product.ts";

const base: DuplexProduct = { type: "Attached side-by-side", title: "Torrens", quality: "Standard", beds: 4, baths: 2, cars: 1, pool: "None" };
const big = { siteArea: 1000, maxFSR: 0.5 };

describe("applyDuplexProduct", () => {
  it("sets the build rate from quality × type, rounded to $50", () => {
    expect(applyDuplexProduct(base, big).buildRate).toBe(3500);
    expect(applyDuplexProduct({ ...base, quality: "Premium", type: "Detached side-by-side" }, big).buildRate).toBe(4450); // 4452
    expect(applyDuplexProduct({ ...base, quality: "Luxury", type: "Front & back" }, big).buildRate).toBe(5600); // 5616
    expect(applyDuplexProduct({ ...base, quality: "Standard", type: "Detached side-by-side" }, big).buildRate).toBe(3700); // 3710
  });

  it("uses org build rates when given", () => {
    const rates = {
      buildRates: { Standard: 4000, Premium: 4200, Luxury: 5200 },
      typeAdj: { "Attached side-by-side": 1, "Detached side-by-side": 1.06, "Front & back": 1.08 },
    };
    expect(applyDuplexProduct(base, big, rates).buildRate).toBe(4000);
  });

  it("sets GFA from bedrooms plus 6 m² per bathroom over 2", () => {
    expect(applyDuplexProduct({ ...base, beds: 3 }, big).gfaEach).toBe(125);
    expect(applyDuplexProduct({ ...base, beds: 4, baths: 3 }, big).gfaEach).toBe(156);
    expect(applyDuplexProduct({ ...base, beds: 5, baths: 4 }, big).gfaEach).toBe(192);
  });

  it("caps GFA per dwelling at half the FSR area, rounded down", () => {
    expect(applyDuplexProduct({ ...base, beds: 5 }, { siteArea: 555, maxFSR: 0.55 }).gfaEach).toBe(152); // 152.625
  });

  it("sets subdivision cost by title and extras by pools", () => {
    expect(applyDuplexProduct(base, big)).toMatchObject({ subdiv: 30000, extras: 0 });
    expect(applyDuplexProduct({ ...base, title: "Strata", pool: "One" }, big)).toMatchObject({ subdiv: 18000, extras: 75000 });
    expect(applyDuplexProduct({ ...base, pool: "Both" }, big).extras).toBe(150000);
  });
});

describe("validateDuplexProduct", () => {
  it("accepts a valid product", () => {
    expect(validateDuplexProduct({ ...base, extra: 1 })).toEqual(base);
  });

  it("lists every bad selector", () => {
    try {
      validateDuplexProduct({ type: "Semi", title: "Community", quality: "Basic", beds: 6, baths: "2", cars: 3, pool: "Two" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EngineInputError);
      expect((e as EngineInputError).issues).toHaveLength(7);
    }
  });

  it("refuses a non-object", () => {
    expect(() => validateDuplexProduct(null)).toThrow(/product must be an object/);
  });
});
