/**
 * The pathway evaluation for a site (pathway engine P3): database rows →
 * evaluator inputs, and the short lines the app shows. Pure, tested.
 *
 * Information only: the site's controls and feasibility stay the dual
 * occupancy's until a pathway can be adopted (P4). Null for other development
 * types, and for anyone who can't read the planning lookup (Viewers).
 */
import { duplexToCore } from "../engine/duplex/index.ts";
import type { CoreInputs } from "../engine/core/types.ts";
import { EngineInputError } from "../engine/core/validate.ts";
import { interpret } from "../planning/interpret.ts";
import { evaluatePathways } from "../pathways/evaluate.ts";
import { DEFAULT_ELASTICITY } from "../pathways/price.ts";
import type { LmrAnswer, MapLand, OptionState, PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite, PathwayTest, TestResult, Unlock } from "../pathways/types.ts";
import { sydneyDay } from "../rules/label.ts";
import { devTypeOf, productFromJson } from "./dev-types.ts";
import { buildEngineRequest, readControls } from "./engine-request.ts";
import { lmrOf, readFacts } from "./facts.ts";
import { moneyShort } from "./format.ts";
import { formOf, jurisdictionOf, zoneCode } from "./pack-proposals.ts";
import { storedLayers, storedLmr } from "./planning-view.ts";
import type { Json, SiteBundle } from "./types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** organisations.defaults.pathways.priceElasticity, when it's a sensible number; else 0.75. */
export function elasticityFrom(defaults: Json): number {
  const e = isObj(defaults) && isObj(defaults.pathways) ? num(defaults.pathways.priceElasticity) : null;
  return e !== null && e >= 0 && e <= 1.5 ? e : DEFAULT_ELASTICITY;
}

/** Costs and programme for the options. The purchase price isn't needed: the residual land value replaces it. */
function coreOf(bundle: SiteBundle): CoreInputs | null {
  const { inputs } = buildEngineRequest(bundle);
  try {
    return duplexToCore({ ...inputs, purchase: num(inputs.purchase) ?? 0 });
  } catch (e) {
    if (e instanceof EngineInputError) return null;
    throw e;
  }
}

/** Lot areas the site's two Torrens lots would have, and a survey of the street's lots: no screen records these yet (P4). */
export type PathwayExtras = Pick<PathwaySite, "lots" | "streetLots">;

export function pathwayInputs(bundle: SiteBundle, extras: PathwayExtras = {}): { site: PathwaySite; money: PathwayMoney } | null {
  if (devTypeOf(bundle) !== "duplex" || !bundle.planning) return null;
  const step = isObj(bundle.planning.step_planning) ? bundle.planning.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const address = isObj(lookup.address) ? lookup.address : {};
  if (address.status !== "found") return null;

  const layers = storedLayers(lookup.layers);
  const screen = isObj(lookup.lmr) ? storedLmr(lookup.lmr.screen) : null;
  const mapped = interpret(layers, text(lookup.checkedAt).slice(0, 10), screen);
  const s = bundle.site;
  const facts = readFacts(s.facts);
  const product = productFromJson(bundle.scenario?.product, "duplex").stored;
  const { site: engineSite } = buildEngineRequest(bundle);

  const cadastre = isObj(lookup.property) ? num(lookup.property.areaM2) : null;
  const widths = facts.widthAtBuildingLine;
  const land: Record<string, MapLand> = Object.fromEntries(
    layers.map((l) => [l.key, { status: l.status, classes: l.features.map((f) => text(f.ANEF_CODE) || text(f.LAY_CLASS) || text(f.d_Category) || text(f.Category)) }]),
  );
  const lotSize = layers.find((l) => l.key === "lotSize")?.status;
  const recorded = lmrOf(s);
  const lmr: LmrAnswer = recorded?.value ?? screen?.state ?? "unread";

  return {
    site: {
      jurisdiction: jurisdictionOf(mapped, s.address),
      zone: zoneCode(s.zone ?? mapped.zone?.value),
      area: s.site_area_m2 !== null ? { value: s.site_area_m2, confirmed: s.site_area_accepted !== false } : { value: cadastre, confirmed: false },
      frontage: { value: s.frontage_m, confirmed: s.frontage_m !== null && s.frontage_accepted !== false },
      widths: Array.isArray(widths?.value) ? widths.value.flatMap((w) => (isObj(w) && num(w.setbackM) !== null ? [{ setbackM: w.setbackM as number, widthM: num(w.widthM) }] : [])) : [],
      widthConfirmed: widths?.accepted === true,
      siteType: typeof facts.siteType?.value === "string" ? facts.siteType.value : null,
      lotSizeMap: mapped.minSub?.value ?? null,
      lotSizeMapState: mapped.minSub ? "value" : lotSize === "not found" ? "none" : "unknown",
      fsrMap: mapped.maxFSR?.value ?? null,
      heightMap: mapped.maxHt?.value ?? null,
      proposedHeight: num(engineSite.proposedHeight) ?? 8.5,
      controls: readControls(s.controls),
      land,
      lmr,
      lmrConfirmed: recorded ? recorded.entry.accepted : lmr === "outside",
      form: formOf(product.type),
      cars: Math.max(1, Number(product.cars) || 1),
      ...extras,
    },
    money: { core: coreOf(bundle), elasticity: elasticityFrom(bundle.orgDefaults) },
  };
}

export function pathwayEvaluation(bundle: SiteBundle, today: string = sydneyDay(new Date()), extras: PathwayExtras = {}): PathwayEvaluation | null {
  const x = pathwayInputs(bundle, extras);
  return x && evaluatePathways(x.site, x.money, today);
}

export const STATE_TEXT: Record<OptionState, string> = { go: "Go", marginal: "Marginal", "no-go": "No-go", "not-checked": "Couldn't check", "not-available": "Not available" };
export const RESULT_TEXT: Record<TestResult, string> = { pass: "Pass", unconfirmed: "Unconfirmed", variation: "Needs a variation", near: "Fails, could unlock", fail: "Fails" };

const value = (o: PathwayOption) => `~${moneyShort(o.money!.rlv)}`;

/** Every RLV rests on an assumed price scale, so it never reads as settled. */
export const rlvText = (o: PathwayOption): string => (o.money ? `RLV ${value(o)} (unconfirmed)` : "No RLV");

export function unlockText(u: Unlock): string {
  const area = Math.round(u.addsGfa);
  return `Could unlock: ${u.label}. ${u.why}. RLV +~${moneyShort(u.addsRlv)} (unconfirmed), floor area ${area >= 0 ? "+" : "−"}${Math.abs(area)} m²`;
}

export const bindingText = (tests: readonly PathwayTest[]): string => tests.map((t) => `${t.label}: ${t.detail}`).join("; ");

export type PathwayLines = { best: string; unlocks: string[] };

/** The line beside the FSR and on the overview. Decided by the tests and the RLV, never by floor area. */
export function pathwayLines(ev: PathwayEvaluation | null): PathwayLines | null {
  if (!ev) return null;
  if (ev.state === "no-pack") return { best: `Pathway not assessed, research needed: ${ev.reason}`, unlocks: [] };
  const by = new Map(ev.options.map((o) => [o.key, o]));
  const [first, second] = ev.ranking.map((k) => by.get(k)!);
  if (!first) return { best: `Pathway not ranked: ${ev.unranked}`, unlocks: [] };
  const next = second ? `. Next: ${second.label} ${value(second)}` : "";
  return { best: `Best on planning tests and RLV: ${first.label}, ${STATE_TEXT[first.state]}, ${rlvText(first)}${next}`, unlocks: ev.unlocks.map(unlockText) };
}
