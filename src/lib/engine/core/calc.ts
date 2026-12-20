import { equityCashFlow, evenHardDraw, monthlyOutflows, projectCashFlow } from "./cashflow.ts";
import { compStats } from "./comps.ts";
import { costs } from "./costs.ts";
import { duty } from "./duty.ts";
import { averageFinance, establishmentFees, funding, type DebtAllocation } from "./finance.ts";
import { irr } from "./irr.ts";
import { revenue } from "./revenue.ts";
import { withRiskMonths } from "./risk.ts";
import { compoundingFinance, sCurveDraws } from "./s-curve.ts";
import {
  compoundingFinanceStaged,
  principalRepayment,
  settlementSchedule,
  stagedEquityCashFlow,
  stagedProceeds,
  stagedProjectCashFlow,
} from "./sales-timing.ts";
import type { CalcOverrides, CompStats, CoreInputs, DrawMethod, EngineOptions, RiskTotals } from "./types.ts";

/** One run of the model. Money keys match docs/benchmarks.json where they overlap. */
export interface CalcResult {
  drawMethod: DrawMethod;
  purchase: number;
  comps: CompStats;
  pricePerDwelling: number;
  dwellings: number;
  sold: number;
  gfa: number;
  months: number;

  transferDuty: number;
  landCost: number;
  softCosts: number;
  buildNet: number;
  hbcf: number;
  lsl: number;
  contingency: number;
  hardCosts: number;
  holding: number;
  preFinanceCost: number;

  debt: number;
  equity: number;
  /** Average method only: debt per cost group (null for the S-curve). */
  debtAllocation: DebtAllocation | null;
  interest: number;
  fees: number;
  financeTotal: number;
  totalDevelopmentCost: number;

  grossRevenue: number;
  soldRevenue: number;
  sellingCosts: number;
  gstMarginScheme: number;
  retainedValue: number;
  saleNet: number;
  netRevenue: number;

  profit: number;
  marginOnCost: number;
  marginOnRevenue: number;
  returnOnEquity: number;
  /** Keep-one exit: cost left in the kept dwelling(s) after sales. 0 when all are sold. */
  shortfall: number;

  projectIRR: number;
  equityIRR: number;
  projectCashFlow: number[];
  equityCashFlow: number[];
  /** Present only with staged sales (`salesTiming: "staged"`), so at-end results are unchanged. */
  staged?: StagedSales;
  /** Present only with allowances for checklist issues. `cost` is in `preFinanceCost`; the months are in `months`. */
  risk?: RiskTotals & { cost: number };
}

export interface StagedSales {
  /** Dwellings settling in each month 0..T. */
  settlements: number[];
  /** Sale proceeds (after selling costs and GST) received in each month 0..T. */
  proceeds: number[];
  /** Average method: interest saved by repaying principal before T. Null for the S-curve. */
  interestSaved: number | null;
}

/**
 * The model (calc-spec §3–§7). Inputs must already be validated. Mirrors the
 * reference tool's `calc` step for step, so results match it exactly when
 * `drawMethod` is "average".
 */
export function calc(inputs: CoreInputs, o: CalcOverrides = {}, options: EngineOptions = {}): CalcResult {
  const s = withRiskMonths(inputs);
  const drawMethod = options.drawMethod ?? "average";
  const P = o.purchase ?? s.purchase;
  const cs = compStats(s.comps);
  const price = (o.price ?? (s.priceOverride || cs.med)) * (o.pf || 1);
  const dutyV = s.dutyOverride && o.purchase == null ? s.dutyOverride : duty(P, s.dutyTable);

  const c = costs(s, P, dutyV, o.cf || 1);
  // Allowances are paid with their phase: approval with the soft costs, construction with the build.
  const paid = s.risk ? { ...c, soft: c.soft + s.risk.approvalCost, hard: c.hard + s.risk.constructionCost } : c;
  const f = funding(s, c.pre);
  const rev = revenue(s, price, P);

  const staged = s.salesTiming === "staged";
  const schedule = staged ? settlementSchedule(s.sold, s.mSell, c.T) : null;
  const proceeds = schedule ? stagedProceeds(rev.saleNet, s.sold, schedule) : null;

  let interest: number;
  let fees: number;
  let allocation: DebtAllocation | null;
  let outflows: number[];
  let interestSaved: number | null = null;
  if (drawMethod === "sCurve") {
    const draws = sCurveDraws(paid.hard, s.mBuild);
    outflows = monthlyOutflows(s, paid, (k) => draws[k - 1]);
    interest = proceeds
      ? compoundingFinanceStaged(outflows, proceeds, f.equity, f.r)
      : compoundingFinance(outflows, f.equity, f.r).interest;
    fees = establishmentFees(s, f.debt);
    allocation = null;
  } else {
    const a = averageFinance(s, paid, f);
    interest = a.interest;
    if (proceeds) {
      interestSaved = principalRepayment(f.debt, proceeds, f.r).interestSaved;
      interest -= interestSaved;
    }
    fees = a.fees;
    allocation = a.allocation;
    outflows = monthlyOutflows(s, paid, evenHardDraw(paid.hard, s.mBuild));
  }
  const finance = interest + fees;
  const tdc = c.pre + finance;
  const profit = rev.netRevenue - tdc;

  const pcf = proceeds ? stagedProjectCashFlow(outflows, proceeds, rev.retained) : projectCashFlow(outflows, rev.netRevenue);
  const ecf = proceeds
    ? stagedEquityCashFlow(outflows, proceeds, f.equity, rev.retained, f.debt + finance)
    : equityCashFlow(pcf, f.equity, rev.netRevenue, f.debt + finance);

  return {
    drawMethod,
    purchase: P,
    comps: cs,
    pricePerDwelling: price,
    dwellings: s.dwellings,
    sold: s.sold,
    gfa: c.gfa,
    months: c.T,
    transferDuty: dutyV,
    landCost: c.land,
    softCosts: c.soft,
    buildNet: c.buildNet,
    hbcf: c.hbcf,
    lsl: c.lsl,
    contingency: c.cont,
    hardCosts: c.hard,
    holding: c.holding,
    preFinanceCost: c.pre,
    debt: f.debt,
    equity: f.equity,
    debtAllocation: allocation,
    interest,
    fees,
    financeTotal: finance,
    totalDevelopmentCost: tdc,
    grossRevenue: rev.grv,
    soldRevenue: rev.soldGRV,
    sellingCosts: rev.salesCost,
    gstMarginScheme: rev.gst,
    retainedValue: rev.retained,
    saleNet: rev.saleNet,
    netRevenue: rev.netRevenue,
    profit,
    marginOnCost: profit / tdc,
    marginOnRevenue: profit / rev.grv,
    returnOnEquity: profit / f.equity,
    shortfall: s.sold < s.dwellings ? tdc - rev.saleNet : 0,
    projectIRR: irr(pcf),
    equityIRR: irr(ecf),
    projectCashFlow: pcf,
    equityCashFlow: ecf,
    ...(schedule && proceeds ? { staged: { settlements: schedule, proceeds, interestSaved } } : {}),
    ...(s.risk ? { risk: { cost: c.risk, ...s.risk } } : {}),
  };
}
