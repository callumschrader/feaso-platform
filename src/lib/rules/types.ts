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

export type BandBasis = "whole_site" | "per_lot" | "bedrooms" | "lot_width" | "height_map";
/** Up to `upTo` m high (the last step has none): `value`, plus `per` for each metre of wall above `above`. */
export type HeightStep = { upTo?: number; value: number; per?: number; above?: number };
export type HeightBand = { under?: number; steps: HeightStep[] };

export type RuleValue =
  | { type: "number"; value: number }
  /**
   * By the area of the lot the dwelling stands on, or of the whole site; by the dwelling's bedrooms (parking);
   * by the width of each dwelling's lot; or by the LEP's height limit. Below `from` the table has no value.
   */
  | { type: "bands"; basis: BandBasis; from?: number; bands: Band[] }
  /** A side setback that grows with wall height, by the site's frontage, worked out for a wall of `height` m. A band with no steps is decided on merit. */
  | { type: "by_height"; height: number; text: string; bands: HeightBand[] }
  /** A share of the lot's depth, up to `max` (rear setback). */
  | { type: "depth_share"; share: number; max: number }
  /** From the LEP's own map, or the council pack's value for a control ("council:minLot"). */
  | { type: "from"; from: string; atLeast?: number; fallback?: number }
  /** perM2 × lot area + plus, for lots of `minLot` to `maxLot`; `above` beyond that. */
  | { type: "linear"; perM2: number; plus: number; minLot?: number; maxLot?: number; above?: number; /** m² per dwelling left out of the floor area for one car space; a second space counts. */ carSpace?: number }
  /** No number in the instrument: the precedents' range, if any. */
  | { type: "text"; text: string; min?: number; max?: number }
  /** The width of each dwelling (Codes SEPP cl 3B.13(4)): `frontParking` where its parking is reached from the front street (and, with `lotFrom`, the lot is at least that wide), else `other`. */
  | { type: "dwelling_width"; frontParking: number; other: number; lotFrom?: number };

export type RuleWhen = {
  form?: "attached" | "detached";
  /** Any of these FSR Map areas (from the map, never from the suburb once the map is read). */
  fsrMapArea?: string[];
  lotSizeMapArea?: string[];
  /** Only where parking can come from another road. The evaluator picks it; the rules list always shows it. */
  siteType?: string[];
};

/** What the pathway evaluator (P3) compares a rule's number with. */
export type Measure = "site_area" | "lot" | "frontage" | "frontage_each" | "width" | "width_each" | "height" | "landscaped" | "open_space" | "gfa" | "dwelling_width";

/**
 * Mapped land a rule excludes: any feature on the layer, or only those whose
 * class starts with one of `match`, or (airport noise) from this ANEF up.
 */
export type Exclusion = { layer: string; match?: string[]; from?: number; /** Airport noise: from this ANEC up, on a concept (ANEC) map. */ conceptFrom?: number };

/**
 * Land a SEPP chapter doesn't apply to (Housing SEPP s 164; Package D3). Read
 * in this order: outside `lgas` it's clear; outside the `within` map it's
 * clear; then `layers` decide. With none, `unmapped` says why it can't be
 * checked, and without that the council alone excludes the land.
 */
export type ChapterExclusion = {
  /** The paragraph, e.g. "s 164(a)". */
  clause: string;
  text: string;
  /** Only in these councils. */
  lgas?: string[];
  /** Councils read as not on the list; with `lgas`, any other council is unchecked (the extract's list isn't complete). */
  notLgas?: string[];
  /** Only inside this mapped area. */
  within?: string;
  layers?: Exclusion[];
  /** The map can miss affected land here, so nothing mapped isn't clear unless a certificate says so. */
  partial?: true;
  /** No public map: what would answer it. */
  unmapped?: string;
  /** Why it's open when its layers couldn't settle it; "the map wasn't read" when not given. */
  unread?: string;
};

/**
 * A complying development standard the council can vary with a variation
 * certificate (Codes SEPP Sch 12, from 1 Feb 2027), down (or up) to `to`. Only
 * an approved or deemed approved certificate makes a miss a pass.
 */
export type Varies = {
  /** Applications lodged from this day. */
  from: string;
  to: number;
  /** The standards it uses, out of the pack's maximum. */
  standards: string[];
  clause: string;
  conditions: string[];
  attached?: true;
  /** Car spaces each, at most. */
  cars?: number;
  /** Only where parking is reached from the front street. */
  frontParking?: true;
  /** Never over the LEP's own height limit. */
  withinHeightMap?: true;
};

/** What a state code lets a council vary: the limits every application shares, and each standard. */
export type Variations = { from: string; max: number; /** Extra approval months while a certificate is needed. */ months: number; /** Council fee (A$) for 1, 2, … standards. */ fees: number[]; source: string; standards: { clause: string; label: string; limit: string; sch: string }[] };

/** `separation`: between detached dwellings; `separation_ground`: up to 4.5 m high, where that's less. */
export type EnvelopeRole = "front" | "side" | "rear" | "depth" | "separation" | "separation_ground";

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
  /** The page of the source document, for a pack read from uploaded documents (D5). */
  page?: number;
  /** The day it was checked (YYYY-MM-DD). */
  checked: string;
  status: RuleStatus;
  /** The LEP says cl 4.6 can't vary it, so any miss is No-go (D5). */
  noVariation?: true;
  /** Any miss is a No-go here, though cl 4.6 could vary it (owner, 2 Jan 2027: Inner West lot sizes). */
  mustMeet?: true;
  /** Each new lot narrower than this (m) is Unconfirmed, whatever the figure says. */
  meritUnder?: number;
  when?: RuleWhen;
  /** Only for an application lodged from, or before, this day. */
  lodged?: { from?: string; before?: string };
  /** A miss can be allowed by a variation certificate. */
  varies?: Varies;
  /** Flood control land needs certifying (Codes SEPP cl 3B.5). */
  certify?: "flood";
  /** Compared only with the street's surveyed lots, on merit: never a No-go by itself. */
  streetOnly?: true;
  /** Nothing tests it: listed to check before an offer. */
  toCheck?: true;
  /** Drops out where any of these rules in the same route applies (the mapped FSR gives way to an FSR Map area's table). */
  unless?: string[];
  control?: PackControl;
  /** Tested by the evaluator against this (P3). */
  measure?: Measure;
  /** Shown once in the pack's own list for the topic, not under each pathway. Information only. */
  topic?: "parking" | "landscaping" | "building" | "land";
  /** Which side of the buildable envelope it sets: only the floor area check uses it, never a test. */
  envelope?: EnvelopeRole;
  /** The rule rests on something to measure on site: an open To resolve item until the named checklist item is settled. */
  measureOnSite?: { item: string; check: string };
  /** Land on these maps fails the rule (P3). */
  excludes?: Exclusion[];
  /** The chapter's excluded land (D3): in place of `excludes`. */
  chapter?: ChapterExclusion[];
  /** Fails on these site types (s 169: no battle-axe lots). */
  notSiteType?: string[];
  /** From the Lot Size Map: land off the map has no minimum under the instrument, which a lookup records as "No minimum" (D3). */
  offMap?: "none";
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
export type Permission = { value: "Permitted" | "Prohibited" | "Check"; clause: string; status: RuleStatus; note?: string; /** At best Unconfirmed, whatever the maps say. */ unconfirmed?: true };

/** `permission` is the general answer (attached, where `detachedPermission` is given for the other form). */
export type Pathway = { permission?: Permission; detachedPermission?: Permission; routes: Partial<Record<RouteId, Route>> };

/** A levy as a percentage of the whole cost, by that cost (A$ with GST). */
export type LevyBand = { upTo?: number; percent: number };

/** A fixed amount for each additional dwelling, or a percentage of the cost of the work (`percentOfCost`). */
/**
 * A contributions plan's own land, where a council has several (D5c): its suburbs, as no map layer gives it.
 * `part`: the plan covers only part of them, so a person checks the plan's map.
 */
export type ContributionArea = { name: string; suburbs: string[]; part?: true };
export type Contribution = { /** Only for a site in this area. */ area?: ContributionArea;  id: string; label: string; perAdditionalDwelling: number | null; percentOfCost?: LevyBand[]; status: RuleStatus; checked: string; note: string };

/** A contributions plan this pack doesn't hold, and the land it's for (D5d): a site there pays under that plan instead. `zones`: only land in these, where the plan says so. */
export type OtherPlan = { title: string; land: string | null; suburbs: string[]; /** True: only part of these suburbs, so a person checks its map. False: all of them. Missing: nobody said, so it's asked too. */ part?: boolean; zones?: string[]; url: string | null; /** Expected but never uploaded: a site on its land has its contributions unconfirmed until a person says which plan applies. */ missing?: true };

/** A document newer than the ones the pack was read from, found by "Check for updates" (D5d). */
export type NewerDocument = { kind: "lep" | "dcp" | "contributions"; title: string; date: string | null; url: string | null; note: string | null };

/** Streets a DCP gives a deeper front setback; `section` is the stretch it applies to, to confirm by hand. */
export type MajorRoads = { setback: number; clause: string; roads: { name: string; section?: string }[] };

export type RulePack = {
  id: string;
  version: number;
  kind: "council" | "state";
  name: string;
  /** The day the pack was last checked (YYYY-MM-DD). */
  checked: string;
  /** A state pack's values show Unconfirmed from this day. A council pack is due for "Check for updates" then, and nothing else changes (D5d). */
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
  variations?: Variations;
  otherPlans?: OtherPlan[];
  /** Added when the pack is read, never stored with it: see pack-checks.ts. */
  newer?: NewerDocument[];
  majorRoads?: MajorRoads;
  /** DCP chapters and plans the pack already holds, so research doesn't look for them. */
  covered?: string[];
  /** Council-specific checks before an offer, and what answers them. */
  priorChecks?: { item: string; answeredBy: string; /** A BYDA plan can help answer it (D4). */ byda?: { asset: "pole"; withinM: number } }[];
  precedents: string[];
};
