/**
 * The public map services the planning lookup reads (Phase 5a). Every
 * endpoint here was checked against the live service on 7 Dec 2026
 * (research-brief §1: "Don't guess URLs").
 *
 * Data terms: NSW Planning Portal spatial data and Spatial Services data are
 * published under Creative Commons Attribution 4.0 (ATTRIBUTION below).
 */

export const PLANNING_BASE = "https://mapprod3.environment.nsw.gov.au/arcgis/rest/services";
export const SPATIAL_BASE = "https://portal.spatial.nsw.gov.au/server/rest/services";

/** Address points (geocoding and New site autocomplete). */
export const ADDRESS_LAYER = `${SPATIAL_BASE}/NSW_Geocoded_Addressing_Theme/FeatureServer/1`;
/** Cadastre: lots (lot/DP) and properties (whole property boundary, Valuer General property id). */
export const LOT_LAYER = `${SPATIAL_BASE}/NSW_Land_Parcel_Property_Theme/FeatureServer/8`;
export const PROPERTY_LAYER = `${SPATIAL_BASE}/NSW_Land_Parcel_Property_Theme/FeatureServer/12`;
/** Cadastre road corridors (named): which lot boundaries adjoin a road (pathway engine P1, checked 12 Dec 2026). */
export const ROAD_CORRIDOR_LAYER = `${SPATIAL_BASE}/NSW_Land_Parcel_Property_Theme/FeatureServer/5`;
/** Road centrelines with their function class (7 = urban service lane): lanes and major roads. */
export const ROAD_LINE_LAYER = `${SPATIAL_BASE}/NSW_Transport_Theme/FeatureServer/5`;
/** Train, metro and light rail stations (one point each): the low and mid-rise housing screen. */
export const STATION_LAYER = `${SPATIAL_BASE}/NSW_FOI_Transport_Facilities/FeatureServer/1`;
/** Housing SEPP Town Centres Map (commenced 28 Feb 2025): the low and mid-rise housing screen. */
export const TOWN_CENTRES_LAYER = `${PLANNING_BASE}/Planning/SEPP_Housing_2021/MapServer/6`;

/** Suburb boundaries (suburbname; returnCentroid supported): adjoining suburbs for the sales research, nearest first (research improvements part 4, checked 19 Dec 2026). */
export const SUBURB_LAYER = `${SPATIAL_BASE}/NSW_Administrative_Boundaries_Theme/FeatureServer/2`;

/** Council boundaries (lganame, councilname), as they are today: former councils aren't in it (D5c, checked 28 Dec 2026). */
export const COUNCIL_LAYER = `${SPATIAL_BASE}/NSW_Administrative_Boundaries_Theme/FeatureServer/8`;

export const ATTRIBUTION = [
  "Planning data © State of New South Wales (Department of Planning, Housing and Infrastructure), CC BY 4.0.",
  "Addresses and cadastre © State of New South Wales (Spatial Services, a business unit of the Department of Customer Service NSW), CC BY 4.0.",
] as const;

export type LayerKey =
  | "zoning"
  | "fsr"
  | "height"
  | "lotSize"
  | "heritage"
  | "flood"
  | "bushfire"
  | "landslide"
  | "acidSulfate"
  | "airportNoise"
  | "coastalEnvironment"
  | "coastalUse"
  | "townCentres"
  | "lmrExclusion"
  | "localProvisions"
  | "coastalWetlands"
  | "littoralRainforest"
  | "todSites"
  | "todAccelerated"
  | "georgesRiver"
  | "hawkesburyNepean";

export type LayerDef = {
  key: LayerKey;
  label: string;
  /** The layer's query endpoint (…/MapServer/<id>). */
  url: string;
  /** Fields to ask for (keeps responses small). */
  outFields: string;
  /** Search this far around the point instead of at it (metres). */
  distanceM?: number;
};

const epi = (id: number) => `${PLANNING_BASE}/Planning/EPI_Primary_Planning_Layers/MapServer/${id}`;
const EPI_FIELDS = "EPI_NAME,EPI_TYPE,LGA_NAME,COMMENCED_DATE,AMENDMENT,LAY_CLASS,SYM_CODE,LEGIS_REF_CLAUSE,LEGIS_REF_AREA";

export const LAYERS: readonly LayerDef[] = [
  { key: "zoning", label: "Land Zoning", url: epi(2), outFields: EPI_FIELDS },
  { key: "fsr", label: "Floor Space Ratio", url: epi(1), outFields: `${EPI_FIELDS},FSR` },
  { key: "height", label: "Height of Building", url: epi(5), outFields: `${EPI_FIELDS},MAX_B_H_M,MAX_B_H,UNITS` },
  { key: "lotSize", label: "Minimum Lot Size", url: epi(4), outFields: `${EPI_FIELDS},LOT_SIZE,UNITS` },
  { key: "heritage", label: "Heritage", url: epi(0), outFields: "EPI_NAME,LAY_CLASS,H_ID,H_NAME,SIG,LEGIS_REF_CLAUSE" },
  { key: "flood", label: "Flood Planning", url: `${PLANNING_BASE}/Planning/Hazard/MapServer/1`, outFields: "EPI_NAME,LAY_CLASS" },
  { key: "bushfire", label: "Bushfire Prone Land", url: `${PLANNING_BASE}/ePlanning/Planning_Portal_Hazard/MapServer/229`, outFields: "d_Category,Category" },
  { key: "landslide", label: "Landslide Risk Land", url: `${PLANNING_BASE}/Planning/Hazard/MapServer/2`, outFields: "EPI_NAME,LAY_CLASS" },
  { key: "acidSulfate", label: "Acid Sulfate Soils", url: `${PLANNING_BASE}/Planning/Protection/MapServer/1`, outFields: "EPI_NAME,LAY_CLASS" },
  { key: "airportNoise", label: "Airport Noise (ANEF)", url: `${PLANNING_BASE}/Planning/Protection/MapServer/2`, outFields: "EPI_NAME,LAY_NAME,ANEF_CODE" },
  {
    key: "coastalEnvironment",
    label: "Coastal Environment Area",
    url: `${PLANNING_BASE}/Planning/SEPP_Resilience_and_Hazards_2021/MapServer/6`,
    outFields: "EPI_NAME,LABEL",
  },
  { key: "coastalUse", label: "Coastal Use Area", url: `${PLANNING_BASE}/Planning/SEPP_Resilience_and_Hazards_2021/MapServer/7`, outFields: "EPI_NAME,LABEL" },
  {
    key: "lmrExclusion",
    label: "Low and Mid Rise Housing Exclusion",
    url: `${PLANNING_BASE}/ePlanning/Planning_Portal_SEPP/MapServer/776`,
    outFields: "EPI_NAME,LAY_CLASS,LABEL",
  },
  // The LEP's Clause Application Map (e.g. Canterbury-Bankstown "Area 1" / "Area 2"), pathway engine P1.
  {
    key: "localProvisions",
    label: "Local Provisions (Clause Application)",
    url: `${PLANNING_BASE}/Planning/Development_Control/MapServer/3`,
    outFields: "EPI_NAME,EPI_TYPE,MAP_TYPE,LAY_NAME,LAY_CLASS,LABEL,LEGIS_REF_CLAUSE",
  },
  // Land Housing SEPP Chapter 6 doesn't apply to (s 164), so s 166 can't be relied on there (Package D3, checked 27 Dec 2026).
  { key: "coastalWetlands", label: "Coastal Wetlands", url: `${PLANNING_BASE}/Planning/SEPP_Resilience_and_Hazards_2021/MapServer/3`, outFields: "EPI_NAME,LABEL" },
  { key: "littoralRainforest", label: "Littoral Rainforests", url: `${PLANNING_BASE}/Planning/SEPP_Resilience_and_Hazards_2021/MapServer/4`, outFields: "EPI_NAME,LABEL" },
  { key: "todSites", label: "Transport Oriented Development Sites", url: `${PLANNING_BASE}/Planning/SEPP_Housing_2021/MapServer/3`, outFields: "EPI_NAME,LAY_CLASS,LABEL" },
  { key: "todAccelerated", label: "Accelerated TOD Precincts", url: `${PLANNING_BASE}/Planning/SEPP_Housing_2021/MapServer/4`, outFields: "EPI_NAME,LAY_CLASS,LABEL" },
  { key: "georgesRiver", label: "Georges River Catchment", url: `${PLANNING_BASE}/Planning/SEPP_Biodiversity_and_Conservation_2021/MapServer/5`, outFields: "EPI_NAME,LAY_CLASS" },
  { key: "hawkesburyNepean", label: "Hawkesbury-Nepean Catchment", url: `${PLANNING_BASE}/Planning/SEPP_Biodiversity_and_Conservation_2021/MapServer/3`, outFields: "EPI_NAME,LAY_CLASS" },
];

/** The due-diligence checklist item each hazard layer informs (items from core/checklist.ts). */
export const CHECKLIST_FOR: Partial<Record<LayerKey, string>> = {
  heritage: "Heritage item or conservation area",
  flood: "Flood planning area",
  bushfire: "Bushfire prone land",
  airportNoise: "Aircraft noise (ANEF 20+) – acoustic report",
  acidSulfate: "Acid sulfate soils",
  landslide: "Slope, fill or geotech issues",
};
