/**
 * Test-only fixture: a benchmark site from docs/benchmarks.json as database
 * rows (site, scenario, sales, org defaults). Not used by the app.
 */
import benchmarks from "../../../docs/benchmarks.json";
import type { Json, SaleRow, SiteBundle } from "./types.ts";

export const ORG_DEFAULTS = {
  buildRates: { duplex: { Standard: 3500, Premium: 4200, Luxury: 5200 } },
  typeAdj: { "Attached side-by-side": 1.0, "Detached side-by-side": 1.06, "Front & back": 1.08 },
  programme: { approve: 3, build: 10, sell: 2 },
  prelimsPct: 6,
  hbcfPct: 1.2,
  lslPct: 0.25,
  contingencyPct: 7.5,
  lvrPct: 70,
  ratePct: 8.5,
  estabPct: 1.0,
  targetMarginPct: 20,
  agentPct: 2.0,
  marketing: 25000,
  saleLegalPerDwelling: 3500,
  dutyTable: "NSW-2026-27",
};

export const CONTROLS = {
  minLot: { value: 450, source: "imported", accepted: true },
  minFront: { value: 12, source: "imported", accepted: true },
  maxFSR: { value: 0.6, source: "imported", accepted: true },
  maxHt: { value: 9.5, source: "imported", accepted: true },
  minSub: { value: 250, source: "imported", accepted: true },
};

/** index 0 = Earlwood (19.9%), 1 = Marrickville (26.4%). */
export function benchmarkBundle(index: 0 | 1, overrides: { site?: Partial<SiteBundle["site"]>; inputs?: Record<string, unknown>; sales?: SaleRow[]; orgDefaults?: Json } = {}): SiteBundle {
  const b = benchmarks.sites[index];
  const { comps, id: _id, name: _name, ...inputs } = b.inputs;
  void _id;
  void _name;
  const sales: SaleRow[] = comps.map((c, i) => ({
    id: `sale-${i}`,
    address: c.a,
    sold_date: `${c.d}-01`,
    price: c.p,
    land_m2: c.l || null,
    gfa_m2: c.g || null,
    beds: c.b || null,
    baths: null,
    cars: null,
    adjustment_pct: c.adj,
    source: "manual",
    source_url: null,
    licensed: false,
    included: true,
    updated_at: "2026-12-06T00:00:00Z",
  }));
  return {
    site: {
      id: "00000000-0000-4000-8000-000000000001",
      org_id: "a1ac0000-0000-4000-8000-000000000001",
      created_by: "00000000-0000-4000-8000-0000000000aa",
      name: b.name,
      address: b.name,
      lot_dp: null,
      council: null,
      site_area_m2: 600,
      frontage_m: 15,
      site_area_accepted: true,
      site_area_source: null,
      frontage_accepted: true,
      frontage_source: null,
      zone: "R2 Low Density",
      permissibility: "Permitted",
      pathway: null,
      controls: CONTROLS,
      checks: {},
      variations: {},
      lat: null,
      lng: null,
      field_meta: {},
      facts: {},
      status: "full",
      research_status: "done",
      visibility: "organisation",
      active_scenario_id: "00000000-0000-4000-8000-000000000002",
      updated_at: "2026-12-06T00:00:00Z",
      ...overrides.site,
    },
    scenario: {
      id: "00000000-0000-4000-8000-000000000002",
      site_id: "00000000-0000-4000-8000-000000000001",
      name: "Duplex – sell both",
      dev_type: "duplex",
      mode: "full",
      product: { type: "Attached side-by-side", title: "Torrens", quality: "Standard", beds: "4", baths: "3", cars: "1", pool: "None" },
      inputs: { ...inputs, ...overrides.inputs } as Json,
      results: null,
      updated_at: "2026-12-06T00:00:00Z",
    },
    sales: overrides.sales ?? sales,
    research: null,
    orgDefaults: overrides.orgDefaults ?? ORG_DEFAULTS,
  };
}

/** The site's own price, recorded as being for its product's floor area (D2): pathways can then be ranked. */
export function sized(b: SiteBundle): SiteBundle {
  const { priceOverride, gfaEach } = b.scenario!.inputs as Record<string, number>;
  return { ...b, scenario: { ...b.scenario!, sale_price: { choice: "typed", price: priceOverride, gfa: gfaEach, reason: "Agent", by: null, at: "2026-12-06T00:00:00.000Z", history: [] } } };
}

export const TOWNHOUSE_CONTROLS = {
  minLot: { value: 700, source: "LEP", accepted: true },
  sitePerDwelling: { value: 200, source: "LEP", accepted: true },
  minFront: { value: 15, source: "DCP", accepted: true },
  maxFSR: { value: 0.6, source: "LEP", accepted: true },
  maxHt: { value: 9.5, source: "LEP", accepted: true },
  minSub: { value: null, source: "Not yet entered", accepted: true },
};

/**
 * The townhouse worked example (docs/worked-examples/townhouses-4.md) as
 * database rows: 4 strata terraces, product lines stored as New site and the
 * Product tab store them, everything else from the townhouse defaults.
 */
export function townhouseBundle(overrides: { site?: Partial<SiteBundle["site"]>; inputs?: Record<string, unknown>; product?: Record<string, string>; orgDefaults?: Json } = {}): SiteBundle {
  const duplex = benchmarkBundle(0);
  return {
    site: {
      ...duplex.site,
      name: "Worked example",
      address: "1 Example St",
      site_area_m2: 1000,
      frontage_m: 20,
      zone: "R3 Medium Density",
      controls: TOWNHOUSE_CONTROLS,
      ...overrides.site,
    },
    scenario: {
      ...duplex.scenario!,
      name: "Townhouses – sell all",
      dev_type: "townhouses",
      product: { dwellings: "4", layout: "Terraces facing street", title: "Strata", quality: "Premium", beds: "4", baths: "3", cars: "2", ...overrides.product },
      inputs: {
        scenario: "Sell all",
        purchase: 1500000,
        priceOverride: 1750000,
        dwellings: 4,
        buildRate: 4100,
        gfaEach: 150,
        subdiv: 25000,
        external: 77000,
        contrib: 60000,
        architect: 80000,
        services: 48000,
        ...overrides.inputs,
      } as Json,
    },
    sales: [],
    research: null,
    orgDefaults: overrides.orgDefaults ?? ORG_DEFAULTS,
  };
}
