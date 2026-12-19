/**
 * Council and state rule packs (pathway engine P2): planning rules as data,
 * one JSON file per pack in packs/. A new council is a new file, not code.
 * Type-only; the files are checked by validate.ts.
 */

/** Confirmed: read from the instrument, or shown by at least two precedents. VERIFY shows as Unconfirmed, never hidden. */
export type RuleStatus = "Confirmed" | "VERIFY";

/**
 * standard     LEP or SEPP development standard (a DA can seek a cl 4.6 variation)
 * dcp          council DCP control (argued on merit)
 * non_refusal  council can't refuse on this ground if it's met (Housing SEPP)
 * code         complying development standard (no variation)
 */
export type RuleKind = "standard" | "dcp" | "non_refusal" | "code";

/** Existing planning controls a rule can fill. */
export type PackControl = "minLot" | "minFront" | "maxFSR" | "minSub";

/** `upTo` includes the boundary (≤), `under` doesn't (<); the last band has neither. */
export type Band = { upTo?: number; under?: number; value: number };

export type RuleValue =
  | { type: "number"; value: number }
  /** By the area of the lot the dwelling stands on, or of the whole site, or by the dwelling's bedrooms (parking). */
  | { type: "bands"; basis: "whole_site" | "per_lot" | "bedrooms"; bands: Band[] }
  /** From the LEP's own map, or the council pack's value for a control ("council:minLot"). */
  | { type: "from"; from: string; atLeast?: number; fallback?: number }
  /** perM2 × lot area + plus, for lots of `minLot` to `maxLot`; `above` beyond that. */
  | { type: "linear"; perM2: number; plus: number; minLot?: number; maxLot?: number; above?: number; /** m² per dwelling left out of the floor area for one car space; a second space counts. */ carSpace?: number }
  /** No number in the instrument: the precedents' range, if any. */
  | { type: "text"; text: string; min?: number; max?: number };

export type RuleWhen = {
  form?: "attached" | "detached";
  /** Any of these FSR Map areas (from the map, never from the suburb once the map is read). */
  fsrMapArea?: string[];
  lotSizeMapArea?: string[];
  /** Only where parking can come from another road. The evaluator picks it; the rules list always shows it. */
  siteType?: string[];
};

/** What the pathway evaluator (P3) compares a rule's number with. */
export type Measure = "site_area" | "lot" | "frontage" | "frontage_each" | "width" | "width_each" | "height" | "landscaped" | "open_space" | "gfa";

/**
 * Mapped land a rule excludes: any feature on the layer, or only those whose
 * class starts with one of `match`, or (airport noise) from this ANEF up.
 */
export type Exclusion = { layer: string; match?: string[]; from?: number };

export type Rule = {
  id: string;
  label: string;
  value: RuleValue;
  unit: string;
  kind: RuleKind;
  clause: string;
  /** Short name of the instrument, as shown before the clause. */
  instrument: string;
  source: string;
  /** The day it was checked (YYYY-MM-DD). */
  checked: string;
  status: RuleStatus;
  when?: RuleWhen;
  /** Drops out where any of these rules in the same route applies (the mapped FSR gives way to an FSR Map area's table). */
  unless?: string[];
  control?: PackControl;
  /** Tested by the evaluator against this (P3). */
  measure?: Measure;
  /** Shown in the pack's own "Parking and landscaping" list, not under each pathway. Information only. */
  topic?: "parking" | "landscaping";
  /** Land on these maps fails the rule (P3). */
  excludes?: Exclusion[];
  /** "check": being on the map needs checking, but doesn't rule the route out. */
  effect?: "check";
  note?: string;
};

export type PathwayId = "kdr" | "dual_occ" | "dual_occ_torrens" | "semi_torrens";
export type RouteId = "DA" | "CDC" | "LMR";

/** A route lists its rules by id, or points at a state pack. */
export type RouteProgramme = {
  approve: number;
  /** When a variation is needed; as `approve` if not given. */
  approveWithVariation?: number;
  /** After the build, before the Torrens lots can be sold (two-step CDC). */
  subdivision?: number;
  note?: string;
};

/** `timeMonths` is the range seen; `programme` is what the evaluator models (P3). */
export type Route = { rules?: string[]; ref?: string; timeMonths?: [number, number]; programme?: RouteProgramme; twoStep?: boolean; note?: string };

/** Whether the pathway is permitted; information for P3, never filled into a site. */
export type Permission = { value: "Permitted" | "Prohibited" | "Check"; clause: string; status: RuleStatus; note?: string };

export type Pathway = { permission?: Permission; routes: Partial<Record<RouteId, Route>> };

export type Contribution = { id: string; label: string; perAdditionalDwelling: number | null; status: RuleStatus; checked: string; note: string };

export type RulePack = {
  id: string;
  version: number;
  kind: "council" | "state";
  name: string;
  /** The day the pack was last checked (YYYY-MM-DD). */
  checked: string;
  /** From this day its values show Unconfirmed until it's checked again (YYYY-MM-DD). */
  recheckBy: string | null;
  recheckNote?: string;
  /** Council packs: which LEP, and which Clause Application area, they cover. */
  applies?: { lep: string; localProvisions?: string; zones: string[] };
  /** What isn't covered yet. */
  gaps: string[];
  /** Names for map areas the map service returns without a label, by clause. */
  mapAreaByClause?: { layer: "fsr" | "lotSize"; clause: string; area: string }[];
  /** Used only when the FSR Map couldn't be read; never confirms anything. */
  suburbFallback?: { fsrMapArea: string; label: string; suburbs: string[] };
  rules: Rule[];
  pathways: Partial<Record<PathwayId, Pathway>>;
  contributions: Contribution[];
  precedents: string[];
};
