import type { CoreInputs } from "./types.ts";

/** Long service levy applies only when buildNet reaches this amount. */
export const LSL_THRESHOLD = 250000;

export interface Costs {
  gfa: number;
  land: number;
  soft: number;
  buildNet: number;
  hbcf: number;
  lsl: number;
  cont: number;
  hard: number;
  /** Total programme months (approve + build + sell). */
  T: number;
  /** Rates + land tax + insurance per year. */
  holdingPerYear: number;
  holding: number;
  /** Allowances for checklist issues: no contingency, preliminaries or levies on top, and not scaled by `cf`. */
  risk: number;
  /** Costs before finance. */
  pre: number;
}

const SOFT_KEYS = ["architect", "engineers", "surveyor", "reports", "approval", "contrib", "services", "subdiv"] as const;

/**
 * Development costs (calc-spec §4). `purchase` and `duty` are passed in so the
 * solvers can trial other prices; `cf` is the build-cost sensitivity factor.
 * The order of operations matches the reference tool exactly.
 */
export function costs(s: CoreInputs, purchase: number, duty: number, cf = 1): Costs {
  const gfa = s.dwellings * s.gfaEach;
  const land = purchase + duty + s.purchLegal + s.dd;
  const soft = SOFT_KEYS.reduce((a, k) => a + s[k], 0);
  const base = (gfa * s.buildRate + s.external + s.extras) * cf;
  const buildNet = base * (1 + s.prelims / 100) + s.demo;
  const hbcf = (buildNet * s.hbcf) / 100;
  const lsl = buildNet >= LSL_THRESHOLD ? (buildNet * s.lsl) / 100 : 0;
  const cont = (buildNet * s.cont) / 100;
  const hard = buildNet + hbcf + lsl + cont;
  const T = s.mApprove + s.mBuild + s.mSell;
  const holdingPerYear = s.rates + s.landTax + s.insur;
  const holding = (holdingPerYear * T) / 12;
  const risk = s.risk ? s.risk.approvalCost + s.risk.constructionCost : 0;
  const pre = land + soft + hard + holding + risk;
  return { gfa, land, soft, buildNet, hbcf, lsl, cont, hard, T, holdingPerYear, holding, risk, pre };
}
