/**
 * Test-only fixture: the Earlwood benchmark site (docs/benchmarks.json) as core
 * inputs. Not used by the engine itself.
 */
import type { CoreInputs } from "./types.ts";

export function earlwood(overrides: Partial<CoreInputs> = {}): CoreInputs {
  return {
    purchase: 2100000,
    dutyOverride: 0,
    dutyTable: "NSW-2026-27",
    purchLegal: 3500,
    dd: 6000,
    architect: 60000,
    engineers: 25000,
    surveyor: 6000,
    reports: 15000,
    approval: 25000,
    contrib: 20000,
    services: 30000,
    subdiv: 30000,
    demo: 45000,
    buildRate: 3500,
    gfaEach: 154,
    dwellings: 2,
    sold: 2,
    external: 80000,
    extras: 0,
    prelims: 6,
    hbcf: 1.2,
    lsl: 0.25,
    cont: 7.5,
    rates: 4500,
    landTax: 12000,
    insur: 6000,
    mApprove: 3,
    mBuild: 10,
    mSell: 2,
    lvr: 70,
    rate: 8.5,
    estab: 1,
    target: 20,
    priceOverride: 2650000,
    agentPct: 2,
    marketing: 25000,
    saleLegal: 3500,
    comps: [
      { p: 2050000, adj: 0, g: 0 },
      { p: 2900000, adj: 0, g: 0 },
      { p: 2905000, adj: 0, g: 0 },
      { p: 3000000, adj: -7, g: 0 },
      { p: 2100000, adj: 3, g: 235 },
    ],
    ...overrides,
  };
}
