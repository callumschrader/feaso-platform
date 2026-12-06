/**
 * Property tests (calc-spec §11): a higher sale price never reduces profit; a
 * higher build rate never increases it. Seeded sweeps, no extra dependency.
 */
import { describe, expect, it } from "vitest";
import { calc } from "./core/calc.ts";
import { earlwood } from "./core/test-inputs.ts";
import type { CoreInputs, DrawMethod } from "./core/types.ts";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scenario(seed: number): CoreInputs {
  const r = rng(seed);
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const dwellings = r() < 0.7 ? 2 : int(3, 8);
  return earlwood({
    purchase: Math.round(between(500000, 4000000)),
    dwellings,
    sold: r() < 0.7 ? dwellings : dwellings - 1,
    mApprove: int(0, 6),
    mBuild: int(1, 18),
    mSell: int(0, 6),
    lvr: between(0, 90),
    rate: between(0, 14),
    agentPct: between(0, 3),
    external: Math.round(between(0, 150000)),
    gfaEach: int(40, 250),
  });
}

const METHODS: DrawMethod[] = ["average", "sCurve"];

/** Townhouse-shaped scenarios (3–12 dwellings, some kept) with staged sales. */
function stagedScenario(seed: number): CoreInputs {
  const r = rng(seed * 7919);
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const dwellings = int(3, 12);
  return { ...scenario(seed), dwellings, sold: r() < 0.7 ? dwellings : dwellings - int(1, 2), mSell: int(0, 8), salesTiming: "staged" };
}

describe.each(METHODS)("properties (%s draw)", (drawMethod) => {
  it("a higher sale price never reduces profit", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = scenario(seed);
      let prev = -Infinity;
      for (let price = 0; price <= 6000000; price += 250000) {
        const p = calc(s, { price }, { drawMethod }).profit;
        expect(p).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = p;
      }
    }
  });

  it("a higher build rate never increases profit (including across the LSL threshold)", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = scenario(seed);
      let prev = Infinity;
      for (let buildRate = 0; buildRate <= 8000; buildRate += 125) {
        const p = calc({ ...s, buildRate }, {}, { drawMethod }).profit;
        expect(p).toBeLessThanOrEqual(prev + 1e-6);
        prev = p;
      }
    }
  });
});

describe.each(METHODS)("properties with staged sales (%s draw)", (drawMethod) => {
  it("a higher sale price never reduces profit", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = stagedScenario(seed);
      let prev = -Infinity;
      for (let price = 0; price <= 6000000; price += 250000) {
        const p = calc(s, { price }, { drawMethod }).profit;
        expect(p).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = p;
      }
    }
  });

  it("a higher build rate never increases profit", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = stagedScenario(seed);
      let prev = Infinity;
      for (let buildRate = 0; buildRate <= 8000; buildRate += 125) {
        const p = calc({ ...s, buildRate }, {}, { drawMethod }).profit;
        expect(p).toBeLessThanOrEqual(prev + 1e-6);
        prev = p;
      }
    }
  });

  it("never gives less profit than selling at the end", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = stagedScenario(seed);
      const end = calc({ ...s, salesTiming: "end" }, {}, { drawMethod }).profit;
      expect(calc(s, {}, { drawMethod }).profit).toBeGreaterThanOrEqual(end - 1e-6);
    }
  });
});

describe("S-curve versus average draw", () => {
  it("gives interest within 25% of the average method for a typical deal", () => {
    const avg = calc(earlwood());
    const sc = calc(earlwood(), {}, { drawMethod: "sCurve" });
    expect(sc.interest).toBeGreaterThan(0);
    expect(Math.abs(sc.interest - avg.interest) / avg.interest).toBeLessThan(0.25);
  });
});
