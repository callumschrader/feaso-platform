/**
 * Compares the engine with the current tool's functions (docs/reference/
 * reference-engine.js, loaded unchanged) over many seeded random scenarios.
 * With the default (average) draw method the results must be identical.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { calc } from "./core/calc.ts";
import { breakEvenPrice, residualLandValue } from "./core/solvers.ts";
import { duty } from "./core/duty.ts";
import { duplexToCore } from "./duplex/index.ts";
import { duplexStandards } from "./duplex/standards.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type RefFn = (...a: any[]) => any;
const refSource = readFileSync(fileURLToPath(new URL("../../../docs/reference/reference-engine.js", import.meta.url)), "utf8");
const ref = vm.runInNewContext(`${refSource}\n;({ duty, compStats, irr, calc, solve, planTests })`, { Math, Array }) as Record<string, RefFn>;

/** mulberry32: small seeded PRNG so failures are reproducible. */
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

function randomScenario(seed: number) {
  const r = rng(seed);
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const money = (lo: number, hi: number) => Math.round(between(lo, hi));
  const pick = <T>(xs: readonly T[]) => xs[int(0, xs.length - 1)];
  const smallBuild = r() < 0.15; // exercise the LSL threshold
  const comps = Array.from({ length: int(0, 6) }, () => ({
    a: "comp",
    p: r() < 0.15 ? 0 : money(800000, 4000000),
    adj: r() < 0.5 ? 0 : int(-10, 10),
    g: r() < 0.5 ? 0 : int(100, 300),
  }));
  return {
    purchase: money(400000, 5000000),
    dutyOverride: r() < 0.2 ? money(10000, 300000) : 0,
    dutyTable: "NSW-2026-27",
    purchLegal: money(0, 10000),
    dd: money(0, 15000),
    architect: money(0, 100000),
    engineers: money(0, 50000),
    surveyor: money(0, 10000),
    reports: money(0, 30000),
    approval: money(0, 50000),
    contrib: money(0, 60000),
    services: money(0, 60000),
    subdiv: pick([18000, 30000]),
    demo: smallBuild ? money(0, 20000) : money(0, 80000),
    buildRate: smallBuild ? money(500, 1000) : money(2500, 6500),
    gfaEach: smallBuild ? int(40, 90) : int(100, 260),
    external: smallBuild ? money(0, 10000) : money(0, 150000),
    extras: pick([0, 75000, 150000]),
    prelims: between(0, 12),
    hbcf: between(0, 2),
    lsl: between(0, 0.5),
    cont: between(0, 15),
    rates: money(0, 10000),
    landTax: money(0, 30000),
    insur: money(0, 10000),
    mApprove: int(0, 8),
    mBuild: int(1, 20),
    mSell: int(0, 8),
    lvr: between(0, 95),
    rate: between(0, 15),
    estab: between(0, 3),
    target: between(10, 30),
    priceOverride: r() < 0.5 || !comps.some((c) => c.p > 0) ? money(1000000, 5000000) : 0,
    agentPct: between(0, 3),
    marketing: money(0, 50000),
    saleLegal: money(0, 6000),
    scenario: pick(["Sell both", "Sell one, keep one"] as const),
    comps,
  };
}

const KEY_MAP: Record<string, string> = {
  P: "purchase",
  price: "pricePerDwelling",
  gfa: "gfa",
  dutyV: "transferDuty",
  land: "landCost",
  soft: "softCosts",
  hard: "hardCosts",
  buildNet: "buildNet",
  hbcf: "hbcf",
  lsl: "lsl",
  cont: "contingency",
  holding: "holding",
  finance: "financeTotal",
  interest: "interest",
  fees: "fees",
  tdc: "totalDevelopmentCost",
  debt: "debt",
  eq: "equity",
  grv: "grossRevenue",
  soldGRV: "soldRevenue",
  salesCost: "sellingCosts",
  gst: "gstMarginScheme",
  retained: "retainedValue",
  netRev: "netRevenue",
  profit: "profit",
  moc: "marginOnCost",
  mog: "marginOnRevenue",
  T: "months",
  sold: "sold",
  roe: "returnOnEquity",
  shortfall: "shortfall",
  pirr: "projectIRR",
  eirr: "equityIRR",
};

const SEEDS = Array.from({ length: 500 }, (_, i) => i + 1);

describe("matches reference-engine.js exactly", () => {
  it("duty across the whole range", () => {
    for (let v = 0; v <= 6000000; v += 997) expect(duty(v, "NSW-2026-27")).toBe(ref.duty(v));
    for (const v of [18000, 38000, 103000, 387000, 1290000, 3870000]) {
      for (const d of [-1, 0, 1]) expect(duty(v + d, "NSW-2026-27")).toBe(ref.duty(v + d));
    }
  });

  it.each(SEEDS)("calc, seed %i", (seed) => {
    const s = randomScenario(seed);
    const mine = calc(duplexToCore(s));
    const theirs = ref.calc(s);
    for (const [rk, mk] of Object.entries(KEY_MAP)) {
      const a = (mine as unknown as Record<string, number>)[mk];
      expect(a, `${rk} → ${mk}`).toBe(theirs[rk]);
    }
    expect(mine.comps).toEqual(theirs.cs);
  });

  it.each(SEEDS.slice(0, 60))("residual land value, break-even and sensitivity, seed %i", (seed) => {
    const s = randomScenario(seed);
    const core = duplexToCore(s);
    const base = calc(core);
    const c = ref.calc(s);
    const tg = s.target / 100;
    const refRlv = ref.solve((p: number) => {
      const x = ref.calc(s, { purchase: p });
      return x.profit - tg * x.tdc;
    }, 0, Math.max(1, c.grv * 1.5));
    const refBe = ref.solve((p: number) => -ref.calc(s, { price: p }).profit, 0, Math.max(1, c.price * 3 || 5e6));
    expect(residualLandValue(core, base)).toBe(refRlv);
    expect(breakEvenPrice(core, base)).toBe(refBe);
    for (const pf of [-0.1, 0, 0.1]) {
      for (const cf of [-0.1, 0, 0.1]) {
        expect(calc(core, { pf: 1 + pf, cf: 1 + cf }).marginOnCost).toBe(ref.calc(s, { pf: 1 + pf, cf: 1 + cf }).moc);
      }
    }
  });

  it("covers the edge cases the random scenarios are meant to reach", () => {
    const all = SEEDS.map((seed) => {
      const s = randomScenario(seed);
      return { s, c: calc(duplexToCore(s)) };
    });
    expect(all.some(({ c }) => c.lsl === 0)).toBe(true);
    expect(all.some(({ s }) => s.mApprove === 0)).toBe(true);
    expect(all.some(({ s }) => s.mSell === 0)).toBe(true);
    expect(all.some(({ s }) => s.dutyOverride > 0)).toBe(true);
    expect(all.some(({ s }) => s.scenario === "Sell one, keep one")).toBe(true);
    expect(all.some(({ s }) => s.priceOverride === 0)).toBe(true);
    expect(all.some(({ c }) => c.gstMarginScheme === 0)).toBe(true);
    expect(all.some(({ c }) => c.profit < 0)).toBe(true);
    expect(all.some(({ c }) => Number.isNaN(c.equityIRR))).toBe(true);
  });

  it("standards tests, with the reference's proposed height", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const site = {
        siteArea: Math.round(300 + r() * 700),
        frontage: Math.round(8 + r() * 15),
        minLot: Math.round(300 + r() * 400),
        minFront: Math.round(10 + r() * 8),
        maxFSR: Math.round((0.4 + r() * 0.4) * 100) / 100,
        maxHt: [8, 8.5, 9, 9.5][Math.floor(r() * 4)],
        minSub: Math.round(200 + r() * 200),
        permit: (["Permitted", "Prohibited", "Check"] as const)[Math.floor(r() * 3)],
        zone: "R2",
      };
      const gfaEach = Math.round(100 + r() * 150);
      const htProp = Math.min(site.maxHt, 8.5);
      const theirs = ref.planTests({ ...site, gfaEach, htProp }) as [string, number, string][];
      const mine = duplexStandards({ ...site, proposedHeight: htProp }, gfaEach);
      const code = { pass: 1, fail: -1, unresolved: 0 } as const;
      expect(mine.map((t) => [t.label, code[t.status], t.detail])).toEqual(theirs);
    }
  });
});
