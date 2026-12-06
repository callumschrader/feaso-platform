/**
 * Townhouse product rules (calc-spec §10; defaults approved for Phase 4c,
 * placeholders until the owner revises them): selectors → build rate, GFA per
 * dwelling (capped at FSR), dwellings and the cost lines that scale with them.
 */
import { EngineInputError } from "../core/validate.ts";
import { GFA_BY_BEDS, GFA_PER_EXTRA_BATH, QUALITIES, type Quality } from "../duplex/product.ts";

export const TOWNHOUSE_LAYOUTS = ["Terraces facing street", "Rear lane or battle-axe", "Two rows with central driveway"] as const;
export const TOWNHOUSE_TITLES = ["Strata", "Community", "Torrens"] as const;
export const MIN_TOWNHOUSES = 3;
export const MAX_TOWNHOUSES = 12;

export type TownhouseLayout = (typeof TOWNHOUSE_LAYOUTS)[number];
export type TownhouseTitle = (typeof TOWNHOUSE_TITLES)[number];

export interface TownhouseProduct {
  /** 3–12 */
  dwellings: number;
  layout: TownhouseLayout;
  title: TownhouseTitle;
  quality: Quality;
  /** 3–5 */
  beds: number;
  /** 2–4 */
  baths: number;
  /** 1–2 (no cost effect) */
  cars: number;
}

/** Build rates $/m² by quality and layout adjustments (org defaults `buildRates.townhouses`, else these). */
export interface TownhouseRates {
  buildRates: Record<Quality, number>;
  layoutAdj: Record<TownhouseLayout, number>;
}

export const DEFAULT_TOWNHOUSE_RATES: TownhouseRates = {
  buildRates: { Standard: 3400, Premium: 4100, Luxury: 5000 },
  layoutAdj: { "Terraces facing street": 1, "Rear lane or battle-axe": 1.04, "Two rows with central driveway": 1.06 },
};

/** A cost of `base` plus `each` per unit. */
export interface Scaled {
  base: number;
  each: number;
}

export const scaled = (c: Scaled, n: number) => c.base + c.each * n;

/** Title creation (→ `subdiv`): base + per lot. */
export const TITLE_COST: Readonly<Record<TownhouseTitle, Scaled>> = {
  Strata: { base: 15000, each: 2500 },
  Community: { base: 25000, each: 3000 },
  Torrens: { base: 30000, each: 5000 },
};
/** Common driveway and landscaping (→ `external`): base + per dwelling. */
export const COMMON_WORKS: Scaled = { base: 45000, each: 8000 };
/** Contributions (→ `contrib`) per additional dwelling, i.e. × (dwellings − 1). Check each site against the council's contributions plan. */
export const CONTRIB_PER_ADDITIONAL_DWELLING = 20000;
/** Architect: base + per dwelling ($80,000 at 4 dwellings). */
export const ARCHITECT_COST: Scaled = { base: 40000, each: 10000 };
/** Services (water, sewer, power connections): base + per dwelling ($48,000 at 4 dwellings). */
export const SERVICES_COST: Scaled = { base: 8000, each: 10000 };

/** The inputs a product sets. */
export interface TownhouseProductLines {
  dwellings: number;
  buildRate: number;
  gfaEach: number;
  subdiv: number;
  external: number;
  contrib: number;
  architect: number;
  services: number;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

export function validateTownhouseProduct(x: unknown): TownhouseProduct {
  if (typeof x !== "object" || x === null) throw new EngineInputError(["product must be an object"]);
  const p = x as Record<string, unknown>;
  const issues: string[] = [];
  if (!intIn(p.dwellings, MIN_TOWNHOUSES, MAX_TOWNHOUSES)) issues.push(`product.dwellings: must be a whole number from ${MIN_TOWNHOUSES} to ${MAX_TOWNHOUSES}`);
  if (!oneOf(TOWNHOUSE_LAYOUTS, p.layout)) issues.push(`product.layout: must be one of ${TOWNHOUSE_LAYOUTS.join(", ")}`);
  if (!oneOf(TOWNHOUSE_TITLES, p.title)) issues.push(`product.title: must be one of ${TOWNHOUSE_TITLES.join(", ")}`);
  if (!oneOf(QUALITIES, p.quality)) issues.push(`product.quality: must be one of ${QUALITIES.join(", ")}`);
  if (!intIn(p.beds, 3, 5)) issues.push("product.beds: must be 3, 4 or 5");
  if (!intIn(p.baths, 2, 4)) issues.push("product.baths: must be 2, 3 or 4");
  if (!intIn(p.cars, 1, 2)) issues.push("product.cars: must be 1 or 2");
  if (issues.length) throw new EngineInputError(issues);
  return {
    dwellings: p.dwellings as number,
    layout: p.layout as TownhouseLayout,
    title: p.title as TownhouseTitle,
    quality: p.quality as Quality,
    beds: p.beds as number,
    baths: p.baths as number,
    cars: p.cars as number,
  };
}

/**
 * The inputs a product sets (applied by the app when a selector changes, as
 * for duplex). GFA per dwelling is capped at the FSR share:
 * floor(siteArea × maxFSR / dwellings).
 */
export function applyTownhouseProduct(
  product: TownhouseProduct,
  site: { siteArea: number; maxFSR: number },
  rates: TownhouseRates = DEFAULT_TOWNHOUSE_RATES,
): TownhouseProductLines {
  const p = validateTownhouseProduct(product);
  const n = p.dwellings;
  const buildRate = Math.round((rates.buildRates[p.quality] * rates.layoutAdj[p.layout]) / 50) * 50;
  const maxEach = Math.floor((site.siteArea * site.maxFSR) / n);
  const gfaEach = Math.min(GFA_BY_BEDS[p.beds] + (p.baths - 2) * GFA_PER_EXTRA_BATH, maxEach);
  return {
    dwellings: n,
    buildRate,
    gfaEach,
    subdiv: scaled(TITLE_COST[p.title], n),
    external: scaled(COMMON_WORKS, n),
    contrib: CONTRIB_PER_ADDITIONAL_DWELLING * (n - 1),
    architect: scaled(ARCHITECT_COST, n),
    services: scaled(SERVICES_COST, n),
  };
}
