/** The pathway evaluator's inputs and results (pathway engine P3). Type-only. */
import type { CoreInputs } from "../engine/core/types.ts";
import type { SiteRoads } from "../rules/major-roads.ts";
import type { Lodgement } from "../rules/lodgement.ts";
import type { Charged } from "../rules/contributions.ts";
import type { Jurisdiction } from "../rules/resolve.ts";
import type { PriceBase } from "./price.ts";
import type { Measure, PathwayId, RouteId, RuleKind } from "../rules/types.ts";

/** A measurement of the site, and whether someone has confirmed it. */
export type Fact = { value: number | null; confirmed: boolean };

/** A hazard or planning map at the site: what's on it, or that it couldn't be read. */
export type MapLand = {
  status: "found" | "not found" | "failed";
  classes: string[];
  /** The answer is a certificate's: an applied s10.7 (C1) or a council flood certificate (C2b). */
  certificate?: true;
  /** Where the answer came from when it isn't the s10.7 or the Planning Portal's map, e.g. "the council flood certificate". */
  by?: string;
};

/** "check": near a station or centre, but the walk isn't known. "unread": the screen hasn't run. */
export type LmrAnswer = "inside" | "outside" | "check" | "unread";

/** The five kinds of flood land complying development can't be on (Codes SEPP cl 3B.5(1)). */
export type FloodCategory = "storage" | "floodway" | "flowPath" | "highHazard" | "highRisk";
/** What the council or a hydraulic engineer certified about the building area. */
export type FloodCertification = { by: "council" | "engineer"; date: string; answers: Record<FloodCategory, "clear" | "affected" | "not stated"> };
/** The council's answer to a variation certificate application, for the standards named. */
export type VariationCertificate = { outcome: "approved" | "deemed" | "refused"; date: string; standards: string[]; conditions: string | null };

export type PathwaySite = {
  jurisdiction: Jurisdiction;
  /** Zone code, e.g. "R2". */
  zone: string;
  area: Fact;
  /** The two Torrens lots (m²). Two equal lots when not given. */
  lots?: readonly [number, number];
  /** Their street frontages (m), as proposed (C2b). Half the frontage each when not given. */
  lotFrontages?: readonly [number, number];
  /** Whether someone has confirmed the proposed lots; the site area's and frontage's ticks apply when absent. */
  lotsConfirmed?: boolean;
  frontage: Fact;
  /** Width at distances back from the street. */
  widths: readonly { setbackM: number; widthM: number | null }[];
  widthConfirmed: boolean;
  siteType: string | null;
  lotSizeMap: number | null;
  /** "none": read, and the land isn't on the Lot Size Map, so there is no LEP minimum. */
  lotSizeMapState: "value" | "none" | "unknown";
  fsrMap: number | null;
  heightMap: number | null;
  proposedHeight: number;
  /** The site's own planning controls: an unticked or different value holds a test at Unconfirmed. */
  controls: Readonly<Record<string, { value?: number | null; accepted?: boolean | null; none?: true } | undefined>>;
  land: Readonly<Record<string, MapLand | undefined>>;
  lmr: LmrAnswer;
  lmrConfirmed: boolean;
  form: "attached" | "detached" | null;
  /** Car spaces per dwelling. */
  cars: number;
  /** The council area, e.g. "INNER WEST"; null when it isn't known. */
  lga?: string | null;
  /** What a person or an applied s10.7 has settled about permissibility (D3). `confirmed`: someone checked the s 164 exclusions the maps can't answer. */
  permission?: { confirmed?: boolean; certificate?: "Permitted" | "Prohibited" | null };
  /** Streets the site adjoins, for the council's major road list. */
  roads?: SiteRoads | null;
  /** Lots in the street, if a survey of them exists (Inner West lot pattern): the counted ones only. */
  streetLots?: readonly { area: number | null; frontage: number | null }[];
  /** Which street was surveyed, and when (C2b). */
  streetSurvey?: { street: string; checkedAt: string } | null;
  /** Which of the pack's contributions plans may apply (D5d); absent where the pack has one for the whole council. */
  charged?: Charged;
  /** Evidence a person recorded for the new lots, where no LEP minimum settles them (lot-evidence.ts). */
  lotEvidence?: string;
  /** Why the site's width can't be relied on yet (width-check.ts). */
  widthProblem?: string;
  /** When an application was lodged, or is planned to be: which day's rules apply. */
  lodgement?: Lodgement;
  variationCertificate?: VariationCertificate;
  floodCertification?: FloodCertification;
};

/** The street's lot pattern beside a lot-pattern test (C2b). */
export type PatternBasis = {
  basis: "street" | "precedents";
  /** Surveyed lots with a figure for this measure; null for precedents. */
  count: number | null;
  min: number | null;
  lowerQuartile: number | null;
  median: number | null;
  /** How many surveyed lots are no bigger than the site's. */
  atOrBelow: number | null;
  /** The site's lot leans on 1 or 2 surveyed lots: held at Unconfirmed. */
  reliesOnOutliers: boolean;
  street: string | null;
  checkedAt: string | null;
};

export type PathwayMoney = {
  /** The site's costs and programme; null when they aren't complete. Each option changes floor area, price, months and contributions. */
  core: CoreInputs | null;
  /** How price changes with floor area: price ∝ area^e. An assumption, never confirmed. */
  elasticity: number;
  /** The price the comparison scales from, at the floor area it's really for (D2); null when none is known. */
  base: PriceBase | null;
  /** No sales evidence yet: the ranking rests on the Quick screen's price, so it's labelled provisional. */
  provisional?: boolean;
};

/**
 * pass         meets the rule on confirmed values
 * unconfirmed  meets it, or can't be tested, on something not confirmed
 * warning      meets it, but only just (the app's own practical width): Marginal
 * variation    misses it, but a DA can seek a variation (cl 4.6, or merit for a DCP control)
 * certificate  misses a complying development standard the council may allow with a variation certificate: not approved
 * near         misses it with no variation possible, by 10% or less on an unconfirmed measurement
 * fail         rules the option out
 */
export type TestResult = "pass" | "unconfirmed" | "warning" | "variation" | "certificate" | "near" | "fail";

export type PathwayTest = {
  id: string;
  label: string;
  measure: Measure | "build_width" | "permission" | "land" | "lmr";
  kind: RuleKind | null;
  result: TestResult;
  /** "14.45 / 15 m (−3.7%)" or words. */
  detail: string;
  /** Relative margin; negative misses the rule. Null where there's no number. */
  margin: number | null;
  clause: string;
  note: string | null;
  /** The number tested against, and whether the rule itself (not the measurement) is confirmed. */
  limit?: number | null;
  /** The site's measurement, and whether it's confirmed. */
  actual?: number | null;
  actualConfirmed?: boolean;
  ruleConfirmed?: boolean;
  /** Where the rule came from, as a control's source. */
  source?: string;
  /** For a street lot pattern test: what the limit came from (C2b). */
  pattern?: PatternBasis;
};

/** What adopting an option writes to the site's planning controls (P4). */
export type OptionControl = { value: number; source: string; confirmed: boolean; testId: string };
export type OptionControlKey = "minLot" | "minFront" | "maxFSR" | "maxHt" | "minSub";
export type OptionRules = {
  controls: Partial<Record<OptionControlKey, OptionControl>>;
  /** What the frontage minimum is measured on; "width" at `setbackM` from the street. */
  frontageBasis: "whole" | "each" | "width" | null;
  setbackM: number | null;
  /** Whether the pathway is permitted, when it is: by the LEP or Housing SEPP s 166 (D3). Null when it isn't, or isn't known. */
  permission: { value: "Permitted"; source: string; confirmed: boolean } | null;
  /** A floor area formula in place of an FSR (complying development). */
  floorFormula: { perM2: number; plus: number; maxLot: number | null; above: number | null; carSpace: number } | null;
  /** The lots have no figure to meet, only the street's character: the feasibility's lot size stays "not known". */
  lotsOnMerit?: true;
};

/** `needs-certificate`: would pass only if the council grants a variation certificate. Never ranked or recommended. */
export type OptionState = "go" | "marginal" | "needs-certificate" | "no-go" | "not-checked" | "not-available";

/** `price` and `rlv` are at the assumed price, scaled to the option's floor area for comparison only; `current` is the same option at the site's own price (D2). */
export type OptionMoney = { price: number; pricePerM2: number; rlv: number; priceConfirmed: boolean; current: { price: number; rlv: number } | null };

/** The variation certificate an option rests on: the standards it uses, and where it stands. */
export type OptionCertificate = { status: "needed" | "approved" | "deemed" | "refused"; standards: string[]; clauses: string; fee: number; max: number };

export type PathwayOption = {
  key: string;
  pathway: PathwayId;
  route: RouteId;
  label: string;
  state: OptionState;
  tests: PathwayTest[];
  /** The tests that hold the option where it is, worst first; empty when only floor area limits it. */
  binding: PathwayTest[];
  variation: boolean;
  /** Floor area of each dwelling (m²). */
  gfa: number[];
  months: { approve: number; subdivision: number };
  contributions: number;
  /** The part of `contributions` that is a percentage of the building cost, where the council charges one. */
  levy?: { percent: number; amount: number; cost: number };
  certificate?: OptionCertificate;
  /** Passes, but the size or pattern of its new Torrens lots isn't settled: never ranked or recommended. It can still be adopted (held.ts). */
  lotsOpen?: { why: string; fix: string };
  /** The site's width looks wrong, so nothing side by side is ranked until it's settled. */
  widthOpen?: string;
  money: OptionMoney | null;
  /** To check before an offer: no map settles them. */
  checks: string[];
  /** False for the single-house baseline and for two dwellings on one title. */
  rankable: boolean;
  /** The rules the feasibility would use if this option were adopted (P4). */
  rules: OptionRules;
};

export type Unlock = { key: string; label: string; why: string; addsRlv: number; addsGfa: number };

export type PathwayEvaluation =
  | { state: "no-pack"; reason: string }
  | {
      state: "evaluated";
      options: PathwayOption[];
      /** Keys in order, best first. Empty when nothing can be ranked. */
      ranking: string[];
  /** The option to adopt: the first ranked, or null while one worth more isn't settled (the next isn't promoted). */
  recommended: string | null;
      /** The best option and any within 2% of its RLV (D2): too close to call. Empty when none is. */
      close: string[];
      unlocks: Unlock[];
      /** Why nothing is ranked, or null. */
      unranked: string | null;
      /** Ranked before there's sales evidence behind the price. */
      provisional?: true;
      priceBasis: string;
      assumptions: string[];
    };
