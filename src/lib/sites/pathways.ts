/**
 * The pathway evaluation for a site (pathway engine P3): database rows →
 * evaluator inputs, and the short lines the app shows. Pure, tested.
 *
 * Nothing changes on the site until a person adopts an option (P4,
 * adopt.ts). Null for other development
 * types, and for anyone who can't read the planning lookup (Viewers).
 */
import { duplexToCore } from "../engine/duplex/index.ts";
import { withRisk } from "../engine/core/risk.ts";
import type { CoreInputs } from "../engine/core/types.ts";
import { EngineInputError } from "../engine/core/validate.ts";
import { interpret } from "../planning/interpret.ts";
import { contributionsOf, evaluatePathways, levyCost, tooNarrow } from "../pathways/evaluate.ts";
import { permissionOf, type PermissionAnswer } from "../pathways/permission.ts";
import type { LmrAnswer, MapLand, OptionState, PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite, PathwayTest, TestResult, Unlock } from "../pathways/types.ts";
import { sydneyDay } from "../rules/label.ts";
import { siteRoads } from "../rules/major-roads.ts";
import { chargedPack, type PlanView } from "../rules/contributions.ts";
import { packsOf } from "../rules/versions.ts";
import type { RulePack } from "../rules/types.ts";
import { adoptedOf, EVIDENCE_SALES, evaluationBasis, type Adopted } from "./adopted.ts";
import { sitePlan } from "./contributions-plan.ts";
import { devTypeOf, productFromJson } from "./dev-types.ts";
import { buildEngineRequest, readChecks, readControls } from "./engine-request.ts";
import { lmrOf, readCertificate, readFacts, readPole, type CertificateFinding } from "./facts.ts";
import { approvalExtras } from "./approvals.ts";
import { schedule12 } from "../planning/schedule12.ts";
import { readLotEvidence } from "./lot-evidence.ts";
import { widthProblem } from "./width-check.ts";
import { isHeld } from "../pathways/held.ts";
import { evidenceExtras, floodLand, readFlood } from "./site-evidence.ts";
import { moneyShort } from "./format.ts";
import { appraisalSupports, elasticityFrom, priceBase } from "./sale-price.ts";
import { confirmedSalesInPrice } from "./price-evidence.ts";
import { changedBecause } from "./pathway-history.ts";
import { settledPermission } from "./permission-meta.ts";
import { formOf, jurisdictionOf, packValues, zoneCode, packNone, type PackNone, type PackValue } from "./pack-proposals.ts";
import { storedAnalysis, storedLayers, storedLmr } from "./planning-view.ts";
import type { SiteBundle } from "./types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

export { elasticityFrom };

/** An airport noise contour; on a concept map "ANEC 20-25", which the SEPP limits at a lower number. */
const noiseLevel = (f: Record<string, unknown>): string => (text(f.ANEF_CODE) && /ANEC|concept/i.test(text(f.LAY_NAME)) && !/ANEC/i.test(text(f.ANEF_CODE)) ? `ANEC ${text(f.ANEF_CODE)}` : text(f.ANEF_CODE));

/** Costs, programme and checklist allowances for the options. The purchase price isn't needed: the residual land value replaces it. */
function coreOf(bundle: SiteBundle): CoreInputs | null {
  const { inputs, checks } = buildEngineRequest(bundle);
  try {
    return withRisk(duplexToCore({ ...inputs, purchase: num(inputs.purchase) ?? 0 }), checks);
  } catch (e) {
    if (e instanceof EngineInputError) return null;
    throw e;
  }
}

/** Overrides for the site's lots and street survey (tests and previews); otherwise they come from sites.facts (C2b). */
export type PathwayExtras = Pick<PathwaySite, "lots" | "streetLots" | "streetSurvey" | "lotFrontages" | "lotsConfirmed">;

const CERTIFICATE_LAYERS: Record<string, string> = { heritage: "heritage", flood: "flood", bushfire: "bushfire", landslip: "landslide", acidSulfate: "acidSulfate", aircraftNoise: "airportNoise" };
/** Layers the rules judge by class. */
const NEEDS_CLASS = ["acidSulfate", "airportNoise"];

/** "Affected" with no class keeps the map's class; with neither it can't be judged, so it's never read as clear. */
function certified(c: CertificateFinding, map: MapLand | undefined, byClass: boolean): MapLand {
  // For these layers the certificate only says the council has no policy: the map still decides (D1).
  if (c.status === "not affected" && byClass && map?.status !== "not found") return map ?? { status: "failed", classes: [] };
  if (c.status === "not affected") return { status: "not found", classes: [], certificate: true };
  if (c.class) return { status: "found", classes: [c.class], certificate: true };
  if (!byClass) return { status: "found", classes: map?.status === "found" ? map.classes : [], certificate: true };
  return map?.status === "found" ? map : { status: "failed", classes: [] };
}

type Looked = Pick<SiteBundle, "site" | "scenario" | "planning" | "rulePacks">;

/** What the stored lookup and any applied certificate say about the land: where the site is, and what's on it. Null before a lookup has found it, for other development types and for Viewers. */
function landRead(bundle: Looked) {
  if (devTypeOf(bundle) !== "duplex" || !bundle.planning) return null;
  const step = isObj(bundle.planning.step_planning) ? bundle.planning.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const address = isObj(lookup.address) ? lookup.address : {};
  if (address.status !== "found") return null;

  const layers = storedLayers(lookup.layers);
  const screen = isObj(lookup.lmr) ? storedLmr(lookup.lmr.screen) : null;
  const mapped = interpret(layers, text(lookup.checkedAt).slice(0, 10), screen);
  const s = bundle.site;
  const land: Record<string, MapLand> = Object.fromEntries(
    layers.map((l) => [l.key, { status: l.status, classes: l.features.map((f) => noiseLevel(f) || text(f.LAY_CLASS) || text(f.d_Category) || text(f.Category)) }]),
  );
  // An applied s10.7 certificate outranks the hazard maps (C1).
  const certificate = readCertificate(s.facts)?.findings ?? {};
  for (const [topic, layer] of Object.entries(CERTIFICATE_LAYERS)) {
    const c = certificate[topic];
    if (c) land[layer] = certified(c, land[layer], NEEDS_CLASS.includes(layer));
  }
  // Council flood mapping and overland flow (C2b): a council flood certificate outranks the s10.7 for flood.
  const flood = readFlood(bundle);
  const floodMap = flood ? floodLand(flood.value) : null;
  if (floodMap && (flood!.entry.authority === "flood_certificate" || !land.flood?.certificate)) land.flood = floodMap;
  const at = {
    jurisdiction: jurisdictionOf(mapped, s.address, packsOf(bundle)),
    zone: zoneCode(s.zone ?? mapped.zone?.value),
    land,
    lga: text(layers.find((l) => l.key === "zoning")?.features[0]?.LGA_NAME) || mapped.council?.value.replace(/ LEP \d{4}$/, "") || null,
    permission: settledPermission(s),
    form: formOf(productFromJson(bundle.scenario?.product, "duplex").stored.type),
  };
  // Housing SEPP s 164(1)(k), from the site's own point.
  land.schedule12 = schedule12({ lat: s.lat, lng: s.lng });
  return { lookup, address, layers, screen, mapped, at };
}

/** Whether the site's dwelling type is permitted (D3): the adopted pathway's, else the product's dual occupancy. Null when nothing answers it. */
export function permissibilityOf(bundle: Looked, today: string = sydneyDay(new Date())): PermissionAnswer | null {
  const r = landRead(bundle);
  if (!r) return null;
  const { jurisdiction: j, ...at } = r.at;
  const pack = j.pack?.applies!.zones.includes(at.zone) ? j.pack : null;
  const title = productFromJson(bundle.scenario?.product, "duplex").stored.title;
  const pathway = adoptedOf(bundle)?.pathway ?? (title === "Torrens" ? "dual_occ_torrens" : "dual_occ");
  return permissionOf({ ...at, pack, fromMap: j.pack ? j.fromMap : false }, pathway, today);
}

/** Recorded evidence for the new lots, while it's for these lots, and any doubt about the width. Nothing when there's neither, so no other site's inputs change. */
function lotAndWidth(bundle: SiteBundle): Pick<PathwaySite, "lotEvidence" | "widthProblem"> {
  const e = readLotEvidence(bundle);
  const w = widthProblem(bundle);
  return { ...(e?.current ? { lotEvidence: e.text } : {}), ...(w ? { widthProblem: w } : {}) };
}

export function pathwayInputs(stored: SiteBundle, extras: PathwayExtras = {}): { site: PathwaySite; money: PathwayMoney } | null {
  const read = landRead(stored);
  if (!read) return null;
  const { lookup, address, layers, screen, mapped, at } = read;
  const bundle = { ...evaluationBasis(stored), planning: stored.planning };
  const s = bundle.site;
  const facts = readFacts(s.facts);
  const product = productFromJson(bundle.scenario?.product, "duplex").stored;
  const { site: engineSite } = buildEngineRequest(bundle);
  const cadastre = isObj(lookup.property) ? num(lookup.property.areaM2) : null;
  const widths = facts.widthAtBuildingLine;
  const lotSize = layers.find((l) => l.key === "lotSize")?.status;
  const recorded = lmrOf(s);
  const lmr: LmrAnswer = recorded?.value ?? screen?.state ?? "unread";
  const plan = at.jurisdiction.pack ? sitePlan(stored, at.jurisdiction.pack, at.zone) : null;

  return {
    site: {
      ...at,
      form: formOf(product.type),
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
      controls: readControls(s.controls, packsOf(bundle)),
      lmr,
      lmrConfirmed: recorded ? recorded.entry.accepted : lmr === "outside",
      cars: Math.max(1, Number(product.cars) || 1),
      roads: siteRoads(storedAnalysis(isObj(lookup.site) ? lookup.site.analysis : null), text(address.matched) || s.address),
      // The street lot survey and proposed lots (C2b), when saved.
      ...evidenceExtras(bundle),
      ...approvalExtras(bundle),
      ...lotAndWidth(stored),
      ...(plan ? { charged: plan.charged } : {}),
      ...extras,
    },
    money: { core: coreOf(bundle), elasticity: elasticityFrom(bundle.orgDefaults), base: priceBase(bundle), provisional: confirmedSalesInPrice(bundle) < EVIDENCE_SALES && !appraisalSupports(bundle) },
  };
}

export function pathwayEvaluation(bundle: SiteBundle, today: string = sydneyDay(new Date()), extras: PathwayExtras = {}): PathwayEvaluation | null {
  const x = pathwayInputs(bundle, extras);
  return x && evaluatePathways(x.site, x.money, today);
}

/** The council pack covering a duplex site in its zone, from the planning lookup, with only the contributions that may apply to it (D5d); null otherwise (and for Viewers, who can't read it). */
function coveringPack(x: ReturnType<typeof pathwayInputs>): RulePack | null {
  const pack = x?.site.jurisdiction.pack;
  return x && pack?.applies!.zones.includes(x.site.zone) ? chargedPack(pack, x.site.charged) : null;
}

/** Which of the council's contributions plans the site is under (D5d); null where its rules have one plan, or no pack covers it. */
export function contributionsPlanOf(bundle: SiteBundle): PlanView | null {
  const r = landRead(bundle);
  const pack = r?.at.jurisdiction.pack;
  return r && pack?.applies!.zones.includes(r.at.zone) ? sitePlan(bundle, pack, r.at.zone) : null;
}

/** The council rule pack covering the site, or null. */
export const coveringPackOf = (bundle: SiteBundle): RulePack | null => coveringPack(pathwayInputs(bundle));

/** What the stored lookup read, or null (none, or not a duplex site). */
function storedFound(bundle: SiteBundle) {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  if (devTypeOf(bundle) !== "duplex" || !isObj(lookup.address) || lookup.address.status !== "found") return null;
  return { found: interpret(storedLayers(lookup.layers), text(lookup.checkedAt).slice(0, 10), null), cadastre: isObj(lookup.property) ? num(lookup.property.areaM2) : null };
}

/** False while looking up again could still find a pack: the LEP wasn't read, or it has a pack per clause area and the area wasn't. */
function noPackIsFinal(bundle: SiteBundle): boolean {
  const found = storedFound(bundle)?.found;
  if (!found?.council) return false;
  if (jurisdictionOf(found, bundle.site.address, packsOf(bundle)).pack) return true;
  return !!found.localProvisions || !packsOf(bundle).some((p) => p.applies?.lep === found.council!.value);
}

/**
 * What today's rule pack has for the site, from the stored lookup. Packs fill
 * values only during a lookup, so a site looked up before its pack was added
 * can have a blank the pack answers: looking up again fills it.
 */
export function packOffers(bundle: SiteBundle, today: string = sydneyDay(new Date())): PackValue[] {
  const f = storedFound(bundle);
  return f ? packValues(f.found, bundle, f.cadastre, today) : [];
}

/** The pack says the site has no subdivision minimum, from the stored lookup: looking up again records it (D3). */
export function packNoMinimum(bundle: SiteBundle, today: string = sydneyDay(new Date())): PackNone | null {
  const f = storedFound(bundle);
  return f ? packNone(f.found, bundle, today) : null;
}

const SETTLED = ["Clear / complies", "N/A"];

/** What the council's rules need measured on site (Randwick: the neighbours' front setbacks), until the checklist item says it's settled. */
export function openMeasures(bundle: SiteBundle): { item: string; check: string }[] {
  const pack = coveringPack(pathwayInputs(bundle));
  const checks = readChecks(bundle.site.checks);
  return (pack?.rules ?? []).flatMap((r) => (r.measureOnSite && r.status === "VERIFY" && !SETTLED.includes(checks[r.measureOnSite.check]?.s ?? "") ? [r.measureOnSite] : []));
}

/** The council's own checks before an offer, anything to measure first. */
export type CouncilCheck = { item: string; answeredBy: string; byda?: { asset: "pole"; withinM: number }; answer?: string; done?: boolean };

/** What a person recorded for a check a BYDA plan can help with (D4). A pole that's there is settled once it's allowed for. */
function poleAnswer(bundle: SiteBundle): Pick<CouncilCheck, "answer" | "done"> {
  const p = readPole(bundle.site);
  if (!p) return {};
  const when = p.date ? `, checked ${p.date}` : "";
  if (p.answer === "no") return { answer: `No pole${when}`, done: true };
  if (p.answer === "yes") return { answer: `Pole there${when}${p.allowed ? ": allowed for" : ": not allowed for yet"}`, done: p.allowed };
  return { answer: `Not known${when}` };
}

export function councilChecks(bundle: SiteBundle): { council: string; checks: CouncilCheck[] } | null {
  const pack = coveringPack(pathwayInputs(bundle));
  if (!pack?.priorChecks?.length) return null;
  const measures = openMeasures(bundle).map((m) => ({ item: m.item, answeredBy: `A survey or site measure. Record it under "${m.check}" on Site and planning` }));
  return { council: pack.name, checks: [...measures, ...pack.priorChecks.map((c): CouncilCheck => (c.byda ? { ...c, ...poleAnswer(bundle) } : c))] };
}

/** Below this, a difference in the levy isn't worth a flag (A$). */
export const LEVY_DRIFT = 100;

/**
 * The contributions an adoption wrote, against what the site's costs give now,
 * where the council charges a percentage of the cost. Null when they agree,
 * no pathway is adopted, or someone has entered their own figure.
 */
export function levyDrift(bundle: SiteBundle): { was: number; now: number; /** The council has several plans, so the plan may be what moved it. */ plan?: true } | null {
  const a = adoptedOf(bundle);
  if (!a) return null;
  const was = a.decision.wrote.inputs.contrib;
  const x = pathwayInputs(bundle);
  const pack = coveringPack(x);
  if (!pack || !x?.money.core || typeof was !== "number" || x.money.core.contrib !== was) return null;
  const c = contributionsOf(pack, levyCost(x.money.core));
  const { charged } = x.site;
  // On land under another plan the council's own amount isn't known, so there's nothing to compare.
  return !charged?.elsewhere && (c.levy || charged) && Math.abs(c.total - was) >= LEVY_DRIFT ? { was, now: c.total, ...(charged ? { plan: true as const } : {}) } : null;
}

export const STATE_TEXT: Record<OptionState, string> = { go: "Go", marginal: "Marginal", "needs-certificate": "May qualify: needs a variation certificate", "no-go": "No-go", "not-checked": "Couldn't check", "not-available": "Not available" };
export const RESULT_TEXT: Record<TestResult, string> = { pass: "Pass", unconfirmed: "Unconfirmed", warning: "Warning", variation: "Needs a variation", certificate: "Needs a variation certificate", near: "Fails, could unlock", fail: "Fails" };

const value = (o: PathwayOption) => `~${moneyShort(o.money!.rlv)}`;

/** The option at the site's own price, where that isn't the assumed one (D2). */
export const currentMoney = (o: PathwayOption): { price: number; rlv: number } | null => (o.money?.current && Math.abs(o.money.current.price - o.money.price) >= 1 ? o.money.current : null);

/** Every RLV rests on an assumed price scale, so it never reads as settled; the one at your own price goes beside it. */
export function rlvText(o: PathwayOption): string {
  if (!o.money) return "No RLV";
  const own = currentMoney(o);
  return own ? `RLV ${value(o)} at the assumed price, ~${moneyShort(own.rlv)} at your current price (unconfirmed)` : `RLV ${value(o)} (unconfirmed)`;
}

export function unlockText(u: Unlock): string {
  const area = Math.round(u.addsGfa);
  return `Could unlock: ${u.label}. ${u.why}. RLV +~${moneyShort(u.addsRlv)} (unconfirmed), floor area ${area >= 0 ? "+" : "−"}${Math.abs(area)} m²`;
}

export const bindingText = (tests: readonly PathwayTest[]): string => tests.map((t) => `${t.label}: ${t.detail}`).join("; ");

/** What holds an option below Go, in a few words: the worst test, and how many more. */
export function whyText(o: PathwayOption): string {
  const [t, ...rest] = o.binding;
  if (!t || o.state === "go") return "";
  const more = rest.length ? ` (and ${rest.length} more)` : "";
  // A test that passes on an unconfirmed value needs the value confirmed, not its figures.
  const figures = t.margin !== null && t.margin < 0 ? `, ${t.detail}` : "";
  return `${t.result === "variation" ? "Needs a variation" : t.result === "warning" ? "Warning" : "To confirm"}: ${t.label.charAt(0).toLowerCase()}${t.label.slice(1)}${figures}${more}. `;
}

/** Before there's sales evidence, the ranking rests on the Quick screen's price (owner, 27 Dec 2026). */
export const PROVISIONAL = "Provisional – until sales evidence";

/** `recommended`: the top option's key, when there is one to adopt. */
export type PathwayLines = { best: string; unlocks: string[]; recommended: string | null };

/** The recommendation beside the FSR, on the Pathway step and on the overview. Decided by the tests and the RLV, never by floor area. */
export function pathwayLines(ev: PathwayEvaluation | null): PathwayLines | null {
  if (!ev) return null;
  if (ev.state === "no-pack") return { best: `Pathway not assessed, research needed: ${ev.reason}`, unlocks: [], recommended: null };
  const by = new Map(ev.options.map((o) => [o.key, o]));
  const [first, second] = ev.ranking.map((k) => by.get(k)!);
  if (!ev.recommended && ev.options.some((o) => isHeld(o) && o.money)) {
    const others = ev.ranking.map((k) => `${by.get(k)!.label} ${value(by.get(k)!)}`).join(", ");
    return { best: `No recommendation yet. ${ev.unranked}${others ? `. Also passes, but isn't worth as much: ${others}` : ""}`, unlocks: [], recommended: null };
  }
  const narrow = first ? null : tooNarrow(ev.options);
  if (narrow) return { best: `No recommendation. ${narrow}`, unlocks: [], recommended: null };
  if (!first) return { best: `Pathway not ranked – ${ev.unranked}`, unlocks: [], recommended: null };
  const lead = ev.provisional ? `${PROVISIONAL}. ` : "";
  if (ev.close.length) {
    const near = ev.close.map((k) => by.get(k)!);
    const names = near.map((o) => `${o.label} ${value(o)}`);
    return { best: `${lead}Too close to call: ${names.slice(0, -1).join(", ")} and ${names.at(-1)}, within 2% (RLV at assumed prices, unconfirmed). First: ${first.label}, ${STATE_TEXT[first.state]}. ${whyText(first)}${rlvText(first)}`, unlocks: ev.unlocks.map(unlockText), recommended: first.key };
  }
  const next = second ? `. Next: ${second.label} ${value(second)}` : "";
  return { best: `${lead}Recommended: ${first.label}, ${STATE_TEXT[first.state]}. ${whyText(first)}${rlvText(first)}${next}`, unlocks: ev.unlocks.map(unlockText), recommended: first.key };
}

/**
 * Whether the pathway has been assessed (Package A2): the To resolve item and
 * the gate item `full.pathway` both come from this, so they agree.
 *
 *   done     a pathway is adopted, and the evaluation still agrees with it
 *   adopt    an option is ranked but none is adopted (P4)
 *   gap      no rule pack, the lookup hasn't found the site, or an input the
 *            ranking needs is missing
 *   couldnt  an option couldn't be checked (e.g. the LMR answer) and nothing passes
 *   flag     every two-dwelling option fails the planning tests, or the
 *            adopted pathway no longer matches the evaluation (pathwayDrift)
 *
 * Townhouse sites have no pathway rules yet: done.
 */
export type PathwayAssessment = { state: "done" | "adopt" | "gap" | "couldnt" | "flag"; text: string; /** No rule pack covers the site: nobody can resolve it, so it never blocks a gate. */ noPack?: true };

/** An adopted option that's never ranked still stands: its lots are open, or someone accepted that the council may refuse its variation certificate. */
const stillRests = (a: Adopted, o: PathwayOption): boolean => isHeld(o) || o.state === "needs-certificate" && a.decision.mayRefuse === true;

/** True when the option's rules aren't the ones it was adopted with. */
export function rulesChanged(a: Adopted, o: PathwayOption): boolean {
  const was = a.decision.wrote.rules.values;
  const now = o.rules.controls;
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])] as (keyof typeof now)[];
  return keys.some((k) => Math.abs((was[k] ?? -1) - (now[k]?.value ?? -1)) > 1e-6);
}

/**
 * Why the adopted pathway needs looking at again, or null: it no longer
 * passes, its rules have changed, or another option is now recommended. Two
 * options within 2% are too close to call, so neither beating the other is a change (D2).
 * Nothing switches by itself: the person adopts again, or undoes.
 */
export function pathwayDrift(bundle: SiteBundle, ev: PathwayEvaluation | null): string | null {
  const a = adoptedOf(bundle);
  if (!a || ev?.state !== "evaluated" || !ev.ranking.length) return null;
  const mine = ev.options.find((o) => o.key === a.key);
  if (!mine || (!ev.ranking.includes(a.key) && !stillRests(a, mine))) return `The adopted pathway, ${a.label}, no longer passes${mine?.binding.length ? `: ${bindingText(mine.binding)}` : ""}`;
  if (rulesChanged(a, mine)) return `The rules for the adopted pathway, ${a.label}, have changed. Adopt it again to use them`;
  if (ev.close.includes(a.key) || (a.decision.recommended !== null && ev.close.includes(a.decision.recommended))) return null;
  // No recommendation yet isn't a different one.
  if (!ev.recommended) return null;
  const why = changedBecause(bundle, ev.recommended);
  if (a.decision.recommended !== ev.recommended) return `The recommendation has changed since ${a.label} was adopted: now ${ev.options.find((o) => o.key === ev.recommended)!.label}${why ? `. ${why.text}` : ""}`;
  return null;
}

export function pathwayAssessment(bundle: SiteBundle, ev: PathwayEvaluation | null): PathwayAssessment {
  if (devTypeOf(bundle) !== "duplex") return { state: "done", text: "No pathway rules for townhouses yet" };
  if (!ev) return { state: "gap", text: "Pathway not assessed: the planning lookup hasn't found the site yet" };
  if (ev.state === "no-pack") return { state: "gap", text: `Pathway not assessed, research needed: ${ev.reason}`, ...(noPackIsFinal(bundle) ? { noPack: true as const } : {}) };
  const lines = pathwayLines(ev)!;
  if (ev.ranking.length) {
    const a = adoptedOf(bundle);
    if (!a) return { state: "adopt", text: `No pathway adopted yet. ${lines.best}` };
    const drift = pathwayDrift(bundle, ev);
    return drift ? { state: "flag", text: drift } : { state: "done", text: `Adopted: ${a.label}` };
  }
  const passes = ev.options.some((o) => o.rankable && (o.state === "go" || o.state === "marginal"));
  if (!adoptedOf(bundle) && ev.options.some((o) => isHeld(o) && o.money)) return { state: "adopt", text: `No pathway adopted yet. ${lines.best}` };
  if (passes) {
    // Ranking needs a price; an adopted option that still passes doesn't.
    const a = adoptedOf(bundle);
    const mine = a && ev.options.find((o) => o.key === a.key);
    if (a && mine && (mine.state === "go" || mine.state === "marginal")) return rulesChanged(a, mine) ? { state: "flag", text: `The rules for the adopted pathway, ${a.label}, have changed. ${lines.best}` } : { state: "done", text: `Adopted: ${a.label}` };
    return { state: "gap", text: lines.best };
  }
  const held = adoptedOf(bundle);
  const rests = held && ev.options.find((o) => o.key === held.key);
  if (held && rests && stillRests(held, rests)) return rulesChanged(held, rests) ? { state: "flag", text: `The rules for the adopted pathway, ${held.label}, have changed. Adopt it again to use them` } : { state: "done", text: `Adopted: ${held.label}` };
  if (ev.options.some((o) => o.rankable && o.state === "not-checked")) {
    return { state: "couldnt", text: `Pathway not ranked – ${ev.options.find((o) => o.rankable && o.state === "not-checked")!.binding.map((t) => t.detail).join("; ") || "an option couldn't be checked"}` };
  }
  const may = ev.options.find((o) => o.rankable && o.state === "needs-certificate");
  return { state: "flag", text: tooNarrow(ev.options) ?? `No two-dwelling option passes the planning tests${may ? `. ${may.label} may qualify with a variation certificate, which the council can refuse` : ""}` };
}
