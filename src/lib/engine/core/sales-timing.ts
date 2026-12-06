/**
 * Staged sales (calc-spec §9, `salesTiming: "staged"`, townhouses only).
 *
 * - Sold dwellings settle as whole dwellings, spread evenly over the selling
 *   months (mApprove + mBuild + 1 … T); any remainder settles in the last
 *   months. With no selling months everything settles at T.
 * - Each settlement brings in its share of the sale proceeds:
 *   saleNet × dwellings settled ÷ sold (selling costs, GST and marketing pro rata).
 * - Kept dwellings count at market value at T, as before.
 * - Proceeds repay the lender before equity sees anything.
 */

/** Dwellings settling in each month 0..T. */
export function settlementSchedule(sold: number, mSell: number, T: number): number[] {
  const out: number[] = Array(T + 1).fill(0);
  if (sold <= 0) return out;
  if (mSell <= 0) {
    out[T] = sold;
    return out;
  }
  const first = T - mSell + 1;
  const each = Math.floor(sold / mSell);
  const rem = sold % mSell;
  for (let i = 0; i < mSell; i++) out[first + i] = each + (i >= mSell - rem ? 1 : 0);
  return out;
}

/** Sale proceeds received in each month 0..T: saleNet shared by dwellings settled. */
export function stagedProceeds(saleNet: number, sold: number, schedule: readonly number[]): number[] {
  return schedule.map((k) => (sold > 0 ? (saleNet * k) / sold : 0));
}

export interface PrincipalRepayment {
  /** Principal repaid in each month 0..T. */
  repaid: number[];
  /** Interest no longer charged because principal was repaid before T. */
  interestSaved: number;
}

/**
 * Average draw method: proceeds repay loan principal first (never more than is
 * owed, never from a negative receipt). Principal repaid in month m stops
 * accruing simple interest for the remaining T − m months.
 */
export function principalRepayment(debt: number, proceeds: readonly number[], r: number): PrincipalRepayment {
  const T = proceeds.length - 1;
  let left = debt;
  let interestSaved = 0;
  const repaid = proceeds.map((p, m) => {
    const x = Math.max(0, Math.min(left, p));
    left -= x;
    interestSaved += x * r * (T - m);
    return x;
  });
  return { repaid, interestSaved };
}

/**
 * S-curve method with staged sales: equity pays costs first, debt the rest;
 * interest compounds monthly on the opening balance; each month's receipt then
 * reduces the balance (never below zero).
 */
export function compoundingFinanceStaged(outflows: readonly number[], receipts: readonly number[], equity: number, r: number): number {
  let left = equity;
  let balance = 0;
  let interest = 0;
  outflows.forEach((cost, m) => {
    if (m > 0) {
      const i = balance * r;
      interest += i;
      balance += i;
    }
    const e = Math.min(left, Math.max(0, cost));
    left -= e;
    balance += cost - e;
    balance -= Math.max(0, Math.min(balance, receipts[m]));
  });
  return interest;
}

/**
 * Equity cash flow with staged sales. Equity pays each month's costs until it
 * runs out (as at-end). Proceeds go to the lender until everything owed
 * (debt + interest + fees) is repaid; the surplus goes to equity. At T any
 * kept dwellings' value comes in and whatever is still owed is paid.
 */
export function stagedEquityCashFlow(
  outflows: readonly number[],
  proceeds: readonly number[],
  equity: number,
  retained: number,
  owed: number,
): number[] {
  const T = outflows.length - 1;
  let left = equity;
  let due = owed;
  return outflows.map((cost, m) => {
    const u = Math.min(left, Math.max(0, cost));
    left -= u;
    const cash = proceeds[m];
    const toLender = Math.max(0, Math.min(due, cash));
    due -= toLender;
    let v = -u + cash - toLender;
    if (m === T) v += retained - due;
    return v;
  });
}

/** Project cash flow with staged sales: costs out, proceeds in as they settle, kept value at T. */
export function stagedProjectCashFlow(outflows: readonly number[], proceeds: readonly number[], retained: number): number[] {
  const T = outflows.length - 1;
  return outflows.map((cost, m) => -cost + proceeds[m] + (m === T ? retained : 0));
}
