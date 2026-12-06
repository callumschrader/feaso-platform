import type { Costs } from "./costs.ts";
import type { CoreInputs } from "./types.ts";

export interface DebtAllocation {
  /** Part of land funded by debt. */
  land: number;
  /** Part of soft costs + holding funded by debt. */
  softAndHolding: number;
  /** Part of hard costs funded by debt. */
  hard: number;
}

export interface Funding {
  debt: number;
  equity: number;
  /** Monthly interest rate (decimal). */
  r: number;
}

/** Debt is a share of pre-finance costs; equity is the rest (calc-spec §5). */
export function funding(s: CoreInputs, pre: number): Funding {
  const debt = (pre * s.lvr) / 100;
  return { debt, equity: pre - debt, r: s.rate / 100 / 12 };
}

/** Equity is used first: land, then soft + holding, then hard. */
export function allocateDebt(equity: number, land: number, softAndHolding: number, hard: number): DebtAllocation {
  let e = equity;
  const take = (x: number) => {
    const u = Math.min(e, x);
    e -= u;
    return x - u;
  };
  const dL = take(land);
  const dS = take(softAndHolding);
  const dH = take(hard);
  return { land: dL, softAndHolding: dS, hard: dH };
}

export interface AverageFinance {
  allocation: DebtAllocation;
  interest: number;
  fees: number;
}

/**
 * Current method: average draw, simple interest, capitalised.
 * Land is drawn for the whole programme, soft + holding from mid-approval,
 * hard from mid-build.
 */
export function averageFinance(s: CoreInputs, c: Costs, f: Funding): AverageFinance {
  const mA = s.mApprove;
  const mB = s.mBuild;
  const mS = s.mSell;
  const a = allocateDebt(f.equity, c.land, c.soft + c.holding, c.hard);
  const r = f.r;
  const interest = a.land * r * c.T + a.softAndHolding * r * (mA / 2 + mB + mS) + a.hard * r * (mB / 2 + mS);
  return { allocation: a, interest, fees: establishmentFees(s, f.debt) };
}

/** Establishment and line fees: a % of the debt. */
export function establishmentFees(s: CoreInputs, debt: number): number {
  return (debt * s.estab) / 100;
}
