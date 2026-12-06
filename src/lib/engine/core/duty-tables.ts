/**
 * NSW transfer duty tables, by financial year. Next year's indexation is a new
 * entry here (data), not a code change. Rates are decimals (0.0125 = 1.25%).
 */

export interface DutyBracket {
  /** The bracket applies to values strictly above this amount. */
  over: number;
  base: number;
  rate: number;
}

export interface DutyTable {
  label: string;
  /** Minimum duty payable. */
  minimum: number;
  /** Ascending by `over`; the first bracket starts at 0. */
  brackets: readonly DutyBracket[];
}

export const DUTY_TABLES: Readonly<Record<string, DutyTable>> = {
  "NSW-2026-27": {
    label: "NSW general rates from 1 July 2026",
    minimum: 20,
    brackets: [
      { over: 0, base: 0, rate: 0.0125 },
      { over: 18000, base: 225, rate: 0.015 },
      { over: 38000, base: 525, rate: 0.0175 },
      { over: 103000, base: 1662, rate: 0.035 },
      { over: 387000, base: 11602, rate: 0.045 },
      { over: 1290000, base: 52237, rate: 0.055 },
      { over: 3870000, base: 194137, rate: 0.07 },
    ],
  },
};

export const DEFAULT_DUTY_TABLE = "NSW-2026-27";
