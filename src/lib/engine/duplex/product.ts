/**
 * Duplex product rules (calc-spec §10): selectors → build rate, GFA per
 * dwelling (capped at FSR), subdivision cost and extras. Unchanged from the
 * current tool.
 */
import { EngineInputError } from "../core/validate.ts";

export const DUPLEX_TYPES = ["Attached side-by-side", "Detached side-by-side", "Front & back"] as const;
export const DUPLEX_TITLES = ["Torrens", "Strata"] as const;
export const QUALITIES = ["Standard", "Premium", "Luxury"] as const;
export const POOLS = ["None", "One", "Both"] as const;

export type DuplexType = (typeof DUPLEX_TYPES)[number];
export type DuplexTitle = (typeof DUPLEX_TITLES)[number];
export type Quality = (typeof QUALITIES)[number];
export type Pool = (typeof POOLS)[number];

export interface DuplexProduct {
  type: DuplexType;
  title: DuplexTitle;
  quality: Quality;
  /** 3–5 */
  beds: number;
  /** 2–4 */
  baths: number;
  /** 1–2 (no cost effect) */
  cars: number;
  pool: Pool;
}

/** Build rates $/m² by quality and type adjustments: the org-setting defaults (data-model.md). */
export interface DuplexRates {
  buildRates: Record<Quality, number>;
  typeAdj: Record<DuplexType, number>;
}

export const DEFAULT_DUPLEX_RATES: DuplexRates = {
  buildRates: { Standard: 3500, Premium: 4200, Luxury: 5200 },
  typeAdj: { "Attached side-by-side": 1, "Detached side-by-side": 1.06, "Front & back": 1.08 },
};

/** Base GFA per dwelling by bedrooms (m²). */
export const GFA_BY_BEDS: Readonly<Record<number, number>> = { 3: 125, 4: 150, 5: 180 };
/** Extra GFA per bathroom over 2 (m²). */
export const GFA_PER_EXTRA_BATH = 6;
export const SUBDIV_COST: Readonly<Record<DuplexTitle, number>> = { Torrens: 30000, Strata: 18000 };
export const POOL_COST = 75000;
const POOL_COUNT: Readonly<Record<Pool, number>> = { None: 0, One: 1, Both: 2 };

export interface ProductLines {
  buildRate: number;
  gfaEach: number;
  subdiv: number;
  extras: number;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

export function validateDuplexProduct(x: unknown): DuplexProduct {
  if (typeof x !== "object" || x === null) throw new EngineInputError(["product must be an object"]);
  const p = x as Record<string, unknown>;
  const issues: string[] = [];
  if (!oneOf(DUPLEX_TYPES, p.type)) issues.push(`product.type: must be one of ${DUPLEX_TYPES.join(", ")}`);
  if (!oneOf(DUPLEX_TITLES, p.title)) issues.push(`product.title: must be one of ${DUPLEX_TITLES.join(", ")}`);
  if (!oneOf(QUALITIES, p.quality)) issues.push(`product.quality: must be one of ${QUALITIES.join(", ")}`);
  if (!intIn(p.beds, 3, 5)) issues.push("product.beds: must be 3, 4 or 5");
  if (!intIn(p.baths, 2, 4)) issues.push("product.baths: must be 2, 3 or 4");
  if (!intIn(p.cars, 1, 2)) issues.push("product.cars: must be 1 or 2");
  if (!oneOf(POOLS, p.pool)) issues.push(`product.pool: must be one of ${POOLS.join(", ")}`);
  if (issues.length) throw new EngineInputError(issues);
  return {
    type: p.type as DuplexType,
    title: p.title as DuplexTitle,
    quality: p.quality as Quality,
    beds: p.beds as number,
    baths: p.baths as number,
    cars: p.cars as number,
    pool: p.pool as Pool,
  };
}

/**
 * The cost lines a product sets. GFA per dwelling is capped at the FSR share:
 * floor(siteArea × maxFSR / 2).
 */
export function applyDuplexProduct(
  product: DuplexProduct,
  site: { siteArea: number; maxFSR: number },
  rates: DuplexRates = DEFAULT_DUPLEX_RATES,
): ProductLines {
  const p = validateDuplexProduct(product);
  const buildRate = Math.round((rates.buildRates[p.quality] * rates.typeAdj[p.type]) / 50) * 50;
  const maxEach = Math.floor((site.siteArea * site.maxFSR) / 2);
  const gfaEach = Math.min(GFA_BY_BEDS[p.beds] + (p.baths - 2) * GFA_PER_EXTRA_BATH, maxEach);
  return { buildRate, gfaEach, subdiv: SUBDIV_COST[p.title], extras: POOL_COUNT[p.pool] * POOL_COST };
}
