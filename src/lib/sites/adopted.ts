/**
 * The adopted pathway (pathway engine P4), read from the rows that store it:
 * `scenarios.dev_pathway` and `sites.pathway_decision`. Pure, tested.
 *
 * Nothing here applies until a pathway is adopted: `adoptedOf` is null, and
 * labels, controls and the engine request are exactly as before, so no
 * request hash moves. Adopting and undoing are in adopt.ts.
 */
import type { OptionControlKey, OptionRules } from "../pathways/types.ts";
import type { PathwayId, RouteId } from "../rules/types.ts";
import { configFor, devTypeOf, productFromJson, type DevTypeConfig } from "./dev-types.ts";
import { readFacts } from "./facts.ts";
import { appraisalSupports } from "./sale-price.ts";
import { SIMILAR_BAND } from "../pathways/price.ts";
import { CONTROL_KEYS, type ControlKey, type Json, type SiteBundle } from "./types.ts";

export type AdoptablePathway = Extract<PathwayId, "dual_occ_torrens" | "semi_torrens">;

/** The values one adoption replaced (`before`) or wrote (`wrote`); null = there was none. */
export type Snapshot = {
  inputs: Record<string, number | null>;
  controls: Record<string, Json>;
  variations: Record<string, Json>;
  /** sites.pathway, the approval route in words. */
  route: string | null;
  permissibility: string | null;
  /** field_meta entries of the two above. */
  meta: Record<string, Json>;
  title: string | null;
  /** The price override's reason, withdrawn on adoption (before only). */
  priceWaiver?: Json;
};

export type Wrote = Snapshot & {
  rules: Omit<OptionRules, "controls" | "permission"> & { values: Partial<Record<OptionControlKey, number>> };
  /** Whether a person has confirmed the floor area. */
  gfaAccepted: boolean;
};

export type PathwayDecision = {
  pathway: AdoptablePathway;
  route: RouteId;
  /** The option recommended at the time ("semi_torrens:DA"), and why another was chosen. */
  recommended: string | null;
  reason: string | null;
  /** Adopted knowing the council may refuse the variation certificate it needs. */
  mayRefuse?: true;
  lots: [number, number] | null;
  before: Snapshot;
  wrote: Wrote;
  by: string | null;
  at: string | null;
};

export type Adopted = { key: string; pathway: AdoptablePathway; route: RouteId; label: string; decision: PathwayDecision };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export const ADOPTED_LABEL: Record<AdoptablePathway, string> = { dual_occ_torrens: "Dual occupancy + Torrens", semi_torrens: "Semi-detached" };
const ROUTES: readonly RouteId[] = ["DA", "CDC", "LMR"];
const ROUTE_SHORT: Record<RouteId, string> = { DA: "DA", CDC: "CDC", LMR: "LMR DA" };

const isSnapshot = (v: unknown): v is Snapshot => isObj(v) && isObj(v.inputs) && isObj(v.controls) && isObj(v.variations) && isObj(v.meta);

/** sites.pathway_decision → a well-formed decision, or null. */
export function readDecision(json: Json | undefined | null): PathwayDecision | null {
  if (!isObj(json) || !isSnapshot(json.before) || !isSnapshot(json.wrote)) return null;
  const wrote = json.wrote as Wrote;
  if (!isObj(wrote.rules) || !isObj(wrote.rules.values)) return null;
  if (json.pathway !== "dual_occ_torrens" && json.pathway !== "semi_torrens") return null;
  if (!ROUTES.includes(json.route as RouteId)) return null;
  return json as unknown as PathwayDecision;
}

/** The pathway the feasibility models, when one has been adopted. The scenario and the decision must agree. */
export function adoptedOf(bundle: Pick<SiteBundle, "site" | "scenario">): Adopted | null {
  const p = bundle.scenario?.dev_pathway;
  if (!p || devTypeOf(bundle) !== "duplex") return null;
  const d = readDecision(bundle.site.pathway_decision);
  if (!d || d.pathway !== p) return null;
  return { key: `${d.pathway}:${d.route}`, pathway: d.pathway, route: d.route, label: `${ADOPTED_LABEL[d.pathway]} (${ROUTE_SHORT[d.route]})`, decision: d };
}

const CONTROL_TEST = { minLot: "siteArea", minFront: "frontage", minSub: "subdivision" } as const;

/** Tests a semi-detached pathway has no rule for. A dual occupancy keeps all of its tests. */
function omitted(a: Adopted): ("siteArea" | "frontage" | "subdivision")[] {
  if (a.pathway !== "semi_torrens") return [];
  const v = a.decision.wrote.rules.values;
  // Lots on merit are a question, not a test that doesn't apply.
  return (["minLot", "minFront", "minSub"] as const).filter((k) => v[k] === undefined && !(k === "minSub" && a.decision.wrote.rules.lotsOnMerit)).map((k) => CONTROL_TEST[k]);
}

/** The planning controls in use: those the adopted pathway has no rule for drop out (their stored values stay). */
export function controlKeysOf(bundle: Pick<SiteBundle, "site" | "scenario">): readonly ControlKey[] {
  const a = adoptedOf(bundle);
  if (!a) return CONTROL_KEYS;
  const out = new Set<string>(omitted(a));
  return CONTROL_KEYS.filter((k) => !(k === "maxFSR" ? a.decision.wrote.rules.floorFormula : k in CONTROL_TEST && out.has(CONTROL_TEST[k as keyof typeof CONTROL_TEST])));
}

/** The development type's config, worded for the adopted pathway. */
export function configForSite(bundle: Pick<SiteBundle, "site" | "scenario">): DevTypeConfig {
  const cfg = configFor(devTypeOf(bundle));
  const a = adoptedOf(bundle);
  if (!a) return cfg;
  const { frontageBasis } = a.decision.wrote.rules;
  const semi = a.pathway === "semi_torrens";
  return {
    ...cfg,
    useName: semi ? "Semi-detached" : cfg.useName,
    controlKeys: controlKeysOf(bundle),
    controlLabels: {
      ...cfg.controlLabels,
      ...(frontageBasis === "width" ? { minFront: "Min width at the building line" } : frontageBasis === "each" ? { minFront: "Min frontage (each lot)" } : {}),
      ...(semi ? { minSub: "Min lot size (each lot)", maxFSR: "Max FSR (semi-detached, per lot)" } : {}),
    },
  };
}

/** The measured width nearest the setback the rule is measured at. */
function widthAt(bundle: Pick<SiteBundle, "site">, setbackM: number): { value: number; confirmed: boolean } | null {
  const f = readFacts(bundle.site.facts).widthAtBuildingLine;
  const near = (Array.isArray(f?.value) ? f.value : [])
    .flatMap((w) => (isObj(w) && num(w.setbackM) !== null && num(w.widthM) !== null ? [{ at: w.setbackM as number, value: w.widthM as number }] : []))
    .sort((x, y) => Math.abs(x.at - setbackM) - Math.abs(y.at - setbackM))[0];
  return near ? { value: near.value, confirmed: f!.accepted === true } : null;
}

const inputsOf = (bundle: Pick<SiteBundle, "scenario">): Record<string, unknown> => (isObj(bundle.scenario?.inputs) ? (bundle.scenario!.inputs as Record<string, unknown>) : {});

/** The floor area adoption wrote, while it's still in use and nobody has confirmed it. */
export function assumedGfa(bundle: Pick<SiteBundle, "site" | "scenario">): number | null {
  const w = adoptedOf(bundle)?.decision.wrote;
  const g = w ? num(w.inputs.gfaEach) : null;
  return w && g !== null && !w.gfaAccepted && num(inputsOf(bundle).gfaEach) === g ? g : null;
}

export const EVIDENCE_SALES = 3;
export const EVIDENCE_GFA_BAND = SIMILAR_BAND;

/**
 * The adopted product's floor area, while its price has no sales behind it:
 * fewer than 3 confirmed sales in the price with a floor area within 25% of
 * it, and no applied appraisal that supports it (D2). Holds whoever set the
 * price, until the evidence is there.
 */
export function priceNeedsEvidence(bundle: Pick<SiteBundle, "site" | "scenario" | "sales" | "orgDefaults">): number | null {
  if (!adoptedOf(bundle)) return null;
  const gfa = num(inputsOf(bundle).gfaEach);
  if (gfa === null || gfa <= 0) return null;
  const like = bundle.sales.filter((s) => s.included && s.accepted !== false && (s.price ?? 0) > 0 && s.gfa_m2 !== null && Math.abs(s.gfa_m2 - gfa) <= gfa * EVIDENCE_GFA_BAND + 1e-9);
  return like.length >= EVIDENCE_SALES || appraisalSupports(bundle) ? null : gfa;
}

/** The engine's extra site keys for the adopted pathway, and what they leave unconfirmed. Null when none is adopted. */
export function adoptedRequest(bundle: SiteBundle): { site: Record<string, unknown>; widthUnconfirmed: boolean | null } | null {
  const a = adoptedOf(bundle);
  if (!a) return null;
  const r = a.decision.wrote.rules;
  const site: Record<string, unknown> = {};
  if (a.pathway === "semi_torrens") site.pathway = "semi_torrens";
  const omit = omitted(a);
  if (omit.length) site.omit = omit;
  if (r.lotsOnMerit) site.undetermined = ["subdivision"];
  let widthUnconfirmed: boolean | null = null;
  if (r.frontageBasis === "each") site.frontageBasis = "each";
  if (r.frontageBasis === "width") {
    const w = widthAt(bundle, r.setbackM ?? 4.5);
    site.frontageBasis = "width";
    if (w) site.frontage = w.value;
    widthUnconfirmed = !w?.confirmed;
  }
  if (r.floorFormula) {
    const f = r.floorFormula;
    const area = bundle.site.site_area_m2 ?? 0;
    const all = f.maxLot !== null && f.above !== null && area > f.maxLot ? f.above : f.perM2 * area + f.plus;
    // One car space each is left out of the floor area; a second counts.
    const cars = Math.max(1, Number(productFromJson(bundle.scenario?.product, "duplex").stored.cars) || 1);
    site.maxGfa = Math.max(0, all - 2 * (cars - 1) * f.carSpace);
  }
  const assumed = [...(assumedGfa(bundle) !== null ? ["gfaEach"] : []), ...(priceNeedsEvidence(bundle) !== null ? ["price"] : [])];
  if (assumed.length) site.assumed = assumed;
  return { site, widthUnconfirmed };
}

/**
 * The site as the evaluator should read it: adopting one option must not
 * change how the others are tested. The other options' controls and the
 * two-step CDC's extra months come back from before the adoption.
 */
export function evaluationBasis(bundle: SiteBundle): SiteBundle {
  const a = adoptedOf(bundle);
  if (!a) return bundle;
  const { before, wrote } = a.decision;
  const inputs = { ...inputsOf(bundle) };
  if (num(wrote.inputs.mSell) !== null && num(inputs.mSell) === wrote.inputs.mSell) {
    if (num(before.inputs.mSell) === null) delete inputs.mSell;
    else inputs.mSell = before.inputs.mSell;
  }
  const controls: Record<string, Json> = isObj(bundle.site.controls) ? { ...(bundle.site.controls as Record<string, Json>) } : {};
  if (a.key !== "dual_occ_torrens:DA") {
    for (const [k, w] of Object.entries(wrote.controls)) {
      if (!isObj(w) || (controls[k] as { value?: unknown } | undefined)?.value !== w.value) continue;
      const b = before.controls[k];
      if (isObj(b)) controls[k] = b as Json;
      else delete controls[k];
    }
  }
  return { ...bundle, site: { ...bundle.site, controls }, scenario: { ...bundle.scenario!, inputs: inputs as Json } };
}
