/**
 * Duplex planning standards (calc-spec §10). As the current tool, except:
 * - the height test uses a proposed height input (default 8.5 m), so it can fail;
 * - a test that relies on an unconfirmed value (`unconfirmed`) is "unresolved"
 *   whatever the numbers say, so the verdict is at best Marginal;
 * - a failed test for which a variation is sought (`variations`, e.g. under
 *   cl 4.6) is "unresolved" with `variation: "sought"` instead of a fail. On a
 *   test that passes, the variation is ignored (`variation: "not-needed"`).
 *
 * Adopted pathways (pathway engine P4) add optional keys, all absent until a
 * pathway is adopted, so every other request and result is unchanged:
 * - `pathway: "semi_torrens"`: the semi-detached tests, per lot;
 * - `omit`: tests the pathway has no rule for (their minimums aren't needed);
 * - `frontageBasis`: what `frontage` and `minFront` measure;
 * - `maxGfa`: a floor area limit (m², both dwellings) in place of the FSR (CDC);
 * - `undetermined`: a lot minimum nobody knows yet, accepted to check later
 *   (D3): its test is unresolved, "Not known – check later";
 * - `assumed`: the floor area or price came from the adopted pathway and isn't
 *   confirmed, so the verdict is at best Marginal.
 */
import { checkKeyList, markUnconfirmed, markUndetermined, markVariations, UNDETERMINED_TESTS, type UndeterminedTestId } from "../core/standards-marks.ts";
import { EngineInputError } from "../core/validate.ts";
import type { StandardsTest, TestStatus } from "../core/verdict.ts";

export const PERMISSIBILITY = ["Permitted", "Prohibited", "Check"] as const;
export type Permissibility = (typeof PERMISSIBILITY)[number];

export const DEFAULT_PROPOSED_HEIGHT = 8.5;

export interface DuplexSite {
  siteArea: number;
  frontage: number;
  /** Minimum lot size for dual occupancy (m²). */
  minLot: number;
  /** Minimum frontage (m). */
  minFront: number;
  maxFSR: number;
  /** Maximum building height (m). */
  maxHt: number;
  /** Minimum subdivision lot size (m²). */
  minSub: number;
  permit: Permissibility;
  zone?: string;
  /** Proposed building height (m). */
  proposedHeight: number;
  /** Values not yet confirmed (e.g. a placeholder control). Default none. */
  unconfirmed?: UnconfirmableKey[];
  /** Tests for which a variation is sought. Default none. */
  variations?: VariableTestId[];
  /** Adopted pathway (P4); absent = dual occupancy. */
  pathway?: "semi_torrens";
  /** Tests that don't apply to the adopted pathway. */
  omit?: OmittableTestId[];
  /** Tests whose minimum isn't known, accepted to check later (D3); absent = none. */
  undetermined?: UndeterminedTestId[];
  /** "each": each lot's half of the frontage. "width": `frontage` is the width at the building line. Absent: the whole frontage. */
  frontageBasis?: FrontageBasis;
  /** Most floor area allowed, both dwellings (m²); replaces the FSR. */
  maxGfa?: number;
  /** Set by adopting a pathway and not yet confirmed. */
  assumed?: AssumedKey[];
}

export const OMITTABLE_TESTS = ["siteArea", "frontage", "subdivision"] as const;
export type OmittableTestId = (typeof OMITTABLE_TESTS)[number];
export const FRONTAGE_BASES = ["each", "width"] as const;
export type FrontageBasis = (typeof FRONTAGE_BASES)[number];
export const ASSUMED_KEYS = ["gfaEach", "price", "contributions"] as const;
export type AssumedKey = (typeof ASSUMED_KEYS)[number];
/** The minimum each test that can be left out needs. */
const OMIT_KEY: Readonly<Record<OmittableTestId, "minLot" | "minFront" | "minSub">> = { siteArea: "minLot", frontage: "minFront", subdivision: "minSub" };

/** Standards tests a variation can be sought for (never permissibility). */
export const VARIABLE_TESTS = ["siteArea", "frontage", "fsr", "height", "subdivision"] as const;
export type VariableTestId = (typeof VARIABLE_TESTS)[number];

/** Site values that can be marked unconfirmed. */
export const UNCONFIRMABLE_KEYS = ["siteArea", "frontage", "minLot", "minFront", "maxFSR", "maxHt", "minSub"] as const;
export type UnconfirmableKey = (typeof UNCONFIRMABLE_KEYS)[number];

/** The site values each standards test relies on. */
export const TEST_DEPENDS_ON: Readonly<Record<string, readonly UnconfirmableKey[]>> = {
  permissibility: [],
  siteArea: ["siteArea", "minLot"],
  frontage: ["frontage", "minFront"],
  fsr: ["siteArea", "maxFSR"],
  height: ["maxHt"],
  subdivision: ["siteArea", "minSub"],
};

const SITE_NUMBER_KEYS = ["siteArea", "frontage", "minLot", "minFront", "maxFSR", "maxHt", "minSub", "proposedHeight"] as const;

/** Fills `proposedHeight` when it's missing; everything else must be given. */
export function duplexSiteWithDefaults<T extends object>(site: T): T & { proposedHeight: number } {
  const s = site as T & { proposedHeight?: number };
  return { ...site, proposedHeight: s.proposedHeight ?? DEFAULT_PROPOSED_HEIGHT };
}

export function validateDuplexSite(x: unknown): DuplexSite {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw new EngineInputError(["site must be an object"]);
  const s = x as Record<string, unknown>;
  const issues: string[] = [];
  const omitted = Array.isArray(s.omit) ? (s.omit as unknown[]) : [];
  const undetermined = UNDETERMINED_TESTS.filter((t) => Array.isArray(s.undetermined) && (s.undetermined as unknown[]).includes(t));
  const notNeeded = new Set<string>([...OMITTABLE_TESTS.filter((t) => omitted.includes(t) || (undetermined as string[]).includes(t)).map((t) => OMIT_KEY[t]), ...(s.maxGfa !== undefined ? ["maxFSR"] : [])]);
  for (const k of SITE_NUMBER_KEYS) {
    if (notNeeded.has(k)) continue;
    const v = s[k];
    if (v === undefined) issues.push(`site.${k}: missing`);
    else if (typeof v !== "number" || !Number.isFinite(v)) issues.push(`site.${k}: must be a number`);
    else if (v < 0) issues.push(`site.${k}: must not be negative`);
  }
  if (!(PERMISSIBILITY as readonly unknown[]).includes(s.permit)) issues.push(`site.permit: must be one of ${PERMISSIBILITY.join(", ")}`);
  if (s.zone !== undefined && typeof s.zone !== "string") issues.push("site.zone: must be text");
  const unconfirmed = s.unconfirmed;
  checkKeyList(unconfirmed, UNCONFIRMABLE_KEYS, "site.unconfirmed", (k) => `"${k}" can't be marked unconfirmed`, issues);
  const variations = s.variations;
  checkKeyList(variations, VARIABLE_TESTS, "site.variations", (k) => `no variation can be sought for "${k}"`, issues);
  checkKeyList(s.omit, OMITTABLE_TESTS, "site.omit", (k) => `"${k}" can't be left out`, issues);
  checkKeyList(s.undetermined, UNDETERMINED_TESTS, "site.undetermined", (k) => `"${k}" can't be left as not known`, issues);
  checkKeyList(s.assumed, ASSUMED_KEYS, "site.assumed", (k) => `"${k}" can't be assumed`, issues);
  if (s.pathway !== undefined && s.pathway !== "semi_torrens") issues.push("site.pathway: not a pathway the engine knows");
  if (s.frontageBasis !== undefined && !(FRONTAGE_BASES as readonly unknown[]).includes(s.frontageBasis)) issues.push(`site.frontageBasis: must be one of ${FRONTAGE_BASES.join(", ")}`);
  if (s.maxGfa !== undefined && !(typeof s.maxGfa === "number" && Number.isFinite(s.maxGfa) && s.maxGfa >= 0)) issues.push("site.maxGfa: must be a number, not negative");
  if (issues.length) throw new EngineInputError(issues);
  // A minimum that isn't needed reads as 0; its test is left out below.
  const out = Object.fromEntries(SITE_NUMBER_KEYS.map((k) => [k, notNeeded.has(k) ? 0 : s[k]])) as Omit<DuplexSite, "permit" | "zone" | "unconfirmed">;
  return {
    ...out,
    permit: s.permit as Permissibility,
    ...(s.zone !== undefined ? { zone: s.zone as string } : {}),
    ...(Array.isArray(unconfirmed) && unconfirmed.length ? { unconfirmed: [...new Set(unconfirmed as UnconfirmableKey[])] } : {}),
    ...(Array.isArray(variations) && variations.length ? { variations: [...new Set(variations as VariableTestId[])] } : {}),
    ...(s.pathway !== undefined ? { pathway: "semi_torrens" as const } : {}),
    ...(omitted.length ? { omit: [...new Set(omitted as OmittableTestId[])] } : {}),
    ...(undetermined.length ? { undetermined } : {}),
    ...(s.frontageBasis !== undefined ? { frontageBasis: s.frontageBasis as FrontageBasis } : {}),
    ...(s.maxGfa !== undefined ? { maxGfa: s.maxGfa as number } : {}),
    ...(Array.isArray(s.assumed) && s.assumed.length ? { assumed: [...new Set(s.assumed as AssumedKey[])] } : {}),
  };
}

const passFail = (ok: boolean): TestStatus => (ok ? "pass" : "fail");

export function duplexStandards(site: DuplexSite, gfaEach: number): StandardsTest[] {
  const s = site;
  const semi = s.pathway === "semi_torrens";
  const fsrMax = s.maxGfa ?? s.siteArea * s.maxFSR;
  const front = s.frontageBasis === "each" ? Math.round((s.frontage / 2) * 100) / 100 : s.frontage;
  const frontLabel = s.frontageBasis === "each" ? "Frontage of each lot ≥ min" : s.frontageBasis === "width" ? "Width at the building line ≥ min" : "Frontage ≥ min";
  const g = 2 * gfaEach;
  const unconfirmed = new Set<string>(s.unconfirmed ?? []);
  const tests: StandardsTest[] = [
    {
      id: "permissibility",
      label: semi ? "Semi-detached permitted in zone" : "Dual occupancy permitted in zone",
      status: s.permit === "Permitted" ? "pass" : s.permit === "Prohibited" ? "fail" : "unresolved",
      detail: s.zone ?? "",
    },
    { id: "siteArea", label: "Site area ≥ min lot", status: passFail(s.siteArea >= s.minLot), detail: `${s.siteArea} / ${s.minLot} m²` },
    { id: "frontage", label: frontLabel, status: passFail(front >= s.minFront), detail: `${front} / ${s.minFront} m` },
    { id: "fsr", label: s.maxGfa !== undefined ? "GFA within the CDC limit" : semi ? "GFA within FSR (per lot)" : "GFA within FSR", status: passFail(g <= fsrMax), detail: `${Math.round(g)} / ${Math.round(fsrMax)} m²` },
    { id: "height", label: "Height within limit", status: passFail(s.proposedHeight <= s.maxHt), detail: `${s.proposedHeight} / ${s.maxHt} m` },
    {
      id: "subdivision",
      label: semi ? "Each lot ≥ min lot" : "Subdivision lots ≥ min",
      status: passFail(s.siteArea / 2 >= s.minSub),
      detail: `${Math.round(s.siteArea / 2)} / ${s.minSub} m²`,
    },
  ];
  const omit = new Set<string>(s.omit ?? []);
  const kept = omit.size ? tests.filter((t) => !omit.has(t.id)) : tests;
  const marked = markUndetermined(markUnconfirmed(markVariations(kept, new Set(s.variations ?? [])), unconfirmed, TEST_DEPENDS_ON), s.undetermined);
  if (!s.assumed?.length) return marked;
  const out = s.assumed.includes("gfaEach") ? marked.map((t): StandardsTest => (t.id === "fsr" && t.status !== "fail" ? { ...t, status: "unresolved", unconfirmed: [...(t.unconfirmed ?? []), "gfaEach"] } : t)) : [...marked];
  // The council's plan for this land isn't in the rules, so what it charges isn't known (D5d).
  if (s.assumed.includes("contributions")) out.push({ id: CONTRIBUTIONS_TEST, label: "Contributions plan known for this land", status: "unresolved", detail: "Plan not in the rules", unconfirmed: ["contributions"] });
  return s.assumed.includes("price") ? [...out, { id: PRICE_TEST, label: "Sale price has evidence for this product", status: "unresolved", detail: "Scaled price, not sales", unconfirmed: ["price"] }] : out;
}

/** The extra test while an adopted pathway's price has no sales behind it. */
export const PRICE_TEST = "priceEvidence";
/** The extra test while a contributions plan that isn't in the rules may be the site's. */
export const CONTRIBUTIONS_TEST = "contributionsPlan";
