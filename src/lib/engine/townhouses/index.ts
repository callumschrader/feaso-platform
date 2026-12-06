/**
 * Townhouse module (multi dwelling housing, 3–12 dwellings): sell all, or sell
 * all but N and keep N; sales at the end (default) or staged over the selling
 * months (calc-spec §9, §10).
 */
import { orgDefaults, SPEC_DEFAULTS, type OrgSettings } from "../core/defaults.ts";
import type { DevTypeModule } from "../core/module.ts";
import { saleEvidenceCheck } from "../core/standards-marks.ts";
import { SALES_TIMINGS, type CoreInputs, type SalesTiming } from "../core/types.ts";
import { EngineInputError, validateCoreInputs } from "../core/validate.ts";
import {
  ARCHITECT_COST,
  COMMON_WORKS,
  CONTRIB_PER_ADDITIONAL_DWELLING,
  MAX_TOWNHOUSES,
  MIN_TOWNHOUSES,
  scaled,
  SERVICES_COST,
  TITLE_COST,
} from "./product.ts";
import { townhouseStandards, validateTownhouseSite, type TownhouseSite } from "./standards.ts";

export const TOWNHOUSE_EXITS = ["Sell all", "Sell all but N, keep N"] as const;
export type TownhouseExit = (typeof TOWNHOUSE_EXITS)[number];

/** Townhouse scenario inputs: core inputs without `sold`, plus the exit, how many are kept and the sales timing. */
export type TownhouseInputs = Omit<CoreInputs, "sold" | "salesTiming"> & {
  scenario: TownhouseExit;
  /** Dwellings kept (only with "Sell all but N, keep N"): 1 to dwellings − 1. */
  keep?: number;
  salesTiming: SalesTiming;
};

/**
 * Townhouse defaults (Phase 4c, approved placeholders). They take precedence
 * over the organisation's general settings, which are sized for duplexes
 * (e.g. its 3/10/2 programme).
 */
export const TOWNHOUSE_DEFAULTS = {
  scenario: "Sell all",
  salesTiming: "end",
  mApprove: 4,
  mBuild: 12,
  mSell: 3,
  dd: 8000,
  engineers: 35000,
  surveyor: 8000,
  reports: 25000,
  approval: 35000,
  demo: 45000,
  marketing: 40000,
  rates: 5000,
  /** Depends on the owning entity (company vs trust): check per deal. */
  landTax: 18000,
  insur: 8000,
} as const;

/** Title assumed for the `subdiv` default when the product hasn't set it. */
export const DEFAULT_TOWNHOUSE_TITLE = "Strata";

/** Cost lines that scale with the dwelling count (product lines; the app normally stores them). */
const SCALED_KEYS = ["architect", "services", "contrib", "external", "subdiv"] as const;

/**
 * Fills missing inputs: scenario → townhouse defaults → org settings → spec
 * defaults. The target is the org's townhouse target when set, else its
 * general target. When `dwellings` is a valid count, the cost lines that scale
 * with it default to the product rules (subdivision for strata title);
 * otherwise they're left missing rather than taking duplex-sized defaults.
 */
export function townhouseWithDefaults<T extends object>(partial: T, org: OrgSettings = {}): T & Partial<TownhouseInputs> {
  const out: Record<string, unknown> = { ...SPEC_DEFAULTS, comps: [], ...orgDefaults(org), ...TOWNHOUSE_DEFAULTS };
  const townhouseTarget = org.targetMarginByType?.townhouses;
  if (townhouseTarget !== undefined) out.target = townhouseTarget;
  for (const k of SCALED_KEYS) delete out[k];
  const n = (partial as { dwellings?: unknown }).dwellings;
  if (typeof n === "number" && Number.isInteger(n) && n >= MIN_TOWNHOUSES && n <= MAX_TOWNHOUSES) {
    Object.assign(out, {
      architect: scaled(ARCHITECT_COST, n),
      services: scaled(SERVICES_COST, n),
      contrib: CONTRIB_PER_ADDITIONAL_DWELLING * (n - 1),
      external: scaled(COMMON_WORKS, n),
      subdiv: scaled(TITLE_COST[DEFAULT_TOWNHOUSE_TITLE], n),
    });
  }
  for (const [k, v] of Object.entries(partial)) if (v !== undefined) out[k] = v;
  return out as T & Partial<TownhouseInputs>;
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** Maps townhouse inputs to core inputs: checks the dwelling count, exit, kept dwellings and sales timing. */
export function townhouseToCore(inputs: unknown): CoreInputs {
  const x = (typeof inputs === "object" && inputs !== null ? inputs : {}) as Record<string, unknown>;
  const issues: string[] = [];
  const n = x.dwellings;
  const nOk = isInt(n) && n >= MIN_TOWNHOUSES && n <= MAX_TOWNHOUSES;
  if (!nOk) issues.push(`dwellings: must be a whole number from ${MIN_TOWNHOUSES} to ${MAX_TOWNHOUSES}`);
  const exitOk = (TOWNHOUSE_EXITS as readonly unknown[]).includes(x.scenario);
  if (!exitOk) issues.push(`scenario: must be one of ${TOWNHOUSE_EXITS.map((e) => `"${e}"`).join(", ")}`);
  let sold = nOk ? n : MIN_TOWNHOUSES;
  if (x.scenario === "Sell all but N, keep N") {
    const keep = x.keep;
    if (!isInt(keep) || keep < 1 || (nOk && keep > n - 1)) issues.push(`keep: must be a whole number from 1 to ${nOk ? n - 1 : "dwellings − 1"}`);
    else if (nOk) sold = n - keep;
  }
  if (!(SALES_TIMINGS as readonly unknown[]).includes(x.salesTiming)) issues.push(`salesTiming: must be one of ${SALES_TIMINGS.join(", ")}`);

  let core: CoreInputs | undefined;
  try {
    core = validateCoreInputs({ ...x, dwellings: nOk ? n : MIN_TOWNHOUSES, sold });
  } catch (e) {
    if (!(e instanceof EngineInputError)) throw e;
    issues.push(...e.issues.filter((i) => !i.startsWith("salesTiming:")));
  }
  if (issues.length || !core) throw new EngineInputError(issues);
  return core;
}

/** Quick-screen tests that make it No-go when they fail. */
const QUICK_GATING = new Set(["permissibility", "siteArea", "sitePerDwelling", "frontage"]);

export const townhouseModule: DevTypeModule<TownhouseSite> = {
  devType: "townhouses",
  label: "Townhouses (multi dwelling housing)",
  exits: TOWNHOUSE_EXITS,
  toCoreInputs: townhouseToCore,
  validateSite: validateTownhouseSite,
  standards: (site, inputs) => townhouseStandards(site, inputs.dwellings, inputs.gfaEach),
  quickChecks(site, inputs, analysis) {
    const gating = townhouseStandards(site, inputs.dwellings, inputs.gfaEach).filter((t) => QUICK_GATING.has(t.id));
    return { gating, other: [saleEvidenceCheck(inputs, analysis)] };
  },
};
