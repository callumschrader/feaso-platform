import { DUTY_TABLES } from "./duty-tables.ts";
import { SALES_TIMINGS, type Comp, type CoreInputs } from "./types.ts";

/** Thrown when inputs are missing or invalid. `issues` lists every problem found. */
export class EngineInputError extends Error {
  readonly issues: string[];
  // No parameter properties: scripts run this file with Node's type stripping.
  constructor(issues: string[]) {
    super(`Invalid engine inputs: ${issues.join("; ")}`);
    this.issues = issues;
    this.name = "EngineInputError";
  }
}

/** Every numeric core input. All must be finite and ≥ 0. */
export const CORE_NUMBER_KEYS = [
  "purchase",
  "dutyOverride",
  "purchLegal",
  "dd",
  "architect",
  "engineers",
  "surveyor",
  "reports",
  "approval",
  "contrib",
  "services",
  "subdiv",
  "demo",
  "buildRate",
  "gfaEach",
  "dwellings",
  "sold",
  "external",
  "extras",
  "prelims",
  "hbcf",
  "lsl",
  "cont",
  "rates",
  "landTax",
  "insur",
  "mApprove",
  "mBuild",
  "mSell",
  "lvr",
  "rate",
  "estab",
  "target",
  "priceOverride",
  "agentPct",
  "marketing",
  "saleLegal",
] as const satisfies readonly (keyof CoreInputs)[];

const INTEGER_KEYS = ["dwellings", "sold", "mApprove", "mBuild", "mSell"] as const;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Strict check of core inputs: numbers must be real numbers (no strings, no
 * NaN), nothing is coerced or defaulted. Returns a clean copy holding only the
 * core keys. Throws `EngineInputError` listing every problem.
 */
export function validateCoreInputs(input: unknown): CoreInputs {
  if (!isObj(input)) throw new EngineInputError(["inputs must be an object"]);
  const issues: string[] = [];
  const out: Record<string, unknown> = {};

  for (const k of CORE_NUMBER_KEYS) {
    const v = input[k];
    if (v === undefined) issues.push(`${k}: missing`);
    else if (!isNum(v)) issues.push(`${k}: must be a number`);
    else if (v < 0) issues.push(`${k}: must not be negative`);
    else out[k] = v;
  }
  for (const k of INTEGER_KEYS) {
    const v = input[k];
    if (isNum(v) && !Number.isInteger(v)) issues.push(`${k}: must be a whole number`);
  }
  if (isNum(input.mBuild) && input.mBuild < 1) issues.push("mBuild: must be at least 1 month");
  if (isNum(input.dwellings) && input.dwellings < 1) issues.push("dwellings: must be at least 1");
  if (isNum(input.sold) && isNum(input.dwellings) && input.sold > input.dwellings) {
    issues.push("sold: can't exceed dwellings");
  }
  if (isNum(input.lvr) && input.lvr > 100) issues.push("lvr: can't exceed 100%");

  if (typeof input.dutyTable !== "string") issues.push("dutyTable: missing");
  else if (!DUTY_TABLES[input.dutyTable]) issues.push(`dutyTable: unknown table "${input.dutyTable}"`);
  else out.dutyTable = input.dutyTable;

  if (!Array.isArray(input.comps)) issues.push("comps: must be a list");
  else {
    out.comps = input.comps.map((c: unknown, i): Comp => {
      if (!isObj(c)) {
        issues.push(`comps[${i}]: must be an object`);
        return { p: 0 };
      }
      if (!isNum(c.p)) issues.push(`comps[${i}].p: must be a number`);
      for (const k of ["adj", "g"] as const) {
        if (c[k] !== undefined && !isNum(c[k])) issues.push(`comps[${i}].${k}: must be a number`);
      }
      if (isNum(c.g) && c.g < 0) issues.push(`comps[${i}].g: must not be negative`);
      const comp: Comp = { p: isNum(c.p) ? c.p : 0 };
      if (isNum(c.adj)) comp.adj = c.adj;
      if (isNum(c.g)) comp.g = c.g;
      return comp;
    });
  }

  // Optional: copied only when given, so inputs without it come out unchanged.
  if (input.salesTiming !== undefined) {
    if (!(SALES_TIMINGS as readonly unknown[]).includes(input.salesTiming)) issues.push(`salesTiming: must be one of ${SALES_TIMINGS.join(", ")}`);
    else out.salesTiming = input.salesTiming;
  }

  if (input.risk !== undefined) {
    const r = input.risk;
    const risk: Record<string, number> = {};
    for (const k of ["approvalCost", "constructionCost", "approvalMonths", "constructionMonths"] as const) {
      const v = isObj(r) ? r[k] : undefined;
      if (!isNum(v) || v < 0 || (k.endsWith("Months") && !Number.isInteger(v))) issues.push(`risk.${k}: must be a ${k.endsWith("Months") ? "whole " : ""}number, not negative`);
      else risk[k] = v;
    }
    out.risk = risk;
  }

  if (issues.length) throw new EngineInputError(issues);
  return out as unknown as CoreInputs;
}
