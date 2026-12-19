/**
 * Adopting a pathway, and undoing it (pathway engine P4). Pure, tested; the
 * writes are in save.ts (`adoptPathway`, `undoPathway`).
 *
 * Adopting an option makes the feasibility model it: its planning controls,
 * route, months, contributions, largest floor area and the price scaled to
 * that floor area (owner's decision, 19 Dec 2026: both unconfirmed), plus a
 * pre-filled variation note for each test it misses. What it replaced is kept
 * in the decision, so Undo puts it back, except values edited since.
 */
import { compStats } from "../engine/core/comps.ts";
import type { Comp } from "../engine/core/types.ts";
import { SUBDIV_COST } from "../engine/duplex/product.ts";
import type { PathwayEvaluation, PathwayOption } from "../pathways/types.ts";
import type { RouteId } from "../rules/types.ts";
import { ENGINE_VERSION } from "../engine/index.ts";
import { adoptedOf, type AdoptablePathway, type PathwayDecision, type Snapshot, type Wrote } from "./adopted.ts";
import { productFromJson } from "./dev-types.ts";
import { buildEngineRequest, readControls } from "./engine-request.ts";
import { bindingText, pathwayDrift, pathwayEvaluation, pathwayLines, rulesChanged, unlockText } from "./pathways.ts";
import { evaluateSite, verdictFor } from "./results.ts";
import type { Json, SiteBundle } from "./types.ts";

export const ROUTE_TEXT: Record<RouteId, string> = {
  DA: "Development application (DA)",
  CDC: "Complying development (CDC)",
  LMR: "Housing SEPP low and mid-rise (DA)",
};
const ADOPTED_SOURCE = "Adopted pathway";

type Rec = Record<string, Json>;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const rec = (v: unknown): Rec => (isObj(v) ? ({ ...v } as Rec) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const put = (o: Rec, k: string, v: Json | undefined) => {
  if (v === null || v === undefined) delete o[k];
  else o[k] = v;
};

export type AdoptPlan = {
  /** The site as it would be, for the preview. */
  bundle: SiteBundle;
  sitePatch: Record<string, unknown>;
  scenarioPatch: Record<string, unknown>;
};

/** The columns a plan writes, from the planned bundle. */
function planOf(bundle: SiteBundle, pathwayEval: Json): AdoptPlan {
  const s = bundle.site;
  const c = bundle.scenario!;
  return {
    bundle,
    sitePatch: {
      controls: s.controls,
      variations: s.variations,
      pathway: s.pathway,
      permissibility: s.permissibility,
      field_meta: s.field_meta,
      gate_waivers: s.gate_waivers ?? {},
      pathway_decision: s.pathway_decision ?? null,
    },
    scenarioPatch: { inputs: c.inputs, product: c.product, dev_pathway: c.dev_pathway ?? null, pathway_eval: pathwayEval },
  };
}

/**
 * The site with the adoption taken back: every value it wrote that hasn't
 * been edited since. `all`: edited inputs go back too, for adopting again
 * (a price entered for the last product isn't the site's own).
 */
function reverted(bundle: SiteBundle, all = false): SiteBundle {
  const a = adoptedOf(bundle);
  if (!a) return bundle;
  const { before, wrote } = a.decision;
  const inputs = rec(bundle.scenario!.inputs);
  // Floor area and price go together: one without the other would misprice the dwelling.
  const pair = ["gfaEach", "priceOverride"];
  const pairEdited = !all && pair.some((k) => k in wrote.inputs && num(inputs[k]) !== wrote.inputs[k]);
  for (const [k, w] of Object.entries(wrote.inputs)) {
    if ((!all && num(inputs[k]) !== w) || (pair.includes(k) && pairEdited)) continue;
    put(inputs, k, before.inputs[k]);
  }
  const controls = rec(bundle.site.controls);
  for (const [k, w] of Object.entries(wrote.controls)) {
    const c = controls[k];
    // Ticking Confirmed isn't an edit of the value.
    if (isObj(c) && isObj(w) && c.value === w.value && c.source === w.source) put(controls, k, before.controls[k]);
  }
  const variations = rec(bundle.site.variations);
  for (const [k, w] of Object.entries(wrote.variations)) if (same(variations[k], w)) put(variations, k, before.variations[k]);
  const meta = rec(bundle.site.field_meta);
  let { permissibility, pathway } = bundle.site;
  // Semi-detached: the answer was about the other dwelling type, so the earlier one comes back, whatever was entered since.
  // Dual occupancy: the same question, so an answer entered since stays.
  const filled = wrote.meta.permissibility;
  const untouched = permissibility === wrote.permissibility && isObj(filled) && (rec(meta.permissibility).source ?? null) === filled.source;
  if (a.pathway === "semi_torrens" ? wrote.permissibility !== before.permissibility || !!filled : untouched) {
    permissibility = before.permissibility;
    put(meta, "permissibility", before.meta.permissibility);
  }
  if (pathway === wrote.route) {
    pathway = before.route;
    put(meta, "pathway", before.meta.pathway);
  }
  const waivers = rec(bundle.site.gate_waivers);
  // The reason belongs to the price: it comes back only with it.
  if (!pairEdited) put(waivers, "full.sales", before.priceWaiver);
  const product = rec(bundle.scenario!.product);
  if (wrote.title !== null && product.title === wrote.title) put(product, "title", before.title);
  return {
    ...bundle,
    site: { ...bundle.site, controls, variations, field_meta: meta, permissibility, pathway, gate_waivers: waivers, pathway_decision: null },
    scenario: { ...bundle.scenario!, inputs, product, dev_pathway: null },
  };
}

export function planUndo(bundle: SiteBundle): AdoptPlan | null {
  return adoptedOf(bundle) ? planOf(reverted(bundle), null) : null;
}

const optionOf = (ev: PathwayEvaluation, key: string): PathwayOption | null => (ev.state === "evaluated" && ev.ranking.includes(key) ? (ev.options.find((o) => o.key === key) ?? null) : null);

/** The evaluation as it stood, for the record. Viewers can read it, so it never holds a sale. */
function snapshotOf(ev: Extract<PathwayEvaluation, { state: "evaluated" }>, at: string): Json {
  return JSON.parse(
    JSON.stringify({
      schema: 1,
      at,
      engineVersion: ENGINE_VERSION,
      ranking: ev.ranking,
      options: ev.options.map((o) => ({ key: o.key, label: o.label, state: o.state, why: bindingText(o.binding), gfa: o.gfa, months: o.months, contributions: o.contributions, money: o.money })),
      unlocks: ev.unlocks.map(unlockText),
      priceBasis: ev.priceBasis,
    }),
  ) as Json;
}

/** A pre-filled variation for each engine test the option misses. People edit the note. */
function variationsFor(o: PathwayOption, at: { userId: string | null; at: string }): Rec {
  if (o.route === "CDC") return {};
  const out: Rec = {};
  const of = (k: "minLot" | "minFront" | "minSub" | "maxHt") => o.tests.find((t) => t.id === o.rules.controls[k]?.testId);
  for (const [test, key] of [["siteArea", "minLot"], ["frontage", "minFront"], ["subdivision", "minSub"], ["height", "maxHt"]] as const) {
    const t = of(key);
    if (!t || t.margin === null || t.margin >= 0) continue;
    // Each dwelling's frontage is the same shortfall: one note covers both.
    const also = test === "frontage" ? o.tests.filter((x) => x !== t && x.measure === "frontage_each" && x.result === "variation") : [];
    const merit = t.kind === "dcp";
    const clauses = [t, ...also].map((x) => x.clause).join(" and ");
    out[test] = {
      clause: (merit ? clauses : `cl 4.6 (${t.clause})`).slice(0, 100),
      note: `${[t, ...also].map((x) => `${x.label}: ${x.detail}`).join(". ")}. ${merit ? "A DCP control, argued on merit." : "A development standard, varied under cl 4.6."} Pre-filled when the pathway was adopted: add why it's justified.`,
      setBy: at.userId,
      setAt: at.at,
    };
  }
  return out;
}

/**
 * Adopts an option that passes. Adopting over an earlier adoption starts from
 * the values before it, so Undo always goes back to the site's own.
 */
export function planAdopt(current: SiteBundle, ev: PathwayEvaluation, key: string, reason: string | null, ctx: { userId: string | null; at: string }): AdoptPlan | null {
  const o = optionOf(ev, key);
  if (ev.state !== "evaluated" || !o?.money || !current.scenario) return null;
  const prior = adoptedOf(current);
  // Keeping the adopted option though another is now recommended: only the choice is recorded, so later edits stand.
  if (prior?.key === key && !rulesChanged(prior, o)) {
    const kept: PathwayDecision = { ...prior.decision, recommended: ev.ranking[0] ?? null, reason, by: ctx.userId, at: ctx.at };
    return planOf({ ...current, site: { ...current.site, pathway_decision: kept as unknown as Json } }, snapshotOf(ev, ctx.at));
  }
  const base = reverted(current, true);
  const was = rec(base.scenario!.inputs);
  const resolved = buildEngineRequest(base).inputs;
  const pathway = o.pathway as AdoptablePathway;

  const inputs: Record<string, number> = {
    gfaEach: o.gfa.reduce((a, b) => a + b, 0) / o.gfa.length,
    priceOverride: Math.round(o.money.price),
    mApprove: o.months.approve,
    mSell: (num(resolved.mSell) ?? 0) + o.months.subdivision,
    contrib: o.contributions,
  };
  const product = rec(base.scenario!.product);
  const title = productFromJson(base.scenario!.product, "duplex").stored.title;
  // Both pathways end in two Torrens titles.
  if (title !== "Torrens") {
    product.title = "Torrens";
    inputs.subdiv = SUBDIV_COST.Torrens;
  }

  const controls = rec(base.site.controls);
  const read = readControls(base.site.controls);
  const wroteControls: Rec = {};
  for (const [k, c] of Object.entries(o.rules.controls)) {
    // The same number is already there: its source and Confirmed tick stand.
    if (typeof read[k]?.value === "number" && Math.abs(read[k].value! - c.value) < 1e-6) continue;
    controls[k] = wroteControls[k] = { value: c.value, source: c.source, accepted: c.confirmed };
  }

  const hadVariations = rec(base.site.variations);
  const variations = o.route === "CDC" ? {} : { ...hadVariations };
  const wroteVariations: Rec = {};
  // No variation is possible on complying development, so recorded ones are set aside.
  if (o.route === "CDC") for (const k of Object.keys(hadVariations)) wroteVariations[k] = null;
  for (const [k, v] of Object.entries(variationsFor(o, ctx))) if (!hadVariations[k]) variations[k] = wroteVariations[k] = v;

  const meta = rec(base.site.field_meta);
  const route = ROUTE_TEXT[o.route];
  if (meta.pathway && base.site.pathway !== route) meta.pathway = { source: ADOPTED_SOURCE, sourceUrl: null, accepted: true, runId: null, at: ctx.at };
  // "Dual occupancy permitted" says nothing about semi-detached. The rule pack answers where it confirms the pathway is
  // permitted (owner, 19 Dec 2026); where it doesn't, the question is asked again.
  let permissibility = base.site.permissibility;
  if (pathway === "semi_torrens") {
    if (prior?.pathway === "semi_torrens") {
      permissibility = current.site.permissibility;
      put(meta, "permissibility", rec(current.site.field_meta).permissibility);
    } else if (permissibility) {
      permissibility = "Check";
      delete meta.permissibility;
    }
  }
  const stated = o.rules.permission;
  const unanswered = !permissibility || permissibility === "Check";
  // A person's own answer on the same dwelling type stands; an unconfirmed one that agrees is settled by the pack.
  const settles = stated && permissibility === stated.value && isObj(meta.permissibility) && meta.permissibility.accepted === false;
  let filled: Json | null = null;
  if (stated && (unanswered || settles)) {
    permissibility = stated.value;
    filled = { source: stated.source, sourceUrl: null, accepted: stated.confirmed, runId: null, at: ctx.at };
    meta.permissibility = filled;
  }
  const waivers = rec(base.site.gate_waivers);
  const priceWaiver = waivers["full.sales"];
  delete waivers["full.sales"];

  const { controls: ruleControls, permission: _permission, ...rules } = o.rules;
  void _permission;
  const before: Snapshot = {
    inputs: Object.fromEntries(Object.keys(inputs).map((k) => [k, num(was[k])])),
    controls: Object.fromEntries(Object.keys(wroteControls).map((k) => [k, rec(base.site.controls)[k] ?? null])),
    variations: Object.fromEntries(Object.keys(wroteVariations).map((k) => [k, hadVariations[k] ?? null])),
    route: base.site.pathway,
    permissibility: base.site.permissibility,
    meta: Object.fromEntries(["pathway", "permissibility"].flatMap((k) => (rec(base.site.field_meta)[k] ? [[k, rec(base.site.field_meta)[k]]] : []))),
    title: title || null,
    ...(priceWaiver ? { priceWaiver } : {}),
  };
  const wrote: Wrote = {
    inputs,
    controls: wroteControls,
    variations: wroteVariations,
    route,
    permissibility,
    meta: filled ? { permissibility: filled } : {},
    title: "Torrens",
    rules: { ...rules, values: Object.fromEntries(Object.entries(ruleControls).map(([k, c]) => [k, c.value])) },
    // A floor area the site already had is the person's own number.
    gfaAccepted: num(resolved.gfaEach) === inputs.gfaEach,
  };
  const area = base.site.site_area_m2;
  const decision: PathwayDecision = {
    pathway,
    route: o.route,
    recommended: ev.ranking[0] ?? null,
    reason,
    lots: area !== null ? [area / 2, area / 2] : null,
    before,
    wrote,
    by: ctx.userId,
    at: ctx.at,
  };
  const bundle: SiteBundle = {
    ...base,
    site: { ...base.site, controls, variations, field_meta: meta, permissibility, pathway: route, gate_waivers: waivers, pathway_decision: JSON.parse(JSON.stringify(decision)) as Json },
    scenario: { ...base.scenario!, inputs: { ...was, ...inputs } as Json, product, dev_pathway: pathway },
  };
  return planOf(bundle, snapshotOf(ev, ctx.at));
}

export type AdoptFigures = { gfa: number | null; price: number | null; profit: number | null; margin: number | null; verdict: string | null };
export type AdoptPreview = {
  key: string;
  label: string;
  recommended: boolean;
  now: AdoptFigures;
  /** With the price scaled to the larger floor area: what adopting writes. */
  scaled: AdoptFigures;
  /** The same product at the price the site uses today. */
  today: AdoptFigures;
};

/** The price the site uses, known even while the rest can't be calculated (no purchase price yet, say). */
function priceOf(inputs: Record<string, unknown>): number | null {
  const set = num(inputs.priceOverride);
  if (set) return set;
  const comps = Array.isArray(inputs.comps) ? (inputs.comps as Comp[]) : [];
  return comps.length ? compStats(comps).med || null : null;
}

function figuresOf(bundle: SiteBundle): AdoptFigures {
  const r = evaluateSite(bundle);
  const { inputs } = buildEngineRequest(bundle);
  return {
    gfa: num(inputs.gfaEach),
    price: r.analysis?.pricePerDwelling ?? priceOf(inputs),
    profit: r.summary?.profit ?? null,
    margin: r.summary?.marginOnCost ?? null,
    verdict: verdictFor(r.summary, bundle.scenario?.mode ?? "quick"),
  };
}

/** Before and after for every option that can be adopted, the recommended one first. */
export function adoptPreviews(bundle: SiteBundle, ev: PathwayEvaluation | null = pathwayEvaluation(bundle), only?: string): AdoptPreview[] {
  if (ev?.state !== "evaluated" || !ev.ranking.length) return [];
  const now = figuresOf(bundle);
  return ev.ranking
    .filter((k) => !only || k === only)
    .flatMap((key): AdoptPreview[] => {
      const p = planAdopt(bundle, ev, key, null, { userId: null, at: "" });
      if (!p) return [];
      const scaled = figuresOf(p.bundle);
      const inputs = { ...rec(p.bundle.scenario!.inputs), ...(now.price !== null ? { priceOverride: now.price } : {}) };
      const today = now.price !== null && scaled.price !== null && Math.abs(now.price - scaled.price) < 1 ? scaled : figuresOf({ ...p.bundle, scenario: { ...p.bundle.scenario!, inputs: inputs as Json } });
      return [{ key, label: optionOf(ev, key)!.label, recommended: key === ev.ranking[0], now, scaled, today }];
    });
}

/** What the recommendation box shows: the line, what's adopted, and (editors) the figures beside each Adopt button. */
export type AdoptionView = {
  best: string | null;
  unlocks: string[];
  /** The recommended option's key, when there is one to adopt. */
  recommended: string | null;
  adopted: { key: string; label: string; reason: string | null; by: string | null; at: string | null; drift: string | null } | null;
  editable: boolean;
  /** Empty unless the person can edit the site. */
  previews: AdoptPreview[];
};

export function adoptionView(bundle: SiteBundle, ev: PathwayEvaluation | null, opts: { editable: boolean; by?: string | null }): AdoptionView | null {
  const lines = pathwayLines(ev);
  const a = adoptedOf(bundle);
  if (!lines && !a) return null;
  return {
    best: lines?.best ?? null,
    unlocks: lines?.unlocks ?? [],
    recommended: lines?.recommended ?? null,
    adopted: a ? { key: a.key, label: a.label, reason: a.decision.reason, by: opts.by ?? null, at: a.decision.at, drift: pathwayDrift(bundle, ev) } : null,
    editable: opts.editable,
    previews: opts.editable ? adoptPreviews(bundle, ev) : [],
  };
}
