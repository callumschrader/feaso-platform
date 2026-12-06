/**
 * Row shapes the site screens read (a subset of database.types.ts). Kept here
 * so scripts can use them without the "@/" alias.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type ControlKey = "minLot" | "minFront" | "maxFSR" | "maxHt" | "minSub" | "sitePerDwelling";
/** Duplex planning controls (sites.controls). */
export const CONTROL_KEYS: readonly ControlKey[] = ["minLot", "minFront", "maxFSR", "maxHt", "minSub"];
/** Townhouse planning controls: the duplex ones (labelled for multi dwelling housing) plus site area per dwelling (Phase 4c). */
export const TOWNHOUSE_CONTROL_KEYS: readonly ControlKey[] = ["minLot", "sitePerDwelling", "minFront", "maxFSR", "maxHt", "minSub"];
/** Every key sites.controls may hold. */
export const ALL_CONTROL_KEYS: readonly ControlKey[] = ["minLot", "sitePerDwelling", "minFront", "maxFSR", "maxHt", "minSub"];

export type ControlEntry = { value?: number | null; source?: string | null; accepted?: boolean | null };

export type SiteRow = {
  id: string;
  org_id: string;
  created_by: string;
  name: string;
  address: string | null;
  lot_dp: string | null;
  council: string | null;
  site_area_m2: number | null;
  frontage_m: number | null;
  /** false = not yet confirmed (4b-3). */
  site_area_accepted: boolean;
  site_area_source: string | null;
  frontage_accepted: boolean;
  frontage_source: string | null;
  zone: string | null;
  permissibility: string | null;
  pathway: string | null;
  controls: Json;
  checks: Json;
  /** Variations sought on failed standards, keyed by test id (4b-2). */
  variations: Json;
  status: string;
  research_status: string;
  visibility: string;
  active_scenario_id: string | null;
  updated_at: string;
};

export const SITE_COLUMNS =
  "id, org_id, created_by, name, address, lot_dp, council, site_area_m2, frontage_m, site_area_accepted, site_area_source, frontage_accepted, frontage_source, zone, permissibility, pathway, controls, checks, variations, status, research_status, visibility, active_scenario_id, updated_at";

export type ScenarioRow = {
  id: string;
  site_id: string;
  name: string;
  dev_type: string;
  mode: string;
  product: Json;
  inputs: Json;
  results: Json;
  updated_at: string;
};

export const SCENARIO_COLUMNS = "id, site_id, name, dev_type, mode, product, inputs, results, updated_at";

export type SaleRow = {
  id: string;
  address: string;
  sold_date: string | null;
  price: number | null;
  land_m2: number | null;
  gfa_m2: number | null;
  beds: number | null;
  baths: number | null;
  cars: number | null;
  adjustment_pct: number;
  source: string;
  source_url: string | null;
  licensed: boolean;
  included: boolean;
  updated_at: string;
};

export const SALE_COLUMNS =
  "id, address, sold_date, price, land_m2, gfa_m2, beds, baths, cars, adjustment_pct, source, source_url, licensed, included, updated_at";

/** One entry of sites.variations. */
export type VariationEntry = { clause: string; note: string; setBy: string | null; setAt: string | null };

export type ResearchRow = {
  id: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  step_claude: Json;
};

/** Everything the site screens and the engine need for one site. */
export type SiteBundle = {
  site: SiteRow;
  scenario: ScenarioRow | null;
  sales: SaleRow[];
  /** Latest finished research run; null if none or not readable (Viewers). */
  research: ResearchRow | null;
  /** organisations.defaults */
  orgDefaults: Json;
};
