/**
 * Turns database rows into a duplex engine request (pure, unit-tested).
 *
 * - inputs: scenarios.inputs + product lines, gaps filled from the org defaults
 *   then the spec defaults; comps from the included sales_evidence rows.
 * - target margin: always the organisation's setting (Phase 4b decision Q4).
 * - site: site_area_m2, frontage_m, permissibility, zone, controls.*.value and
 *   inputs.proposedHeight (default 8.5 m); controls with accepted: false are
 *   passed as unconfirmed (decision Q3); sites.variations keys are passed as
 *   variations sought (4b-2).
 */
import { duplexWithDefaults, type OrgSettings } from "../engine/index.ts";
import { DEFAULT_PROPOSED_HEIGHT, VARIABLE_TESTS, type UnconfirmableKey, type VariableTestId } from "../engine/duplex/standards.ts";
import type { Checks } from "../engine/core/checklist.ts";
import { CONTROL_KEYS, type ControlEntry, type Json, type SiteBundle, type VariationEntry } from "./types.ts";

export const DEFAULT_TARGET_MARGIN_PCT = 20;

export type EngineRequest = {
  inputs: Record<string, unknown>;
  site: Record<string, unknown>;
  checks: Checks;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Picks the known org settings, ignoring anything malformed. */
export function orgSettingsFrom(defaults: Json): OrgSettings {
  if (!isObj(defaults)) return {};
  const d = defaults;
  const out: OrgSettings = {};
  const numKeys = [
    "prelimsPct",
    "hbcfPct",
    "lslPct",
    "contingencyPct",
    "lvrPct",
    "ratePct",
    "estabPct",
    "targetMarginPct",
    "agentPct",
    "marketing",
    "saleLegalPerDwelling",
  ] as const;
  for (const k of numKeys) {
    const v = num(d[k]);
    if (v !== undefined) out[k] = v;
  }
  if (typeof d.dutyTable === "string") out.dutyTable = d.dutyTable;
  if (isObj(d.programme)) {
    const p = d.programme;
    const programme = { approve: num(p.approve), build: num(p.build), sell: num(p.sell) };
    if (Object.values(programme).some((v) => v !== undefined)) out.programme = programme;
  }
  return out;
}

/** The organisation's target margin on cost (%), default 20. */
export function targetMarginPct(defaults: Json): number {
  return orgSettingsFrom(defaults).targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT;
}

/** controls jsonb → { key: entry } for the five duplex controls. */
export function readControls(controls: Json): Record<string, ControlEntry> {
  const out: Record<string, ControlEntry> = {};
  if (!isObj(controls)) return out;
  for (const k of CONTROL_KEYS) {
    const e = controls[k];
    if (isObj(e)) {
      out[k] = {
        value: num(e.value) ?? null,
        source: typeof e.source === "string" ? e.source : null,
        accepted: typeof e.accepted === "boolean" ? e.accepted : null,
      };
    }
  }
  return out;
}

/**
 * Values marked unconfirmed: site area and frontage (their *_accepted columns,
 * 4b-3) and the controls. Missing `accepted` counts as confirmed (imported
 * convention), so a site with everything confirmed adds nothing to the request.
 */
export function unconfirmedKeys(bundle: SiteBundle): UnconfirmableKey[] {
  const c = readControls(bundle.site.controls);
  const out: UnconfirmableKey[] = [];
  if (bundle.site.site_area_accepted === false) out.push("siteArea");
  if (bundle.site.frontage_accepted === false) out.push("frontage");
  return [...out, ...CONTROL_KEYS.filter((k) => c[k]?.accepted === false)];
}

/** sites.variations → { testId: entry } for the tests that can be varied; anything else is ignored. */
export function readVariations(variations: Json): Partial<Record<VariableTestId, VariationEntry>> {
  const out: Partial<Record<VariableTestId, VariationEntry>> = {};
  if (!isObj(variations)) return out;
  for (const k of VARIABLE_TESTS) {
    const e = variations[k];
    if (isObj(e)) {
      out[k] = {
        clause: typeof e.clause === "string" ? e.clause : "",
        note: typeof e.note === "string" ? e.note : "",
        setBy: typeof e.setBy === "string" ? e.setBy : null,
        setAt: typeof e.setAt === "string" ? e.setAt : null,
      };
    }
  }
  return out;
}

export function readChecks(checks: Json): Checks {
  if (!isObj(checks)) return {};
  const out: Checks = {};
  for (const [item, v] of Object.entries(checks)) {
    if (isObj(v)) out[item] = { s: typeof v.s === "string" ? v.s : "", n: typeof v.n === "string" ? v.n : "" };
  }
  return out;
}

export function buildEngineRequest(bundle: SiteBundle): EngineRequest {
  const { site, scenario, sales } = bundle;
  const org = orgSettingsFrom(bundle.orgDefaults);
  const raw = isObj(scenario?.inputs) ? { ...(scenario.inputs as Record<string, unknown>) } : {};
  const proposedHeight = raw.proposedHeight;
  delete raw.proposedHeight;
  delete raw.htProp; // the current tool's derived value; replaced by proposedHeight (D5)

  const comps = sales
    .filter((s) => s.included)
    .map((s) => ({ p: s.price ?? 0, adj: s.adjustment_pct ?? 0, g: s.gfa_m2 ?? 0 }));

  const inputs = duplexWithDefaults(
    { ...raw, comps, target: org.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT },
    org,
  ) as Record<string, unknown>;

  const controls = readControls(site.controls);
  const siteInput: Record<string, unknown> = {
    siteArea: site.site_area_m2 ?? undefined,
    frontage: site.frontage_m ?? undefined,
    permit: site.permissibility ?? undefined,
    proposedHeight: proposedHeight === undefined || proposedHeight === null ? DEFAULT_PROPOSED_HEIGHT : proposedHeight,
  };
  for (const k of CONTROL_KEYS) siteInput[k] = controls[k]?.value ?? undefined;
  if (site.zone) siteInput.zone = site.zone;
  const unconfirmed = unconfirmedKeys(bundle);
  if (unconfirmed.length) siteInput.unconfirmed = unconfirmed;
  const variations = VARIABLE_TESTS.filter((k) => readVariations(site.variations)[k]);
  if (variations.length) siteInput.variations = variations;

  return { inputs, site: siteInput, checks: readChecks(site.checks) };
}
