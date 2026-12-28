/**
 * What Claude is asked to find in a council's documents (Package D5a), and
 * what each answer becomes in a rule pack. Claude fills a slot; the wiring
 * (control, measure, envelope, topic) is set here, never by Claude. Pure data.
 *
 * Wording is general to NSW: never put a council's own number in it, or the
 * check against the hand-built packs stops being a fair test.
 */
import type { EnvelopeRole, Measure, PackControl, Rule } from "../rules/types.ts";

/** `spec`: a technical specification a DCP calls up (D5c): read for parking, landscaping and open space, and its rules count as DCP rules. */
export const DOC_TYPES = ["lep", "dcp", "contributions", "spec"] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** What a rule applies to. */
export const USES = ["dual_attached", "dual_detached", "semi", "house"] as const;
export type Use = (typeof USES)[number];
export const USE_LABELS: Record<Use, string> = { dual_attached: "dual occupancy (attached)", dual_detached: "dual occupancy (detached)", semi: "semi-detached", house: "dwelling house" };

export type SlotGroup = "Lot size and frontage" | "Floor space and height" | "Building envelope" | "Open space and landscaping" | "Building form" | "Parking and access" | "Land";

export type Slot = {
  key: string;
  group: SlotGroup;
  docs: readonly DocType[];
  label: string;
  /** What to look for, in the prompt. */
  ask: string;
  unit: string;
  /** Outside this a value is flagged: a slip in units or a misread table. */
  range?: readonly [number, number];
  control?: PackControl;
  measure?: Measure;
  envelope?: EnvelopeRole;
  topic?: Rule["topic"];
  /** The figure is for each dwelling, or for the whole site: tells two columns of one table apart. */
  each?: true;
  whole?: true;
  /** Every council should have one for these uses: none found is a gap to look at. */
  expect?: readonly Use[];
};

const TWO = ["dual_attached", "semi"] as const;
const DCP = ["dcp"] as const;
const BOTH = ["lep", "dcp"] as const;

export const SLOTS: readonly Slot[] = [
  { key: "lot_parent", group: "Lot size and frontage", docs: BOTH, label: "Min lot size to build it", ask: "minimum area of the lot the development is built on (the parent lot), e.g. a minimum lot size for dual occupancies", unit: "m²", range: [100, 5000], control: "minLot", measure: "site_area", expect: ["dual_attached"] },
  { key: "lot_result", group: "Lot size and frontage", docs: BOTH, label: "Min lot size after Torrens subdivision", ask: "minimum area of each lot after a Torrens title subdivision; where it's the Lot Size Map, use the \"from\" value", unit: "m²", range: [80, 5000], control: "minSub", measure: "lot", expect: TWO },
  { key: "lot_strata", group: "Lot size and frontage", docs: BOTH, label: "Min lot size after strata or community subdivision", ask: "minimum area of each lot after a strata or community title subdivision of a dual occupancy", unit: "m²", range: [80, 5000], topic: "land" },
  { key: "frontage_site", group: "Lot size and frontage", docs: BOTH, label: "Min frontage or width of the site", ask: "minimum street frontage or width of the whole site (the parent lot) before any subdivision", unit: "m", range: [4, 60], control: "minFront", measure: "frontage", whole: true, expect: TWO },
  { key: "frontage_each", group: "Lot size and frontage", docs: BOTH, label: "Min frontage of each dwelling or new lot", ask: "minimum street frontage or width of each dwelling or each lot after subdivision", unit: "m", range: [3, 40], measure: "frontage_each", each: true },
  { key: "battle_axe", group: "Lot size and frontage", docs: BOTH, label: "Battle-axe lots", ask: "whether battle-axe or hatchet lots are allowed", unit: "", topic: "land" },

  { key: "fsr", group: "Floor space and height", docs: BOTH, label: "Max floor space ratio", ask: "maximum floor space ratio, from the map or by clause or table; a table by lot size that applies instead of the map is its own rule, and the general map clause another", unit: ":1", range: [0.2, 3], control: "maxFSR", measure: "gfa", expect: TWO },
  { key: "height", group: "Floor space and height", docs: BOTH, label: "Max building height", ask: "maximum building height; where it's the Height of Buildings Map, use the \"from\" value", unit: "m", range: [5, 30], measure: "height", expect: TWO },
  { key: "storeys", group: "Floor space and height", docs: BOTH, label: "Max storeys", ask: "maximum number of storeys", unit: "storeys", range: [1, 4], topic: "building" },
  { key: "wall_height", group: "Floor space and height", docs: BOTH, label: "Max wall height", ask: "maximum external wall height", unit: "m", range: [3, 15], topic: "building" },

  { key: "setback_front", group: "Building envelope", docs: DCP, label: "Front setback", ask: "minimum front setback of the dwelling; where it's the average of the neighbours, give the metres used where there are none and say so in the note", unit: "m", range: [0, 20], envelope: "front", expect: TWO },
  { key: "setback_side", group: "Building envelope", docs: DCP, label: "Side setback", ask: "minimum side setback; use \"by_height\" where it grows with the wall's height", unit: "m", range: [0, 10], envelope: "side", expect: TWO },
  { key: "setback_rear", group: "Building envelope", docs: DCP, label: "Rear setback", ask: "minimum rear setback; use \"depth_share\" for a share of the lot's depth", unit: "m", range: [0, 30], envelope: "rear", expect: TWO },
  { key: "depth", group: "Building envelope", docs: DCP, label: "Max building depth", ask: "maximum depth or length of the building", unit: "m", range: [8, 60], envelope: "depth" },

  { key: "open_space", group: "Open space and landscaping", docs: DCP, label: "Private open space, each dwelling", ask: "minimum area of private open space for each dwelling; where only dimensions are given, multiply them and say so in \"worked\"", unit: "m²", range: [8, 300], measure: "open_space", expect: TWO },
  { key: "deep_soil", group: "Open space and landscaping", docs: DCP, label: "Deep soil", ask: "minimum deep soil or permeable area, as a % of the site, or in words where there's no percentage", unit: "%", range: [5, 80], topic: "landscaping" },
  { key: "landscaped", group: "Open space and landscaping", docs: DCP, label: "Landscaped area", ask: "minimum landscaped area as a % of the site, where it's separate from deep soil", unit: "%", range: [5, 80], topic: "landscaping" },
  { key: "canopy_cover", group: "Open space and landscaping", docs: DCP, label: "Tree canopy cover", ask: "minimum tree canopy cover as a % of the site", unit: "%", range: [5, 60], topic: "landscaping" },
  { key: "tree_count", group: "Open space and landscaping", docs: DCP, label: "Number of trees", ask: "how many trees must be planted, their size, and where", unit: "", topic: "landscaping" },
  { key: "tree_replacement", group: "Open space and landscaping", docs: DCP, label: "Replacing trees", ask: "when a removed tree must be replaced, with what, and any offset planting or fee", unit: "", topic: "landscaping" },
  { key: "tree_distance", group: "Open space and landscaping", docs: DCP, label: "Distance of trees from buildings", ask: "how far new trees must be from buildings", unit: "", topic: "landscaping" },

  { key: "site_coverage", group: "Building form", docs: DCP, label: "Max site coverage", ask: "maximum site coverage as a % of the site", unit: "%", range: [20, 90], topic: "building" },
  { key: "ground_floor", group: "Building form", docs: DCP, label: "Ground floor level", ask: "maximum height of the ground floor above natural ground", unit: "m", range: [0, 3], topic: "building" },
  { key: "floor_heights", group: "Building form", docs: DCP, label: "Floor and ceiling heights", ask: "minimum floor to ceiling and floor to floor heights", unit: "", topic: "building" },
  { key: "room_sizes", group: "Building form", docs: DCP, label: "Room sizes", ask: "minimum room areas and widths", unit: "", topic: "building" },
  { key: "basement", group: "Building form", docs: DCP, label: "Basements", ask: "whether basements are allowed, and their limits", unit: "", topic: "building" },
  { key: "cut_fill", group: "Building form", docs: DCP, label: "Cut and fill", ask: "limits on excavation and filling", unit: "", topic: "building" },
  { key: "roof", group: "Building form", docs: DCP, label: "Roof", ask: "roof pitch, form, attics and roof terraces", unit: "", topic: "building" },
  { key: "separation", group: "Building form", docs: DCP, label: "Separation between the two dwellings", ask: "minimum distance between two detached dwellings on the site", unit: "m", range: [0.5, 15], topic: "building" },
  { key: "light_well", group: "Building form", docs: DCP, label: "Light wells and side courtyards", ask: "light wells or courtyards required along a side wall", unit: "", topic: "building" },
  { key: "solar", group: "Building form", docs: DCP, label: "Sunlight", ask: "hours of sunlight to living rooms and open space, for the dwellings and the neighbours", unit: "", topic: "building" },

  { key: "parking_rate", group: "Parking and access", docs: DCP, label: "Car spaces, each dwelling", ask: "car spaces for each dwelling, by bedrooms where the rate depends on them", unit: "spaces", range: [0, 4], topic: "parking", expect: TWO },
  { key: "parking_count", group: "Parking and access", docs: DCP, label: "How parking is counted", ask: "how spaces are rounded, and whether a study or other room counts as a bedroom", unit: "", topic: "parking" },
  { key: "parking_tandem", group: "Parking and access", docs: DCP, label: "Tandem parking", ask: "whether one car may park behind another for these dwellings", unit: "", topic: "parking" },
  { key: "parking_excess", group: "Parking and access", docs: DCP, label: "Parking above the rate", ask: "whether parking above the rate counts as gross floor area", unit: "", topic: "parking" },
  { key: "garage", group: "Parking and access", docs: DCP, label: "Garages and carports", ask: "garage or carport width, position and number facing the street", unit: "", topic: "parking" },
  { key: "driveway_width", group: "Parking and access", docs: DCP, label: "Driveway width", ask: "driveway width; say in the note whether it's a minimum or a maximum", unit: "m", range: [2, 10], topic: "parking" },
  { key: "vehicle_access", group: "Parking and access", docs: DCP, label: "Driveways per property", ask: "how many vehicle crossings a property or dwelling may have", unit: "", topic: "parking" },

  { key: "flood", group: "Land", docs: BOTH, label: "Flood provisions", ask: "what flood planning provisions require of these dwellings", unit: "", topic: "land" },
  { key: "aircraft_noise", group: "Land", docs: BOTH, label: "Aircraft noise provisions", ask: "from which ANEF contour aircraft noise provisions apply, and what they require", unit: "", topic: "land" },
  { key: "acid_sulfate", group: "Land", docs: BOTH, label: "Acid sulfate soils provisions", ask: "which works need consent on each class of acid sulfate soils", unit: "", topic: "land" },
  { key: "other_land", group: "Land", docs: BOTH, label: "Other land provisions", ask: "any other mapped provision that limits a new dwelling, dual occupancy or its subdivision in a residential zone (stormwater, foreshore, biodiversity and the like)", unit: "", topic: "land" },
];

export const slotOf = (key: string): Slot | null => SLOTS.find((s) => s.key === key) ?? null;
const SPEC_GROUPS: readonly SlotGroup[] = ["Open space and landscaping", "Parking and access"];
/** Whether a kind of document is asked for this. */
export const askedOf = (s: Slot, doc: DocType): boolean => (doc === "spec" ? s.docs.includes("dcp") && SPEC_GROUPS.includes(s.group) : s.docs.includes(doc));
export const slotsFor = (doc: DocType): Slot[] => SLOTS.filter((s) => askedOf(s, doc));
