import { allowanceOf } from "./risk.ts";

/**
 * Due-diligence checklist items, as in the current tool (stored in
 * `sites.checks` as `{ "<item>": { s: status, n: note } }`; an Issue carries
 * more, see risk.ts).
 */
export const CHECKLIST = {
  "Site constraints": [
    "Heritage item or conservation area",
    "Flood planning area",
    "Bushfire prone land",
    "Aircraft noise (ANEF 20+) – acoustic report",
    "Acid sulfate soils",
    "Easements / Sydney Water sewer or stormwater assets",
    "Contamination (previous uses)",
    "Significant trees / tree controls",
    "Slope, fill or geotech issues",
    "Classified road, road widening or access",
  ],
  "DCP controls": [
    "Front, side and rear setbacks",
    "Landscaped / pervious area",
    "Private open space",
    "Solar access and overshadowing",
    "Visual and acoustic privacy",
    "Car parking and driveway",
    "Stormwater / OSD trigger",
    "Streetscape and built form",
    "Waste storage",
  ],
  "Due diligence": [
    "Section 10.7 planning certificate",
    "Title search and deposited plan",
    "Sydney Water sewer diagram",
    "Dial Before You Dig",
    "Pre-DA meeting with council",
    "Building, pest and asbestos inspection",
  ],
} as const;

export const CHECKLIST_ITEMS: readonly string[] = Object.values(CHECKLIST).flat();

/** `sev` and the rest go with "Issue" only (risk.ts). No `sev`: marked before the two choices existed, so a deal-breaker. */
export type ChecklistEntry = { s?: string; n?: string; sev?: string; cost?: number | null; months?: number | null; phase?: string; firm?: boolean };
export type Checks = Record<string, ChecklistEntry | undefined>;

export interface ChecklistSummary {
  total: number;
  /** Items with any status (as in the current tool, "Needs review" counts as done). */
  done: number;
  /** Issues that force No-go: deal-breakers, and allowances that aren't complete. */
  issues: number;
  /** A reason for each of those, except Issues marked before the two choices existed (counted only). */
  stops?: string[];
}

/** Counts known checklist items only; unknown keys in `checks` are ignored. */
export function summariseChecklist(checks: Checks = {}, items: readonly string[] = CHECKLIST_ITEMS): ChecklistSummary {
  let done = 0;
  let issues = 0;
  const stops: string[] = [];
  for (const item of items) {
    const e = checks[item];
    if (e?.s) done++;
    if (e?.s !== "Issue" || allowanceOf(item, e)) continue;
    issues++;
    if (e.sev === "stop") stops.push(`Deal-breaker: ${item}${e.n?.trim() ? ` (${e.n.trim()})` : ""}`);
    else if (e.sev) stops.push(`Allowance not complete: ${item}`);
  }
  return { total: items.length, done, issues, ...(stops.length ? { stops } : {}) };
}
