/**
 * Duplex planning standards (calc-spec §10). As the current tool, except the
 * height test uses a proposed height input (default 8.5 m), so it can fail.
 */
import { EngineInputError } from "../core/validate";
import type { StandardsTest, TestStatus } from "../core/verdict";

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
}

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
  if (issues.length) throw new EngineInputError(issues);
  const out = Object.fromEntries(SITE_NUMBER_KEYS.map((k) => [k, s[k]])) as Omit<DuplexSite, "permit" | "zone">;
  return { ...out, permit: s.permit as Permissibility, ...(s.zone !== undefined ? { zone: s.zone as string } : {}) };
}

const passFail = (ok: boolean): TestStatus => (ok ? "pass" : "fail");

export function duplexStandards(site: DuplexSite, gfaEach: number): StandardsTest[] {
  const s = site;
  const fsrMax = s.siteArea * s.maxFSR;
  const g = 2 * gfaEach;
  return [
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
}
