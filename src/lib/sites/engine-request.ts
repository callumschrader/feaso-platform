/**
 * Turns database rows into an engine request for the scenario's development
 * type (pure, unit-tested). The duplex request is exactly as before Phase 4c
 * (its hashes are pinned in request-hash-pins.test.ts).
 *
 * - inputs: scenarios.inputs + product lines, gaps filled from the org defaults
 *   then the spec defaults; comps from the included sales_evidence rows.
 * - target margin: always the organisation's setting (Phase 4b decision Q4).
 * - site: site_area_m2, frontage_m, permissibility, zone, controls.*.value and
 *   inputs.proposedHeight (default 8.5 m); controls with accepted: false are
 *   passed as unconfirmed (decision Q3); sites.variations keys are passed as
 *   variations sought (4b-2).
 * - townhouses (4c): the same, with the townhouse controls (incl. site area
 *   per dwelling), the product's title on the site, townhouse defaults and the
 *   townhouse target margin.
 * - a contributions plan the council's rules expect but don't hold, which may
 *   be the site's, adds "contributions" to `assumed` (D5d).
 * - an adopted pathway (P4) adds its own site keys (adopted.ts); without one
 *   the request is byte for byte as before.
 */
import { duplexWithDefaults, type OrgSettings } from "../engine/index.ts";
import { DEFAULT_PROPOSED_HEIGHT } from "../engine/duplex/standards.ts";
import type { ChecklistEntry, Checks } from "../engine/core/checklist.ts";
import { riskAllowances, type RiskAllowance } from "../engine/core/risk.ts";
import { sourceExpired } from "../rules/label.ts";
import type { RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { adoptedRequest, controlKeysOf } from "./adopted.ts";
import { isNotKnownLater } from "./check-later.ts";
import { missingPlansHere } from "./contributions-plan.ts";
import { configFor, devTypeOf, productFromJson, type AppDevType } from "./dev-types.ts";
import { permissionUnconfirmed } from "./permission-meta.ts";
import { compsOf, requestPrice } from "./sale-price.ts";
import { ALL_CONTROL_KEYS, NO_MINIMUM_KEYS, type ControlEntry, type ControlKey, type Json, type SiteBundle, type VariationEntry } from "./types.ts";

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
  if (isObj(d.targetMarginByType) && num(d.targetMarginByType.townhouses) !== undefined) {
    out.targetMarginByType = { townhouses: num(d.targetMarginByType.townhouses) };
  }
  if (isObj(d.programme)) {
    const p = d.programme;
    const programme = { approve: num(p.approve), build: num(p.build), sell: num(p.sell) };
    if (Object.values(programme).some((v) => v !== undefined)) out.programme = programme;
  }
  return out;
}

/**
 * The organisation's target margin on cost (%), default 20. Townhouses use
 * `targetMarginByType.townhouses` when set (4c, Q1); duplex always uses
 * `targetMarginPct`.
 */
export function targetMarginPct(defaults: Json, devType: AppDevType | null = "duplex"): number {
  const org = orgSettingsFrom(defaults);
  const general = org.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT;
  return devType === "townhouses" ? (org.targetMarginByType?.townhouses ?? general) : general;
}

/**
 * controls jsonb → { key: entry } for every known control. A value from a rule
 * pack past its recheck-by date reads as unconfirmed, whatever is stored (P2).
 * "No minimum" (`none`) is kept only on a minimum without a value.
 */
export function readControls(controls: Json, packs: readonly RulePack[]): Record<string, ControlEntry> {
  const out: Record<string, ControlEntry> = {};
  if (!isObj(controls)) return out;
  for (const k of ALL_CONTROL_KEYS) {
    const e = controls[k];
    if (isObj(e)) {
      out[k] = {
        value: num(e.value) ?? null,
        source: typeof e.source === "string" ? e.source : null,
        accepted: e.accepted !== false && typeof e.source === "string" && sourceExpired(e.source, packs) ? false : typeof e.accepted === "boolean" ? e.accepted : null,
        ...(e.none === true && num(e.value) === undefined && NO_MINIMUM_KEYS.includes(k) ? { none: true as const } : {}),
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
export function unconfirmedKeys(bundle: SiteBundle): string[] {
  const c = readControls(bundle.site.controls, packsOf(bundle));
  const out: string[] = [];
  if (bundle.site.site_area_accepted === false) out.push("siteArea");
  // A pathway tested on the width at the building line relies on that measurement instead.
  const width = adoptedRequest(bundle)?.widthUnconfirmed ?? null;
  if (width ?? bundle.site.frontage_accepted === false) out.push("frontage");
  return [...out, ...controlKeysFor(bundle).filter((k) => c[k]?.accepted === false)];
}

/** The planning controls the site's development type uses. */
export function controlKeysFor(bundle: SiteBundle): readonly ControlKey[] {
  return devTypeOf(bundle) === "townhouses" ? configFor("townhouses").controlKeys : controlKeysOf(bundle);
}

/**
 * The controls the engine can't do without that have neither a value nor "no
 * minimum" recorded: gaps to fill before Prior to offer. Townhouses don't need
 * a site area per dwelling, nor a subdivision minimum unless Torrens.
 */
export function blankControls(bundle: SiteBundle): ControlKey[] {
  const c = readControls(bundle.site.controls, packsOf(bundle));
  const townhouses = devTypeOf(bundle) === "townhouses";
  const torrens = townhouses && productFromJson(bundle.scenario?.product, "townhouses").stored.title === "Torrens";
  const optional = (k: ControlKey) => townhouses && (k === "sitePerDwelling" || (k === "minSub" && !torrens));
  return controlKeysFor(bundle).filter((k) => typeof c[k]?.value !== "number" && !c[k]?.none && !optional(k));
}

/** Lot size minimums left blank and accepted to check later (D3): "Not known", never a number. */
export const notKnown = (bundle: SiteBundle): ControlKey[] => blankControls(bundle).filter((k) => isNotKnownLater(bundle, k));

/** The standards test each minimum feeds; left out where the council has no minimum (a site area per dwelling is simply not sent). */
const NONE_TEST: Partial<Record<ControlKey, string>> = { minLot: "siteArea", minFront: "frontage", minSub: "subdivision" };

/**
 * sites.variations → { testId: entry } for the tests the type can vary;
 * anything else is ignored. Without a type, the duplex tests.
 */
export function readVariations(variations: Json, devType: AppDevType | null = "duplex"): Partial<Record<string, VariationEntry>> {
  const out: Partial<Record<string, VariationEntry>> = {};
  if (!isObj(variations)) return out;
  for (const k of configFor(devType).variableTests) {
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
    if (isObj(v)) out[item] = { s: typeof v.s === "string" ? v.s : "", n: typeof v.n === "string" ? v.n : "", ...issueParts(v) };
  }
  return out;
}

/** What an Issue carries beyond its note. Nothing for other statuses, or an Issue from before the two choices. */
function issueParts(v: Record<string, unknown>): Partial<ChecklistEntry> {
  if (v.s !== "Issue" || typeof v.sev !== "string") return {};
  if (v.sev !== "allow") return { sev: v.sev };
  return {
    sev: "allow",
    cost: v.cost as number,
    months: v.months as number,
    ...(v.phase !== undefined ? { phase: String(v.phase) } : {}),
    ...(v.firm === true ? { firm: true } : {}),
  };
}

/** The site's allowances for checklist issues. */
export const siteAllowances = (bundle: SiteBundle): RiskAllowance[] => riskAllowances(readChecks(bundle.site.checks));

export function buildEngineRequest(bundle: SiteBundle): EngineRequest {
  const { site, scenario, sales } = bundle;
  const devType = devTypeOf(bundle);
  const townhouses = devType === "townhouses";
  const org = orgSettingsFrom(bundle.orgDefaults);
  const raw = isObj(scenario?.inputs) ? { ...(scenario.inputs as Record<string, unknown>) } : {};
  const proposedHeight = raw.proposedHeight;
  delete raw.proposedHeight;
  delete raw.htProp; // the current tool's derived value; replaced by proposedHeight (D5)

  const comps = compsOf(sales);
  // Only once someone has chosen the median-adjusted price (D2), so no other request changes.
  const chosen = requestPrice(bundle);
  if (chosen !== null) raw.priceOverride = chosen;

  const target = targetMarginPct(bundle.orgDefaults, devType);
  const inputs = townhouses
    ? configFor("townhouses").withDefaults({ ...raw, comps, target }, org)
    : (duplexWithDefaults({ ...raw, comps, target: org.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT }, org) as Record<string, unknown>);

  const controls = readControls(site.controls, packsOf(bundle));
  const siteInput: Record<string, unknown> = {
    siteArea: site.site_area_m2 ?? undefined,
    frontage: site.frontage_m ?? undefined,
    // "Permitted" nobody has confirmed is still to check (D3): the verdict is Marginal at best.
    permit: permissionUnconfirmed(site) ? "Check" : (site.permissibility ?? undefined),
    proposedHeight: proposedHeight === undefined || proposedHeight === null ? DEFAULT_PROPOSED_HEIGHT : proposedHeight,
  };
  for (const k of controlKeysFor(bundle)) siteInput[k] = controls[k]?.value ?? undefined;
  if (townhouses) siteInput.title = productFromJson(scenario?.product, "townhouses").stored.title || undefined;
  if (site.zone) siteInput.zone = site.zone;
  const unconfirmed = unconfirmedKeys(bundle);
  if (unconfirmed.length) siteInput.unconfirmed = unconfirmed;
  const sought = readVariations(site.variations, devType);
  const variations = configFor(devType).variableTests.filter((k) => sought[k]);
  if (variations.length) siteInput.variations = variations;
  Object.assign(siteInput, adoptedRequest(bundle)?.site);
  // "No minimum": the test is left out, as for a pathway with no such rule. Absent otherwise, so no other request changes.
  const none = controlKeysFor(bundle).flatMap((k) => (controls[k]?.none && NONE_TEST[k] && !(siteInput.undetermined as string[] | undefined)?.includes(NONE_TEST[k]!) ? [NONE_TEST[k]] : []));
  if (none.length) siteInput.omit = [...new Set([...((siteInput.omit as string[] | undefined) ?? []), ...none])];
  // Absent unless someone has accepted a blank lot minimum to check later, so no other request changes.
  const unknown = notKnown(bundle).map((k) => NONE_TEST[k]!);
  if (unknown.length) siteInput.undetermined = [...new Set([...((siteInput.undetermined as string[] | undefined) ?? []), ...unknown])];

  // Only where the council's rules expect a plan they don't hold (D5d), so no other request changes.
  if (devType === "duplex" && missingPlansHere(bundle).length) siteInput.assumed = [...((siteInput.assumed as string[] | undefined) ?? []), "contributions"];

  return { inputs, site: siteInput, checks: readChecks(site.checks) };
}
