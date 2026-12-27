/**
 * Townhouse (multi dwelling housing) planning standards (calc-spec §10).
 * The unconfirmed-value and variation-sought rules are the same as for duplex
 * (core/standards-marks.ts).
 *
 * - siteArea: site area ≥ min lot for multi dwelling housing
 * - sitePerDwelling: site area ÷ dwellings ≥ the control; left out when the control isn't set
 * - frontage, fsr (dwellings × GFA each), height: as for duplex
 * - subdivision: Torrens title only, site area ÷ dwellings ≥ min subdivision lot;
 *   left out for strata and community title
 */
import { checkKeyList, markUnconfirmed, markUndetermined, markVariations, UNDETERMINED_TESTS, type UndeterminedTestId } from "../core/standards-marks.ts";
import { EngineInputError } from "../core/validate.ts";
import type { StandardsTest, TestStatus } from "../core/verdict.ts";
import { DEFAULT_PROPOSED_HEIGHT, PERMISSIBILITY, type Permissibility } from "../duplex/standards.ts";
import { TOWNHOUSE_TITLES, type TownhouseTitle } from "./product.ts";

export interface TownhouseSite {
  siteArea: number;
  frontage: number;
  /** Minimum lot size for multi dwelling housing (m²). */
  minLot: number;
  /** Minimum frontage (m). */
  minFront: number;
  maxFSR: number;
  /** Maximum building height (m). */
  maxHt: number;
  /** Minimum site area per dwelling (m²), where the LEP sets one (e.g. Kiama cl 4.1E). */
  sitePerDwelling?: number;
  /** Minimum subdivision lot size (m²); needed for Torrens title only. */
  minSub?: number;
  /** How the lots will be titled (from the product): the subdivision test applies to Torrens only. */
  title: TownhouseTitle;
  permit: Permissibility;
  zone?: string;
  /** Proposed building height (m). */
  proposedHeight: number;
  unconfirmed?: TownhouseUnconfirmableKey[];
  variations?: TownhouseVariableTestId[];
  /** Tests the council has no minimum for (their minimums aren't needed). Default none. */
  omit?: TownhouseOmittableTestId[];
  /** Tests whose minimum isn't known, accepted to check later (D3). Default none. */
  undetermined?: UndeterminedTestId[];
}

export const TOWNHOUSE_OMITTABLE_TESTS = ["siteArea", "frontage", "subdivision"] as const;
export type TownhouseOmittableTestId = (typeof TOWNHOUSE_OMITTABLE_TESTS)[number];
const OMIT_KEY: Readonly<Record<TownhouseOmittableTestId, "minLot" | "minFront" | "minSub">> = { siteArea: "minLot", frontage: "minFront", subdivision: "minSub" };

export const TOWNHOUSE_VARIABLE_TESTS = ["siteArea", "sitePerDwelling", "frontage", "fsr", "height", "subdivision"] as const;
export type TownhouseVariableTestId = (typeof TOWNHOUSE_VARIABLE_TESTS)[number];

export const TOWNHOUSE_UNCONFIRMABLE_KEYS = ["siteArea", "frontage", "minLot", "minFront", "maxFSR", "maxHt", "minSub", "sitePerDwelling"] as const;
export type TownhouseUnconfirmableKey = (typeof TOWNHOUSE_UNCONFIRMABLE_KEYS)[number];

export const TOWNHOUSE_TEST_DEPENDS_ON: Readonly<Record<string, readonly TownhouseUnconfirmableKey[]>> = {
  permissibility: [],
  siteArea: ["siteArea", "minLot"],
  sitePerDwelling: ["siteArea", "sitePerDwelling"],
  frontage: ["frontage", "minFront"],
  fsr: ["siteArea", "maxFSR"],
  height: ["maxHt"],
  subdivision: ["siteArea", "minSub"],
};

const REQUIRED_NUMBERS = ["siteArea", "frontage", "minLot", "minFront", "maxFSR", "maxHt", "proposedHeight"] as const;
const OPTIONAL_NUMBERS = ["sitePerDwelling", "minSub"] as const;

/** Fills `proposedHeight` when it's missing (8.5 m, as duplex). */
export function townhouseSiteWithDefaults<T extends object>(site: T): T & { proposedHeight: number } {
  const s = site as T & { proposedHeight?: number };
  return { ...site, proposedHeight: s.proposedHeight ?? DEFAULT_PROPOSED_HEIGHT };
}

export function validateTownhouseSite(x: unknown): TownhouseSite {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw new EngineInputError(["site must be an object"]);
  const s = x as Record<string, unknown>;
  const issues: string[] = [];
  const checkNumber = (k: string, v: unknown) => {
    if (typeof v !== "number" || !Number.isFinite(v)) issues.push(`site.${k}: must be a number`);
    else if (v < 0) issues.push(`site.${k}: must not be negative`);
  };
  const omit = TOWNHOUSE_OMITTABLE_TESTS.filter((t) => Array.isArray(s.omit) && (s.omit as unknown[]).includes(t));
  const undetermined = UNDETERMINED_TESTS.filter((t) => Array.isArray(s.undetermined) && (s.undetermined as unknown[]).includes(t));
  const notNeeded = new Set<string>([...omit, ...undetermined].map((t) => OMIT_KEY[t]));
  for (const k of REQUIRED_NUMBERS) {
    if (notNeeded.has(k)) continue;
    if (s[k] === undefined) issues.push(`site.${k}: missing`);
    else checkNumber(k, s[k]);
  }
  for (const k of OPTIONAL_NUMBERS) if (s[k] !== undefined) checkNumber(k, s[k]);
  if (!(TOWNHOUSE_TITLES as readonly unknown[]).includes(s.title)) issues.push(`site.title: must be one of ${TOWNHOUSE_TITLES.join(", ")}`);
  else if (s.title === "Torrens" && s.minSub === undefined && !notNeeded.has("minSub")) issues.push("site.minSub: missing (needed for Torrens title)");
  if (!(PERMISSIBILITY as readonly unknown[]).includes(s.permit)) issues.push(`site.permit: must be one of ${PERMISSIBILITY.join(", ")}`);
  if (s.zone !== undefined && typeof s.zone !== "string") issues.push("site.zone: must be text");
  checkKeyList(s.unconfirmed, TOWNHOUSE_UNCONFIRMABLE_KEYS, "site.unconfirmed", (k) => `"${k}" can't be marked unconfirmed`, issues);
  checkKeyList(s.variations, TOWNHOUSE_VARIABLE_TESTS, "site.variations", (k) => `no variation can be sought for "${k}"`, issues);
  checkKeyList(s.omit, TOWNHOUSE_OMITTABLE_TESTS, "site.omit", (k) => `"${k}" can't be left out`, issues);
  checkKeyList(s.undetermined, UNDETERMINED_TESTS, "site.undetermined", (k) => `"${k}" can't be left as not known`, issues);
  if (issues.length) throw new EngineInputError(issues);

  // A minimum that isn't needed reads as 0; its test is left out below.
  const out = Object.fromEntries(REQUIRED_NUMBERS.map((k) => [k, notNeeded.has(k) ? 0 : s[k]])) as Pick<TownhouseSite, (typeof REQUIRED_NUMBERS)[number]>;
  const unconfirmed = s.unconfirmed as TownhouseUnconfirmableKey[] | undefined;
  const variations = s.variations as TownhouseVariableTestId[] | undefined;
  return {
    ...out,
    ...(s.sitePerDwelling !== undefined ? { sitePerDwelling: s.sitePerDwelling as number } : {}),
    ...(s.minSub !== undefined ? { minSub: s.minSub as number } : {}),
    title: s.title as TownhouseTitle,
    permit: s.permit as Permissibility,
    ...(s.zone !== undefined ? { zone: s.zone as string } : {}),
    ...(unconfirmed?.length ? { unconfirmed: [...new Set(unconfirmed)] } : {}),
    ...(variations?.length ? { variations: [...new Set(variations)] } : {}),
    ...(omit.length ? { omit } : {}),
    ...(undetermined.length ? { undetermined } : {}),
  };
}

const passFail = (ok: boolean): TestStatus => (ok ? "pass" : "fail");

export function townhouseStandards(site: TownhouseSite, dwellings: number, gfaEach: number): StandardsTest[] {
  const s = site;
  const n = dwellings;
  const fsrMax = s.siteArea * s.maxFSR;
  const g = n * gfaEach;
  const perDwelling = s.siteArea / n;
  const tests: StandardsTest[] = [
    {
      id: "permissibility",
      label: "Multi dwelling housing permitted in zone",
      status: s.permit === "Permitted" ? "pass" : s.permit === "Prohibited" ? "fail" : "unresolved",
      detail: s.zone ?? "",
    },
    { id: "siteArea", label: "Site area ≥ min lot", status: passFail(s.siteArea >= s.minLot), detail: `${s.siteArea} / ${s.minLot} m²` },
  ];
  if (s.sitePerDwelling !== undefined) {
    tests.push({
      id: "sitePerDwelling",
      label: "Site area per dwelling ≥ min",
      status: passFail(perDwelling >= s.sitePerDwelling),
      detail: `${Math.round(perDwelling)} / ${s.sitePerDwelling} m²`,
    });
  }
  tests.push(
    { id: "frontage", label: "Frontage ≥ min", status: passFail(s.frontage >= s.minFront), detail: `${s.frontage} / ${s.minFront} m` },
    { id: "fsr", label: "GFA within FSR", status: passFail(g <= fsrMax), detail: `${Math.round(g)} / ${Math.round(fsrMax)} m²` },
    { id: "height", label: "Height within limit", status: passFail(s.proposedHeight <= s.maxHt), detail: `${s.proposedHeight} / ${s.maxHt} m` },
  );
  if (s.title === "Torrens" && (s.minSub !== undefined || s.undetermined?.includes("subdivision"))) {
    tests.push({
      id: "subdivision",
      label: "Torrens lots ≥ min",
      status: passFail(perDwelling >= (s.minSub ?? 0)),
      detail: `${Math.round(perDwelling)} / ${s.minSub} m²`,
    });
  }
  const kept = s.omit?.length ? tests.filter((t) => !(s.omit as readonly string[]).includes(t.id)) : tests;
  return markUndetermined(markUnconfirmed(markVariations(kept, new Set(s.variations ?? [])), new Set<string>(s.unconfirmed ?? []), TOWNHOUSE_TEST_DEPENDS_ON), s.undetermined);
}
