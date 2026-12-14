/**
 * Everything the site screens do differently per development type (Phase 4c),
 * in one place. Pure and tested; runs in the browser (preview, forms) and on
 * the server (saving, results).
 *
 * The duplex entries reproduce exactly what the app did before townhouses, so
 * duplex requests, products and labels are unchanged.
 */
import type { OrgSettings } from "../engine/core/defaults.ts";
import { EngineInputError } from "../engine/core/validate.ts";
import { DUPLEX_EXITS, duplexWithDefaults } from "../engine/duplex/index.ts";
import {
  applyDuplexProduct,
  DEFAULT_DUPLEX_RATES,
  DUPLEX_TITLES,
  DUPLEX_TYPES,
  POOLS,
  QUALITIES,
  validateDuplexProduct,
  type DuplexRates,
} from "../engine/duplex/product.ts";
import { VARIABLE_TESTS } from "../engine/duplex/standards.ts";
import { TOWNHOUSE_EXITS, townhouseWithDefaults } from "../engine/townhouses/index.ts";
import {
  applyTownhouseProduct,
  DEFAULT_TOWNHOUSE_RATES,
  MAX_TOWNHOUSES,
  MIN_TOWNHOUSES,
  TOWNHOUSE_LAYOUTS,
  TOWNHOUSE_TITLES,
  validateTownhouseProduct,
  type TownhouseRates,
} from "../engine/townhouses/product.ts";
import { TOWNHOUSE_VARIABLE_TESTS } from "../engine/townhouses/standards.ts";
import { CONTROL_KEYS, TOWNHOUSE_CONTROL_KEYS, type ControlKey, type Json } from "./types.ts";

export const APP_DEV_TYPES = ["duplex", "townhouses"] as const;
export type AppDevType = (typeof APP_DEV_TYPES)[number];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** scenarios.dev_type → a type the app knows; null for anything else. No scenario counts as duplex (as before). */
export function devTypeOf(bundle: { scenario: { dev_type: string } | null }): AppDevType | null {
  const t = bundle.scenario?.dev_type ?? "duplex";
  return (APP_DEV_TYPES as readonly string[]).includes(t) ? (t as AppDevType) : null;
}

export type ProductField = { key: string; label: string; options: readonly string[] };

/** One line the product sets, as shown under "What the product sets". */
export type ProductLineRow = { key: string; label: string; kind: "money" | "rate" | "area" | "count" };

export type DevTypeConfig = {
  devType: AppDevType;
  /** Short name, e.g. for the Sites list. */
  label: string;
  scenarioName: string;
  exits: readonly string[];
  defaultExit: string;
  /** Planning controls shown and passed to the engine. */
  controlKeys: readonly ControlKey[];
  controlLabels: Record<string, string>;
  /** Tests a variation can be sought for. */
  variableTests: readonly string[];
  /** "Dual occupancy" / "Multi dwelling housing". */
  useName: string;
  productFields: readonly ProductField[];
  /** Product fields stored as text but read as whole numbers. */
  productNumberKeys: readonly string[];
  defaultProduct: Record<string, string>;
  /** Product fields the quick screen shows. */
  quickProductKeys: readonly string[];
  productLineRows: readonly ProductLineRow[];
  /** Extra inputs the Sales tab may change. */
  extraSaleInputs: readonly string[];
  salesIntro: string;
  /** Labels and notes for inputs that differ from the duplex wording. */
  inputLabels: Record<string, string>;
  inputHints: Record<string, string>;
  /** Fills gaps in scenario inputs (scenario → type defaults → org → spec). */
  withDefaults(partial: Record<string, unknown>, org: OrgSettings): Record<string, unknown>;
  validateProduct(typed: Record<string, unknown>): unknown;
  /**
   * The inputs a product sets. GFA is capped at the FSR share once the site
   * area and max FSR are known; until then it isn't capped.
   */
  productLines(typed: Record<string, unknown>, siteArea: number | null, maxFSR: number | null, orgDefaults: Json): Record<string, number>;
};

const pick = <K extends string>(keys: readonly K[], src: Record<string, unknown>, dflt: Record<K, number>) =>
  Object.fromEntries(keys.map((k) => [k, finite(src[k]) ? src[k] : dflt[k]])) as Record<K, number>;

/** Org build rates and duplex type adjustments (organisations.defaults), falling back to the spec defaults. */
export function duplexRatesFrom(defaults: Json): DuplexRates {
  const d = isObj(defaults) ? defaults : {};
  const br = isObj(d.buildRates) && isObj(d.buildRates.duplex) ? d.buildRates.duplex : {};
  const ta = isObj(d.typeAdj) ? d.typeAdj : {};
  return { buildRates: pick(QUALITIES, br, DEFAULT_DUPLEX_RATES.buildRates), typeAdj: pick(DUPLEX_TYPES, ta, DEFAULT_DUPLEX_RATES.typeAdj) };
}

/** Org townhouse build rates (`buildRates.townhouses`) and layout adjustments (`layoutAdj`), else the defaults. */
export function townhouseRatesFrom(defaults: Json): TownhouseRates {
  const d = isObj(defaults) ? defaults : {};
  const br = isObj(d.buildRates) && isObj(d.buildRates.townhouses) ? d.buildRates.townhouses : {};
  const la = isObj(d.layoutAdj) ? d.layoutAdj : {};
  return { buildRates: pick(QUALITIES, br, DEFAULT_TOWNHOUSE_RATES.buildRates), layoutAdj: pick(TOWNHOUSE_LAYOUTS, la, DEFAULT_TOWNHOUSE_RATES.layoutAdj) };
}

const uncapped = (siteArea: number | null, maxFSR: number | null) =>
  siteArea !== null && maxFSR !== null ? { siteArea, maxFSR } : { siteArea: 1, maxFSR: Number.MAX_SAFE_INTEGER };

const SHARED_CONTROL_LABELS = { minFront: "Min frontage", maxFSR: "Max FSR", maxHt: "Max height" };

const DUPLEX: DevTypeConfig = {
  devType: "duplex",
  label: "Duplex",
  scenarioName: "Duplex – sell both",
  exits: DUPLEX_EXITS,
  defaultExit: "Sell both",
  controlKeys: CONTROL_KEYS,
  controlLabels: { minLot: "Min lot size for dual occupancy", ...SHARED_CONTROL_LABELS, maxFSR: "Max FSR (dual occupancy, whole site)", minSub: "Min subdivision lot (each)" },
  variableTests: VARIABLE_TESTS,
  useName: "Dual occupancy",
  productFields: [
    { key: "type", label: "Dwelling type", options: DUPLEX_TYPES },
    { key: "title", label: "Title", options: DUPLEX_TITLES },
    { key: "quality", label: "Finish level", options: QUALITIES },
    { key: "beds", label: "Bedrooms (each)", options: ["3", "4", "5"] },
    { key: "baths", label: "Bathrooms (each)", options: ["2", "3", "4"] },
    { key: "cars", label: "Car spaces (each)", options: ["1", "2"] },
    { key: "pool", label: "Pools", options: POOLS },
  ],
  productNumberKeys: ["beds", "baths", "cars"],
  defaultProduct: { type: "Attached side-by-side", title: "Torrens", quality: "Premium", beds: "4", baths: "3", cars: "1", pool: "None" },
  quickProductKeys: ["quality", "beds"],
  productLineRows: [
    { key: "buildRate", label: "Build rate", kind: "rate" },
    { key: "gfaEach", label: "GFA per dwelling", kind: "area" },
    { key: "subdiv", label: "Subdivision", kind: "money" },
    { key: "extras", label: "Pools & extras", kind: "money" },
  ],
  extraSaleInputs: [],
  salesIntro:
    "Recent sales of new or near-new duplexes and semis nearby, ideally within 12 months and 1.5 km. Adjust % normalises each sale to your product (+ if your dwelling is better).",
  inputLabels: {},
  inputHints: {},
  withDefaults: (partial, org) => duplexWithDefaults(partial, org) as Record<string, unknown>,
  validateProduct: (typed) => validateDuplexProduct(typed),
  productLines(typed, siteArea, maxFSR, orgDefaults) {
    const p = validateDuplexProduct(typed);
    return { ...applyDuplexProduct(p, uncapped(siteArea, maxFSR), duplexRatesFrom(orgDefaults)) };
  },
};

const TOWNHOUSE_COUNTS = Array.from({ length: MAX_TOWNHOUSES - MIN_TOWNHOUSES + 1 }, (_, i) => String(MIN_TOWNHOUSES + i));

const TOWNHOUSES: DevTypeConfig = {
  devType: "townhouses",
  label: "Townhouses",
  scenarioName: "Townhouses – sell all",
  exits: TOWNHOUSE_EXITS,
  defaultExit: "Sell all",
  controlKeys: TOWNHOUSE_CONTROL_KEYS,
  controlLabels: {
    minLot: "Min lot size for multi dwelling housing",
    sitePerDwelling: "Min site area per dwelling (blank if none)",
    ...SHARED_CONTROL_LABELS,
    minSub: "Min subdivision lot (Torrens only)",
  },
  variableTests: TOWNHOUSE_VARIABLE_TESTS,
  useName: "Multi dwelling housing",
  productFields: [
    { key: "dwellings", label: "Dwellings", options: TOWNHOUSE_COUNTS },
    { key: "layout", label: "Layout", options: TOWNHOUSE_LAYOUTS },
    { key: "title", label: "Title", options: TOWNHOUSE_TITLES },
    { key: "quality", label: "Finish level", options: QUALITIES },
    { key: "beds", label: "Bedrooms (each)", options: ["3", "4", "5"] },
    { key: "baths", label: "Bathrooms (each)", options: ["2", "3", "4"] },
    { key: "cars", label: "Car spaces (each)", options: ["1", "2"] },
  ],
  productNumberKeys: ["dwellings", "beds", "baths", "cars"],
  defaultProduct: { dwellings: "4", layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: "4", baths: "3", cars: "2" },
  quickProductKeys: ["dwellings", "quality", "beds"],
  productLineRows: [
    { key: "dwellings", label: "Dwellings", kind: "count" },
    { key: "buildRate", label: "Build rate", kind: "rate" },
    { key: "gfaEach", label: "GFA per dwelling", kind: "area" },
    { key: "subdiv", label: "Title creation", kind: "money" },
    { key: "external", label: "Common driveway & landscaping", kind: "money" },
    { key: "contrib", label: "Contributions", kind: "money" },
    { key: "architect", label: "Architect & design", kind: "money" },
    { key: "services", label: "Services", kind: "money" },
  ],
  extraSaleInputs: ["keep", "salesTiming"],
  salesIntro:
    "Recent sales of new or near-new townhouses and terraces nearby, ideally within 12 months and 1.5 km. Adjust % normalises each sale to your product (+ if your dwelling is better).",
  inputLabels: {
    subdiv: "Title creation (strata, community or Torrens)",
    external: "Common driveway, landscaping & site works",
    extras: "Extras",
  },
  inputHints: {
    contrib: "$20,000 per additional dwelling by default: check the council's contributions plan",
    landTax: "Depends on the owning entity (company vs trust)",
  },
  withDefaults: (partial, org) => townhouseWithDefaults(partial, org) as Record<string, unknown>,
  validateProduct: (typed) => validateTownhouseProduct(typed),
  productLines(typed, siteArea, maxFSR, orgDefaults) {
    const p = validateTownhouseProduct(typed);
    return { ...applyTownhouseProduct(p, uncapped(siteArea, maxFSR), townhouseRatesFrom(orgDefaults)) };
  },
};

export const DEV_TYPE_CONFIG: Readonly<Record<AppDevType, DevTypeConfig>> = { duplex: DUPLEX, townhouses: TOWNHOUSES };

/** The config for a site; unknown types read as duplex for labels (results still refuse them). */
export function configFor(devType: AppDevType | null | undefined): DevTypeConfig {
  return DEV_TYPE_CONFIG[devType ?? "duplex"] ?? DUPLEX;
}

/** Product jsonb (text fields, as imported) → typed product for the engine, and the stored form. */
export function productFromJson(p: Json | undefined, devType: AppDevType = "duplex"): { typed: Record<string, unknown>; stored: Record<string, string> } {
  const cfg = configFor(devType);
  const o = isObj(p) ? p : {};
  const s = (k: string) => (typeof o[k] === "string" || typeof o[k] === "number" ? String(o[k]) : "");
  const stored = Object.fromEntries(cfg.productFields.map(({ key }) => [key, s(key)]));
  const int = (v: string) => (/^\d+$/.test(v) ? Number(v) : v);
  const typed: Record<string, unknown> = { ...stored };
  for (const k of cfg.productNumberKeys) typed[k] = int(stored[k]);
  return { typed, stored };
}

/** The product's issues in plain words, or none. */
export function productIssues(stored: Record<string, string>, devType: AppDevType): string[] {
  try {
    configFor(devType).validateProduct(productFromJson(stored, devType).typed);
    return [];
  } catch (e) {
    if (!(e instanceof EngineInputError)) throw e;
    return e.issues.map((i) => `Product: ${i.replace(/^product\./, "")}`);
  }
}
