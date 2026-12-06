/**
 * Duplex planning standards (calc-spec §10). As the current tool, except:
 * - the height test uses a proposed height input (default 8.5 m), so it can fail;
 * - a test that relies on an unconfirmed value (`unconfirmed`) is "unresolved"
 *   whatever the numbers say, so the verdict is at best Marginal;
 * - a failed test for which a variation is sought (`variations`, e.g. under
 *   cl 4.6) is "unresolved" with `variation: "sought"` instead of a fail. On a
 *   test that passes, the variation is ignored (`variation: "not-needed"`).
 */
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
}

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
  for (const k of SITE_NUMBER_KEYS) {
    const v = s[k];
    if (v === undefined) issues.push(`site.${k}: missing`);
    else if (typeof v !== "number" || !Number.isFinite(v)) issues.push(`site.${k}: must be a number`);
    else if (v < 0) issues.push(`site.${k}: must not be negative`);
  }
  if (!(PERMISSIBILITY as readonly unknown[]).includes(s.permit)) issues.push(`site.permit: must be one of ${PERMISSIBILITY.join(", ")}`);
  if (s.zone !== undefined && typeof s.zone !== "string") issues.push("site.zone: must be text");
  const unconfirmed = s.unconfirmed;
  if (unconfirmed !== undefined) {
    if (!Array.isArray(unconfirmed)) issues.push("site.unconfirmed: must be a list");
    else {
      for (const k of unconfirmed) {
        if (!(UNCONFIRMABLE_KEYS as readonly unknown[]).includes(k)) issues.push(`site.unconfirmed: "${String(k)}" can't be marked unconfirmed`);
      }
    }
  }
  const variations = s.variations;
  if (variations !== undefined) {
    if (!Array.isArray(variations)) issues.push("site.variations: must be a list");
    else {
      for (const k of variations) {
        if (!(VARIABLE_TESTS as readonly unknown[]).includes(k)) issues.push(`site.variations: no variation can be sought for "${String(k)}"`);
      }
    }
  }
  if (issues.length) throw new EngineInputError(issues);
  const out = Object.fromEntries(SITE_NUMBER_KEYS.map((k) => [k, s[k]])) as Omit<DuplexSite, "permit" | "zone" | "unconfirmed">;
  return {
    ...out,
    permit: s.permit as Permissibility,
    ...(s.zone !== undefined ? { zone: s.zone as string } : {}),
    ...(Array.isArray(unconfirmed) && unconfirmed.length ? { unconfirmed: [...new Set(unconfirmed as UnconfirmableKey[])] } : {}),
    ...(Array.isArray(variations) && variations.length ? { variations: [...new Set(variations as VariableTestId[])] } : {}),
  };
}

const passFail = (ok: boolean): TestStatus => (ok ? "pass" : "fail");

export function duplexStandards(site: DuplexSite, gfaEach: number): StandardsTest[] {
  const s = site;
  const fsrMax = s.siteArea * s.maxFSR;
  const g = 2 * gfaEach;
  const unconfirmed = new Set(s.unconfirmed ?? []);
  const tests: StandardsTest[] = [
    {
      id: "permissibility",
      label: "Dual occupancy permitted in zone",
      status: s.permit === "Permitted" ? "pass" : s.permit === "Prohibited" ? "fail" : "unresolved",
      detail: s.zone ?? "",
    },
    { id: "siteArea", label: "Site area ≥ min lot", status: passFail(s.siteArea >= s.minLot), detail: `${s.siteArea} / ${s.minLot} m²` },
    { id: "frontage", label: "Frontage ≥ min", status: passFail(s.frontage >= s.minFront), detail: `${s.frontage} / ${s.minFront} m` },
    { id: "fsr", label: "GFA within FSR", status: passFail(g <= fsrMax), detail: `${Math.round(g)} / ${Math.round(fsrMax)} m²` },
    { id: "height", label: "Height within limit", status: passFail(s.proposedHeight <= s.maxHt), detail: `${s.proposedHeight} / ${s.maxHt} m` },
    {
      id: "subdivision",
      label: "Subdivision lots ≥ min",
      status: passFail(s.siteArea / 2 >= s.minSub),
      detail: `${Math.round(s.siteArea / 2)} / ${s.minSub} m²`,
    },
  ];
  return markUnconfirmed(markVariations(tests, new Set(s.variations ?? [])), unconfirmed);
}

/** A failed test with a variation sought becomes unresolved; on a pass the variation isn't needed. */
function markVariations(tests: StandardsTest[], variations: ReadonlySet<string>): StandardsTest[] {
  if (!variations.size) return tests;
  return tests.map((t) => {
    if (!variations.has(t.id)) return t;
    return t.status === "fail" ? { ...t, status: "unresolved", variation: "sought" } : { ...t, variation: "not-needed" };
  });
}

/** A test relying on any unconfirmed value becomes unresolved, listing those values. */
function markUnconfirmed(tests: StandardsTest[], unconfirmed: ReadonlySet<UnconfirmableKey>): StandardsTest[] {
  if (!unconfirmed.size) return tests;
  return tests.map((t) => {
    const keys = (TEST_DEPENDS_ON[t.id] ?? []).filter((k) => unconfirmed.has(k));
    return keys.length ? { ...t, status: "unresolved", unconfirmed: keys } : t;
  });
}
