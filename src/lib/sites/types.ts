/**
 * Row shapes the site screens read (a subset of database.types.ts). Kept here
 * so scripts can use them without the "@/" alias.
 */

import type { DistanceBasis } from "../research/comps.ts";
import type { RulePack } from "../rules/types.ts";

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type ControlKey = "minLot" | "minFront" | "maxFSR" | "maxHt" | "minSub" | "sitePerDwelling";
/** Duplex planning controls (sites.controls). */
export const CONTROL_KEYS: readonly ControlKey[] = ["minLot", "minFront", "maxFSR", "maxHt", "minSub"];
/** Townhouse planning controls: the duplex ones (labelled for multi dwelling housing) plus site area per dwelling (Phase 4c). */
export const TOWNHOUSE_CONTROL_KEYS: readonly ControlKey[] = ["minLot", "sitePerDwelling", "minFront", "maxFSR", "maxHt", "minSub"];
/** Every key sites.controls may hold. */
export const ALL_CONTROL_KEYS: readonly ControlKey[] = ["minLot", "sitePerDwelling", "minFront", "maxFSR", "maxHt", "minSub"];

/**
 * `none`: a person recorded that the council has no such minimum, with where it
 * says so in `source`. Its value stays null (never 0) and it counts as Confirmed.
 * A null value without it is a blank: not known yet.
 */
export type ControlEntry = { value?: number | null; source?: string | null; accepted?: boolean | null; none?: true };

/** One person's share of a site. RLS shows Admins and the creator all of them, anyone else only their own. */
export type SiteShare = { user_id: string; access: "view" | "edit" };

/** The lot and frontage minimums a council may not have. */
export const NO_MINIMUM_KEYS: readonly ControlKey[] = ["minLot", "minFront", "minSub", "sitePerDwelling"];
export const NO_MINIMUM = "No minimum (council has none)";
/** New site's source for a control nobody has entered. */
export const NOT_ENTERED = "Not yet entered";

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
  /** From geocoding (5a). */
  lat: number | null;
  lng: number | null;
  /** Source and Confirmed flag of fields without their own (5a); see field-meta.ts. */
  field_meta: Json;
  /** Site facts with source, authority and Confirmed flag (pathway engine P1); see facts.ts. */
  facts: Json;
  /** Stage (A2): see stages.ts. */
  status: string;
  /** Gate items waived with a reason (A2); see gates.ts. Optional so older fixtures still type-check. */
  gate_waivers?: Json;
  /** The adopted pathway (P4); see adopted.ts. Optional so older fixtures still type-check. */
  pathway_decision?: Json;
  /** Why the site is Not proceeding (A3); see archive.ts. Optional so older fixtures still type-check. */
  not_proceeding?: Json;
  /** Unconfirmed values accepted to check later (D1); see check-later.ts. Optional so older fixtures still type-check. */
  check_later?: Json;
  /** Near misses someone chose to ignore (D1): hashed properties, never an address (near-misses.ts). */
  ignored_near_misses?: string[];
  research_status: string;
  /** No longer used: see site_shares. */
  visibility: string;
  active_scenario_id: string | null;
  updated_at: string;
};

export const SITE_COLUMNS =
  "id, org_id, created_by, name, address, lot_dp, council, site_area_m2, frontage_m, site_area_accepted, site_area_source, frontage_accepted, frontage_source, zone, permissibility, pathway, controls, checks, variations, lat, lng, field_meta, facts, status, gate_waivers, pathway_decision, not_proceeding, check_later, ignored_near_misses, research_status, visibility, active_scenario_id, updated_at";

export type ScenarioRow = {
  id: string;
  site_id: string;
  name: string;
  dev_type: string;
  mode: string;
  product: Json;
  inputs: Json;
  results: Json;
  /** The pathway the feasibility models (P4); null = not adopted. */
  dev_pathway?: string | null;
  /** The items behind inputs.contrib (C2a); null = one figure. */
  contributions?: Json;
  /** The term sheet the finance inputs came from (C2a); null = none applied. */
  lender_terms_id?: string | null;
  /** Who chose the sale price, for what floor area and why (D2); see sale-price.ts. Null = never recorded. */
  sale_price?: Json;
  /** The appraisal or valuation applied as sales evidence (D2); null = none. */
  appraisal?: Json;
  updated_at: string;
};

export const SCENARIO_COLUMNS = "id, site_id, name, dev_type, dev_pathway, mode, product, inputs, results, contributions, lender_terms_id, sale_price, appraisal, updated_at";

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
  /** Further links for the same sale (merged duplicates). */
  source_urls?: string[];
  /** Property key (official register address where found). */
  address_key?: string | null;
  licensed: boolean;
  included: boolean;
  /** false = not yet confirmed (research and paste sales, 5c-2); a sale must be confirmed before it's used in the price. Optional so older fixtures still type-check. */
  accepted?: boolean;
  new_build?: boolean | null;
  /** A short summary in the researcher's own words (never listing text). */
  description?: string | null;
  adj_reason?: string | null;
  /** From the site, metres; null when not located. */
  distance_m?: number | null;
  sold_date_precision?: string;
  /** "opened" | "search_only" (research sales). */
  seen_in?: string | null;
  run_id?: string | null;
  /** Sales on this site a person decided are a different sale ("Not a duplicate – keep both", A2b). */
  distinct_from?: string[];
  /** Where single values came from when not the row's source (research improvements): `{ price: { source: "Entered by hand", at, by } }`. */
  field_sources?: Json;
  /** What distance_m is measured from: the sale's own address, its parent lot (a lettered address on the base number), or its lot (Lot/DP). */
  distance_basis?: DistanceBasis | null;
  updated_at: string;
};

export const SALE_COLUMNS =
  "id, address, sold_date, price, land_m2, gfa_m2, beds, baths, cars, adjustment_pct, source, source_url, licensed, included, accepted, new_build, description, adj_reason, distance_m, sold_date_precision, seen_in, run_id, source_urls, address_key, distinct_from, field_sources, distance_basis, updated_at";

/** One entry of sites.variations. */
export type VariationEntry = { clause: string; note: string; setBy: string | null; setAt: string | null };

/** A planning lookup run (5a): research_runs with step_planning set. */
export type PlanningRunRow = {
  id: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  step_planning: Json;
  proposals: Json;
  updated_at: string;
};

export const PLANNING_RUN_COLUMNS = "id, status, started_at, finished_at, step_planning, proposals, updated_at";

export type ResearchRow = {
  id: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  step_claude: Json;
};

/** The latest Claude research run (5c-2), whatever its state. */
export type ResearchRunRow = {
  id: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  steps: Json;
  step_claude: Json;
  step_sales: Json;
  proposals: Json;
  /** What it was asked: the address, and (since 2 Jan 2027) the product. */
  inputs?: Json;
  updated_at: string;
};

export const RESEARCH_RUN_COLUMNS = "id, status, started_at, finished_at, error, steps, step_claude, step_sales, proposals, inputs, updated_at";

/** A try at research after the last good run: still going, or failed. */
export type ResearchTryRow = Pick<ResearchRunRow, "id" | "status" | "started_at" | "finished_at" | "error" | "steps">;
export const RESEARCH_TRY_COLUMNS = "id, status, started_at, finished_at, error, steps";
/** The states a finished run with results can have. */
export const GOOD_RUN = ["ok", "partial"];

/** An uploaded file (C1): metadata only. */
export type DocumentRow = {
  id: string;
  site_id: string;
  kind: string;
  mime_type: string;
  size_bytes: number;
  page_count: number | null;
  sha256: string | null;
  storage_path: string;
  status: string;
  file_deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export const DOCUMENT_COLUMNS = "id, site_id, kind, mime_type, size_bytes, page_count, sha256, storage_path, status, file_deleted_at, created_at, updated_at";

/** A read of an uploaded document (C1): research_runs with kind 'document'. */
export type DocumentRunRow = {
  id: string;
  document_id: string | null;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  step_document: Json;
  updated_at: string;
};

export const DOCUMENT_RUN_COLUMNS = "id, document_id, status, started_at, finished_at, error, step_document, updated_at";

/** A quote or report (C2a). No names, ABNs or contacts. */
export type QuoteRow = {
  id: string;
  site_id: string;
  document_id: string | null;
  run_id: string | null;
  scope: "demolition" | "build" | "allowance";
  amount_stated: number | null;
  gst_basis: "ex" | "inc" | null;
  amount_ex_gst: number | null;
  floor_area_m2: number | null;
  lines: Json;
  inclusions: Json;
  exclusions: Json;
  issued_on: string | null;
  expires_on: string | null;
  allowance_item: string | null;
  status: "received" | "applied" | "superseded" | "withdrawn";
  applied: Json;
  created_at: string;
  updated_at: string;
};

export const QUOTE_COLUMNS = "id, site_id, document_id, run_id, scope, amount_stated, gst_basis, amount_ex_gst, floor_area_m2, lines, inclusions, exclusions, issued_on, expires_on, allowance_item, status, applied, created_at, updated_at";

/** A lender's term sheet for the site (C2a). The lender is a business; no individual's details. */
export type TermsRow = {
  id: string;
  site_id: string | null;
  document_id: string | null;
  run_id: string | null;
  lender: string | null;
  facility_limit: number | null;
  lcr_pct: number | null;
  lcr_basis: "incl_finance" | "excl_finance" | null;
  lvr_pct: number | null;
  lvr_basis: "grv_inc_gst" | "grv_ex_gst" | null;
  interest_rate_pct: number | null;
  establishment_fee_pct: number | null;
  line_fee_pct: number | null;
  fees: Json;
  term_months: number | null;
  presales_required: string | null;
  equity_required: string | null;
  conditions: Json;
  issued_on: string | null;
  expires_on: string | null;
  applied: Json;
  created_at: string;
  updated_at: string;
};

export const TERMS_COLUMNS = "id, site_id, document_id, run_id, lender, facility_limit, lcr_pct, lcr_basis, lvr_pct, lvr_basis, interest_rate_pct, establishment_fee_pct, line_fee_pct, fees, term_months, presales_required, equity_required, conditions, issued_on, expires_on, applied, created_at, updated_at";

/** The site's offer pack settings (C3): only what a person changed. No personal details; hidden from Viewers. */
export type OfferRow = {
  id: string;
  site_id: string;
  target_margin_pct: number | null;
  min_margin_pct: number | null;
  conditions: Json;
  risks: Json;
  updated_at: string;
};
export const OFFER_COLUMNS = "id, site_id, target_margin_pct, min_margin_pct, conditions, risks, updated_at";

/** A saved offer pack (C3): a frozen version, its PDF in the bucket site-reports. `basis` says what it was made from. */
export type PackRow = { id: string; version: number; created_at: string; basis: string | null };
export const PACK_COLUMNS = "id, version, created_at, basis:snapshot->>basis";

/** A change of the recommended pathway and what moved it (D3); see pathway-history.ts. */
export type PathwayHistoryRow = { id: string; created_at: string; seq: number; previous: string | null; recommended: string; detail: Json; /** Null on all but the newest: only it is compared with. */ basis: Json };
export const HISTORY_COLUMNS = "id, created_at, seq, previous, recommended, detail, basis";
export const HISTORY_LIMIT = 10;

/** Everything the site screens and the engine need for one site. */
export type SiteBundle = {
  site: SiteRow;
  /** Who the site is shared with, as far as this client may see. Decides nothing but who may edit. */
  shares?: SiteShare[];
  scenario: ScenarioRow | null;
  sales: SaleRow[];
  /** Latest finished research run; null if none or not readable (Viewers). */
  research: ResearchRow | null;
  /** Latest finished planning lookup; null if none or not readable (Viewers). Optional so older fixtures still type-check. */
  planning?: PlanningRunRow | null;
  /** Loaded for someone who can't read research or licensed sales (a Viewer): counts of sales can't be trusted. */
  limited?: true;
  /** The latest Claude research run (5c-2) that finished with results, else the latest of any state; null if none or not readable (Viewers). */
  researchRun?: ResearchRunRow | null;
  /** A newer try than `researchRun`, when that one has results: running, or failed. It never hides them. */
  researchTry?: ResearchTryRow | null;
  /** Every read of the site's documents (C1), newest first; missing or empty if none or not readable (Viewers). */
  documentRuns?: DocumentRunRow[];
  /** Quotes and reports (C2a), oldest first; missing or empty if none or not readable (Viewers). */
  quotes?: QuoteRow[];
  /** The site's term sheets (C2a), oldest first; missing or empty if none or not readable (Viewers). */
  lenderTerms?: TermsRow[];
  /** Offer pack settings (C3); null or missing until edited, or not readable (Viewers). */
  offer?: OfferRow | null;
  /** Changes of the recommended pathway (D3), newest first; missing when not readable (Viewers). */
  pathwayHistory?: PathwayHistoryRow[];
  /** Saved offer packs (C3), newest first; missing or empty if none or not readable (Viewers). */
  packs?: PackRow[];
  /** organisations.defaults */
  orgDefaults: Json;
  /** The organisation's published rule packs (D5b), checked; missing when it has none. Read them only through packsOf. */
  rulePacks?: RulePack[];
};
