/**
 * Pathway evaluator (pathway engine P3): every pathway by every route, tested
 * against the rule packs, with the floor area each allows and the residual
 * land value at the target margin. Pure, tested. Nothing is stored, and the
 * site's own feasibility doesn't change.
 *
 * - Planning numbers come from the rule packs (rules, months, contributions),
 *   never from here.
 * - An option's state covers planning only. Whether the purchase price works
 *   is the site's own verdict; here it shows as the residual land value.
 * - The residual land value uses the feasibility engine unchanged.
 */
import { calc } from "../engine/core/calc.ts";
import { compStats } from "../engine/core/comps.ts";
import { costs } from "../engine/core/costs.ts";
import { residualLandValue } from "../engine/core/solvers.ts";
import type { CoreInputs } from "../engine/core/types.ts";
import { dayText, packExpired, packSource, ruleConfirmed, sydneyDay } from "../rules/label.ts";
import { majorRoadAt, type MajorRoad } from "../rules/major-roads.ts";
import { packById, ruleOf } from "../rules/packs.ts";
import { permissionFor, routeRules, ruleApplies } from "../rules/resolve.ts";
import type { EnvelopeRole, Exclusion, PackControl, PathwayId, RouteId, RouteProgramme, Rule, RulePack } from "../rules/types.ts";
import { levyOn, levyText, ruleText, valueOf, type RuleContext } from "../rules/value.ts";
import { bindingTests, judge, stateOf } from "./judge.ts";
import { baseText, scaledPrice } from "./price.ts";
import { closeCalls, rankOptions, unlocks } from "./rank.ts";
import { atOrBelow, patternStats, reliesOnOutliers } from "./street-pattern.ts";
import type { Fact, LmrAnswer, MapLand, OptionMoney, OptionControlKey, OptionRules, OptionState, PatternBasis, PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite, PathwayTest } from "./types.ts";

export const PATHWAY_LABEL: Record<PathwayId, string> = {
  kdr: "Single house",
  dual_occ: "Dual occupancy, one title",
  dual_occ_torrens: "Dual occupancy + Torrens",
  semi_torrens: "Semi-detached",
};
export const ROUTE_LABEL: Record<RouteId, string> = { DA: "DA", CDC: "CDC", LMR: "LMR DA" };

const OPTIONS: readonly (readonly [PathwayId, RouteId])[] = [
  ["dual_occ_torrens", "DA"],
  ["dual_occ_torrens", "CDC"],
  ["dual_occ_torrens", "LMR"],
  ["semi_torrens", "DA"],
  ["dual_occ", "DA"],
  ["dual_occ", "CDC"],
  ["dual_occ", "LMR"],
  ["kdr", "DA"],
];

const S10_7 = "The mapped exclusions, on the s10.7 certificate (the aircraft noise map can miss affected land)";
/** Storeys assumed: every pack so far allows two. */
const STOREYS = 2;
/** Where the width is measured when the route has no front setback of its own. */
const BUILDING_LINE_M = 4.5;

const n2 = (n: number) => n.toLocaleString("en-AU", { maximumFractionDigits: 2 });
const pctText = (m: number) => `${m < 0 ? "−" : "+"}${Math.abs(m * 100).toFixed(1)}%`;
const unitText = (u: string) => (u && u !== ":1" ? ` ${u}` : u);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Whether mapped land meets an exclusion; null when that couldn't be read. */
export function onLand(x: Exclusion, land: MapLand | undefined): boolean | null {
  if (!land || land.status === "failed") return null;
  if (land.status === "not found") return false;
  if (x.from !== undefined) {
    // "25-30" → 25. A noise area with no number can't be judged.
    const values = land.classes.map((c) => Number(/\d+/.exec(c)?.[0] ?? NaN));
    if (values.some((v) => v >= x.from!)) return true;
    return !values.length || values.some(Number.isNaN) ? null : false;
  }
  if (!x.match) return true;
  // "Class 1" must not match "Class 10".
  return land.classes.some((c) => x.match!.some((m) => c.toLowerCase().startsWith(m.toLowerCase()) && !/^\d/.test(c.slice(m.length))));
}

const LAND_TEXT: Record<string, string> = {
  heritage: "heritage",
  flood: "flood planning",
  bushfire: "bushfire prone land",
  landslide: "landslide risk",
  acidSulfate: "acid sulfate soils",
  airportNoise: "aircraft noise",
  lmrExclusion: "LMR Exclusion Map",
};

function landTest(rule: Rule, site: PathwaySite, confirmed: boolean): PathwayTest {
  const read = rule.excludes!.map((x) => ({ name: LAND_TEXT[x.layer] ?? x.layer, on: onLand(x, site.land[x.layer]) }));
  const hit = read.filter((r) => r.on === true).map((r) => r.name);
  const unread = read.filter((r) => r.on === null).map((r) => r.name);
  const result = hit.length && rule.effect !== "check" ? "fail" : hit.length || unread.length || !confirmed ? "unconfirmed" : "pass";
  const layers = rule.excludes!.map((x) => site.land[x.layer]);
  const certified = layers.every((l) => l?.certificate);
  const onCertificate = hit.length > 0 && rule.excludes!.every((x, i) => read[i].on !== true || layers[i]?.certificate);
  // A council flood certificate or map (C2b) is named where it gave every answer of its kind.
  const hitBy = rule.excludes!.flatMap((_, i) => (read[i].on === true ? [layers[i]?.by ?? null] : []));
  const allBy = layers.map((l) => l?.by ?? null);
  const one = (xs: (string | null)[]) => (xs.length && xs.every((b) => b !== null && b === xs[0]) ? xs[0] : null);
  const clearText = one(allBy) ? `Not affected per ${one(allBy)}` : certified ? (allBy.some(Boolean) ? "Not affected per the certificates" : "Not affected per the s10.7 certificate") : "Not affected per map (confirm via s10.7)";
  const detail = hit.length
    ? `${one(hitBy) ? `Per ${one(hitBy)}` : onCertificate ? "Per the s10.7 certificate" : "On the map"}: ${hit.join(", ")}`
    : unread.length
      ? `Couldn't check: ${unread.join(", ")}`
      : clearText;
  return { id: rule.id, label: rule.label, measure: "land", kind: rule.kind, result, detail, margin: null, clause: `${rule.instrument} ${rule.clause}`, note: rule.note ?? null };
}

/** The width at the building line: the measurement nearest the route's front setback. */
function widthAt(site: PathwaySite, setback: number): Fact {
  const near = site.widths.filter((x) => x.widthM !== null).sort((a, b) => Math.abs(a.setbackM - setback) - Math.abs(b.setbackM - setback))[0];
  return { value: near?.widthM ?? null, confirmed: site.widthConfirmed };
}

type Prepared = { pack: RulePack; from: RulePack; rules: Rule[]; programme: RouteProgramme | null; twoStep: boolean; ctx: RuleContext; lots: readonly [number, number] | null; major: MajorRoad | null };

const envelopeRule = (rules: readonly Rule[], role: EnvelopeRole) => rules.find((r) => r.envelope === role);

/** The route's rules at this site, from the council's pack or the state's. */
function prepare(site: PathwaySite, pack: RulePack, pathway: PathwayId, route: RouteId): Prepared | null {
  const j = site.jurisdiction;
  const def = pack.pathways[pathway]?.routes[route];
  if (!j.pack || !def) return null;
  const from = def.ref ? packById(def.ref) : pack;
  if (!from) return null;
  const stateRoute = def.ref ? from.pathways[pathway]?.routes[route] : undefined;
  let rules = routeRules(from, def.rules ?? stateRoute?.rules ?? [], j).filter((r) => ruleApplies(r, j, site.form));
  // The narrower width applies only where parking can come from another road, and then replaces the usual one.
  const rear = rules.find((r) => r.when?.siteType && site.siteType !== null && r.when.siteType.includes(site.siteType));
  rules = rules.filter((r) => (r.when?.siteType ? r === rear : !(rear && r.measure === rear.measure)));
  const a = site.area.value;
  const council: Partial<Record<PackControl, number | null>> = {};
  for (const id of pack.pathways.dual_occ_torrens?.routes.DA?.rules ?? []) {
    const r = pack.rules.find((x) => x.id === id)!;
    if (r.control && council[r.control] === undefined && ruleApplies(r, j, site.form)) council[r.control] = valueOf(r, { siteArea: a, lotSizeMap: site.lotSizeMap });
  }
  const frontage = site.frontage.value;
  const width = widthAt(site, BUILDING_LINE_M).value ?? frontage;
  return {
    pack,
    from,
    rules,
    programme: def.programme ?? stateRoute?.programme ?? null,
    twoStep: def.twoStep ?? stateRoute?.twoStep ?? false,
    ctx: {
      siteArea: a,
      frontage,
      lotWidth: site.lotFrontages ? Math.min(...site.lotFrontages) : frontage !== null ? frontage / 2 : null,
      depth: a !== null && width ? a / width : null,
      lotSizeMap: site.lotSizeMap,
      fsrMap: site.fsrMap,
      heightMap: site.heightMap,
      council,
    },
    // The council's DCP sets it, so it doesn't reach the state's codes.
    major: from === pack ? majorRoadAt(pack, site.roads) : null,
    lots: site.lots ?? (a !== null ? [a / 2, a / 2] : null),
  };
}

/** The site control that holds the same number as a rule, if any. */
function controlOf(rule: Rule, from: RulePack): string | null {
  if (rule.control) return rule.control;
  if (from.kind === "council" && rule.value.type === "from") {
    if (rule.value.from === "height_map") return "maxHt";
    if (rule.value.from === "fsr_map") return "maxFSR";
  }
  return null;
}

/** The rule itself: confirmed in its pack, and the pack chosen from the LEP's map. */
const packConfirms = (site: PathwaySite, from: RulePack, rule: Rule, today: string): boolean =>
  (from.kind === "state" || (!!site.jurisdiction.pack && site.jurisdiction.fromMap)) && ruleConfirmed(from, rule, today);

/** A rule counts as confirmed while its pack is, and the site's own value agrees and is ticked. */
function ruleIsConfirmed(site: PathwaySite, from: RulePack, rule: Rule, value: number | null, today: string): { ok: boolean; note: string | null } {
  const base = packConfirms(site, from, rule, today);
  const key = controlOf(rule, from);
  const c = key ? site.controls[key] : undefined;
  if (c?.none && value !== null) return { ok: false, note: "The site says the council has no minimum. Look up again, and accept or reject the difference." };
  if (!c || typeof c.value !== "number" || value === null) return { ok: base, note: null };
  if (Math.abs(c.value - value) > 0.005) return { ok: false, note: `The site's own value is ${n2(c.value)}. Look up again, and accept or reject the difference.` };
  return { ok: base && c.accepted !== false, note: null };
}

type Yield = { gfa: number[]; confirmed: boolean; rule: Rule | null; /** "0.8:1", or the formula. */ text: string; note: string | null; /** The FSR over the whole site (its average where the lots differ); null for a formula. */ fsr: number | null };

/** The front setback: the rule's, or the deeper one on a major road. */
function frontSetback(p: Prepared): number | null {
  const r = envelopeRule(p.rules, "front");
  const v = r ? valueOf(r, p.ctx) : null;
  return v !== null && p.major?.front ? Math.max(v, p.major.setback) : v;
}

/** Two storeys over the footprint that setbacks, depth and landscaping leave; null where the pack has no setbacks. */
function envelope(p: Prepared, site: PathwaySite, area: number): number | null {
  const of = (r: Rule | undefined) => (r ? valueOf(r, p.ctx) : null);
  const front = frontSetback(p);
  const side = of(envelopeRule(p.rules, "side"));
  const rear = of(envelopeRule(p.rules, "rear"));
  if (front === null || side === null || rear === null) return null;
  const width = widthAt(site, front).value ?? site.frontage.value;
  if (width === null || width <= 0) return null;
  const depth = Math.min(of(envelopeRule(p.rules, "depth")) ?? Infinity, area / width - front - rear);
  const footprint = Math.max(0, width - 2 * side) * Math.max(0, depth);
  return STOREYS * Math.min(footprint, area - Math.max(0, of(p.rules.find((r) => r.id === "landscaped_min")) ?? 0));
}

/** Floor area each dwelling may have: the route's FSR or formula, capped by the envelope. */
function yieldOf(p: Prepared, site: PathwaySite, pathway: PathwayId, today: string): Yield {
  const area = site.area.value;
  if (area !== null && p.lots) {
    // An FSR by lot uses each Torrens lot; by site, the whole site shared equally.
    const shares = pathway === "kdr" ? [area] : pathway === "semi_torrens" ? [...p.lots] : [area / 2, area / 2];
    for (const rule of p.rules.filter((r) => r.measure === "gfa")) {
      const values = shares.map((lot) => valueOf(rule, { ...p.ctx, lotArea: pathway === "kdr" || pathway === "semi_torrens" ? lot : null }));
      if (values.some((v) => v === null)) continue;
      let gfa: number[];
      const notes: string[] = [];
      if (rule.value.type === "linear") {
        const garage = Math.max(0, site.cars - 1) * (rule.value.carSpace ?? 0);
        gfa = shares.map((_, i) => values[i]! / shares.length - garage);
        if (garage) notes.push(`${garage} m² of each dwelling's share is taken by the second car space, which counts as floor area.`);
      } else gfa = shares.map((lot, i) => lot * values[i]!);
      const cap = envelope(p, site, area);
      const all = sum(gfa);
      const capped = cap !== null && cap < all;
      // A cap that rests on an unconfirmed setback, or a street section to confirm, isn't confirmed either.
      const capConfirmed = !p.major?.front && p.rules.every((r) => !r.envelope || packConfirms(site, p.from, r, today));
      if (capped) {
        gfa = gfa.map((g) => (g * cap) / all);
        notes.push(`Limited by setbacks, depth and landscaping, not by the floor space rule.${p.major?.front ? ` ${p.major.text}` : ""}`);
      }
      const value = rule.value.type === "linear" ? null : values[0];
      return {
        gfa: gfa.map((g) => Math.max(0, Math.floor(g + 1e-9))),
        confirmed: ruleIsConfirmed(site, p.from, rule, value, today).ok && site.area.confirmed && (!capped || capConfirmed),
        rule,
        text: rule.value.type === "linear" ? ruleText(rule) : [...new Set(values)].map((v) => `${v}:1`).join(" and "),
        note: notes.join(" ") || null,
        fsr: rule.value.type === "linear" ? null : Math.round((sum(shares.map((lot, i) => lot * values[i]!)) / sum(shares)) * 1e4) / 1e4,
      };
    }
  }
  return { gfa: [], confirmed: false, rule: null, text: "", note: null, fsr: null };
}

/** The site's measurement for a rule. */
function measured(rule: Rule, p: Prepared, site: PathwaySite, gfa: readonly number[]): Fact {
  const { area, frontage } = site;
  const half = (f: Fact): Fact => ({ value: f.value === null ? null : f.value / 2, confirmed: f.confirmed });
  const width = () => widthAt(site, frontSetback(p) ?? BUILDING_LINE_M);
  switch (rule.measure) {
    case "site_area":
      return area;
    case "lot":
      return { value: p.lots ? Math.min(...p.lots) : null, confirmed: site.lots ? (site.lotsConfirmed ?? area.confirmed) : area.confirmed };
    case "frontage":
      return frontage;
    case "frontage_each":
      return site.lotFrontages ? { value: Math.min(...site.lotFrontages), confirmed: site.lotsConfirmed ?? frontage.confirmed } : half(frontage);
    case "width":
      return width();
    case "width_each":
      return half(width());
    case "height":
      return { value: site.proposedHeight, confirmed: true };
    case "landscaped":
      return { value: area.value !== null && gfa.length ? area.value - sum(gfa) / STOREYS : null, confirmed: area.confirmed };
    case "open_space":
      // What a two-storey footprint leaves on the tighter lot.
      return { value: p.lots && gfa.length ? Math.min(...p.lots.map((l, i) => l - (gfa[i] ?? gfa[0]) / STOREYS)) : null, confirmed: area.confirmed };
    default:
      return { value: null, confirmed: false };
  }
}

/** "NEVILLE ST" → "Neville St". */
const streetName = (s: string) => s.toLowerCase().replace(/(^|[\s-'])([a-z])/g, (_, q: string, c: string) => q + c.toUpperCase());

/** What a lot-pattern limit came from: the surveyed street's figures, or the precedents. */
function patternBasis(site: PathwaySite, surveyed: readonly number[], actual: number | null): PatternBasis {
  const stats = patternStats(surveyed);
  if (!stats) return { basis: "precedents", count: null, min: null, lowerQuartile: null, median: null, atOrBelow: null, reliesOnOutliers: false, street: null, checkedAt: null };
  return {
    basis: "street",
    count: stats.count,
    min: stats.min,
    lowerQuartile: Math.round(stats.lowerQuartile * 100) / 100,
    median: Math.round(stats.median * 100) / 100,
    atOrBelow: actual === null ? null : atOrBelow(actual, surveyed),
    reliesOnOutliers: reliesOnOutliers(actual, surveyed),
    street: site.streetSurvey?.street ?? null,
    checkedAt: site.streetSurvey?.checkedAt ?? null,
  };
}

function testRule(rule: Rule, p: Prepared, site: PathwaySite, gfa: readonly number[], today: string): PathwayTest {
  const bound = rule.measure === "height" ? "max" : "min";
  const base = { id: rule.id, label: rule.label, measure: rule.measure!, kind: rule.kind, clause: `${rule.instrument} ${rule.clause}`, note: rule.note ?? null };
  const v = rule.value;
  let limit = valueOf(rule, p.ctx);
  let conf = ruleIsConfirmed(site, p.from, rule, limit, today);
  let pattern = false;
  let surveyed: number[] = [];
  if (v.type === "text") {
    // No number in the instrument: the street's own lots where they've been surveyed, else the precedents'.
    const key = rule.measure === "lot" ? "area" : rule.measure === "frontage_each" ? "frontage" : null;
    surveyed = key && v.min !== undefined ? (site.streetLots ?? []).flatMap((l) => (typeof l[key] === "number" && l[key]! > 0 ? [l[key]!] : [])) : [];
    const street = surveyed.length ? Math.min(...surveyed) : null;
    limit = street ?? v.min ?? null;
    pattern = limit !== null;
    if (pattern) {
      const where = site.streetSurvey?.street ? `in ${streetName(site.streetSurvey.street)}` : "in the street";
      base.label = `${rule.label} (smallest ${street !== null ? `of ${surveyed.length} lots ${where}` : "approved in precedents"})`;
    }
  }
  if (v.type === "from" && v.from === "lot_size_map" && limit === null) {
    if (site.lotSizeMapState === "none") return { ...base, result: conf.ok ? "pass" : "unconfirmed", detail: "Not on the Lot Size Map, so no LEP minimum", margin: null };
    return { ...base, result: "unconfirmed", detail: "Couldn't check the Lot Size Map", margin: null };
  }
  if (v.type === "from" && v.from.startsWith("council:") && p.ctx.council?.[v.from.slice("council:".length) as PackControl] == null) {
    // No council minimum has been captured: the code's own applies, unconfirmed.
    limit = limit ?? v.atLeast ?? null;
    conf = { ok: false, note: "No council minimum for a dual occupancy has been captured, so only the code's own is tested." };
  }
  if (limit === null) return { ...base, result: "unconfirmed", detail: ruleText(rule), margin: null };
  const actual = measured(rule, p, site, gfa);
  const r = judge({ actual: actual.value, limit, bound, kind: rule.kind, ruleConfirmed: conf.ok, actualConfirmed: actual.confirmed, pattern });
  // "from council" with nothing captured isn't confirmed, whatever the pack says.
  const ruleOk = packConfirms(site, p.from, rule, today) && !conf.note?.startsWith("No council minimum");
  const detail = actual.value === null ? `Not known / ${n2(limit)}${unitText(rule.unit)}` : `${n2(actual.value)} / ${n2(limit)}${unitText(rule.unit)} (${pctText(r.margin!)})`;
  const basis = pattern ? patternBasis(site, surveyed, actual.value) : undefined;
  let note = conf.note ?? base.note;
  if (basis?.reliesOnOutliers && r.result === "pass") {
    // Meets the smallest lot only by leaning on one or two of them (owner, 22 Dec 2026).
    r.result = "unconfirmed";
    note = `Only ${basis.atOrBelow} of ${basis.count} surveyed lots are this small or smaller, so the lot relies on outliers.`;
  } else if (basis?.reliesOnOutliers && r.result === "unconfirmed") {
    note = [note, `Only ${basis.atOrBelow} of ${basis.count} surveyed lots are this small or smaller.`].filter(Boolean).join(" ");
  }
  return { ...base, ...r, detail, note, limit, ruleConfirmed: ruleOk && !pattern, source: packSource(p.from, rule), ...(basis ? { pattern: basis } : {}) };
}

const SEPP_166 = "Housing SEPP s 166";

/** Whether the pathway is allowed in the zone: by the LEP, else by Housing SEPP s 166 outside its excluded land. */
function permissionTest(pack: RulePack, site: PathwaySite, pathway: PathwayId, today: string): PathwayTest | null {
  const perm = permissionFor(pack.pathways[pathway], site.form);
  if (!perm) return null;
  const base = { id: "permission", label: "Permitted in the zone", measure: "permission" as const, kind: null, margin: null, clause: `${pack.applies!.lep} ${perm.clause}`, note: perm.note ?? null };
  if (perm.value === "Permitted") return { ...base, result: perm.status === "Confirmed" ? "pass" : "unconfirmed", detail: "Permitted by the LEP" };
  const sepp = packById("STATE-LMR")!;
  const land = landTest(ruleOf(sepp.id, "excluded_land"), site, !packExpired(sepp, today));
  // Where the pack says it can't be relied on, s 166 only makes it possible.
  const only = perm.value === "Prohibited" ? `Prohibited by the LEP, possible under ${SEPP_166}` : `Attached or detached decides it: check the LEP, or ${SEPP_166}`;
  if (land.result !== "fail" && perm.unconfirmed) return { ...base, result: "unconfirmed", detail: land.result === "pass" ? only : `${only}. ${land.detail}` };
  if (land.result !== "fail") return { ...base, result: land.result, detail: land.result === "pass" ? `Permitted by ${SEPP_166}` : `${SEPP_166}. ${land.detail}` };
  // Excluded from s 166: fatal only where the LEP itself prohibits it.
  const prohibited = perm.value === "Prohibited";
  return { ...base, result: prohibited ? "fail" : "unconfirmed", detail: `${SEPP_166} doesn't apply. ${land.detail}. ${prohibited ? "Prohibited by the LEP" : "Check the LEP's Land Use Table"}` };
}

const LMR_DETAIL: Record<LmrAnswer, string> = {
  inside: "Inside",
  outside: "Outside",
  check: "Couldn't check: walking distance needed",
  unread: "Couldn't check: look up again",
};

function lmrTest(site: PathwaySite): PathwayTest {
  const result = site.lmr === "outside" ? "fail" : site.lmr === "inside" && site.lmrConfirmed ? "pass" : "unconfirmed";
  return { id: "lmr_area", label: "In a low and mid-rise housing area", measure: "lmr", kind: null, result, detail: LMR_DETAIL[site.lmr], margin: null, clause: "Housing SEPP s 163", note: null };
}

/** GST, added to the engine's costs (held without it) for a levy on the cost with GST (EP&A Regulation cl 208). */
const GST = 0.1;

/** What a s7.12 levy is worked out on: building, external works, extras, preliminaries and demolition, with GST. Contingency and consultants are left out (owner's decision, 20 Dec 2026; unconfirmed). */
export const levyCost = (core: CoreInputs): number => costs(core, 0, 0).buildNet * (1 + GST);

/**
 * Contributions: the fixed amounts for one additional dwelling, plus any levy
 * on the building cost. Without a cost, the fixed amounts only.
 */
export function contributionsOf(pack: RulePack, cost: number | null = null): { total: number; fixed: number; levy: { percent: number; amount: number; cost: number } | null; confirmed: boolean } {
  const priced = pack.contributions.filter((c) => c.perAdditionalDwelling !== null);
  const bands = pack.contributions.find((c) => c.percentOfCost)?.percentOfCost;
  const levy = bands && cost !== null ? { ...levyOn(bands, cost), cost } : null;
  const fixed = sum(priced.map((c) => c.perAdditionalDwelling!));
  const used = pack.contributions.filter((c) => c.perAdditionalDwelling !== null || c.percentOfCost);
  return { total: fixed + (levy?.amount ?? 0), fixed, levy, confirmed: used.length > 0 && used.every((c) => c.status === "Confirmed") };
}

/**
 * The planning controls an option is tested on, for adopting it (P4). Where
 * two rules share a measurement the stricter wins; the whole frontage comes
 * before each lot's share of it.
 */
function rulesOf(p: Prepared, site: PathwaySite, pathway: PathwayId, tests: readonly PathwayTest[], y: Yield, today: string): OptionRules {
  const out: OptionRules = { controls: {}, frontageBasis: null, setbackM: null, permission: null, floorFormula: null };
  const council = site.jurisdiction.pack;
  const perm = permissionFor(council?.pathways[pathway], site.form);
  if (council && perm?.value === "Permitted" && perm.status === "Confirmed") {
    out.permission = {
      value: "Permitted",
      source: `From rule pack ${council.id}: ${council.applies!.lep} ${perm.clause}, checked ${dayText(council.checked)}`,
      confirmed: site.jurisdiction.fromMap && !packExpired(council, today),
    };
  }
  const pick = (key: OptionControlKey, measure: PathwayTest["measure"]): boolean => {
    const t = tests.filter((x) => x.measure === measure && typeof x.limit === "number").sort((a, b) => b.limit! - a.limit!)[0];
    if (!t) return false;
    out.controls[key] = { value: t.limit!, source: t.source!, confirmed: t.ruleConfirmed === true, testId: t.id };
    return true;
  };
  if (pathway !== "semi_torrens") pick("minLot", "site_area");
  pick("minSub", "lot");
  pick("maxHt", "height");
  if (pick("minFront", "width")) {
    out.frontageBasis = "width";
    out.setbackM = frontSetback(p) ?? BUILDING_LINE_M;
  } else if (pick("minFront", "frontage")) out.frontageBasis = "whole";
  else if (pick("minFront", "frontage_each")) out.frontageBasis = "each";
  if (y.rule && y.fsr !== null) {
    const byArea = y.rule.value.type === "bands";
    out.controls.maxFSR = { value: y.fsr, source: packSource(p.from, y.rule), confirmed: packConfirms(site, p.from, y.rule, today) && (!byArea || site.area.confirmed), testId: "floor_area" };
  } else if (y.rule?.value.type === "linear") {
    const v = y.rule.value;
    out.floorFormula = { perM2: v.perM2, plus: v.plus, maxLot: v.maxLot ?? null, above: v.above ?? null, carSpace: v.carSpace ?? 0 };
  }
  return out;
}

type Draft = Omit<PathwayOption, "money">;

/** The site's costs for an option's dwellings, before its price, programme and contributions. */
const builtCore = (core: CoreInputs, gfa: readonly number[]): CoreInputs => ({ ...core, dwellings: gfa.length, gfaEach: sum(gfa) / gfa.length });

function moneyOf(o: Draft, m: PathwayMoney): OptionMoney | null {
  const { base } = m;
  if (!m.core || !base || !o.gfa.length || o.gfa.some((g) => g <= 0)) return null;
  const dwellings = o.gfa.length;
  const gfaEach = sum(o.gfa) / dwellings;
  const price = sum(o.gfa.map((g) => scaledPrice(base, g, m.elasticity))) / dwellings;
  const built = {
    ...builtCore(m.core, o.gfa),
    sold: Math.min(dwellings, m.core.sold),
    mApprove: o.months.approve,
    mSell: m.core.mSell + o.months.subdivision,
    contrib: o.contributions,
    subdiv: o.pathway === "kdr" ? 0 : m.core.subdiv,
  };
  const at = (priceOverride: number) => {
    const core = { ...built, priceOverride };
    return residualLandValue(core, calc(core));
  };
  const rlv = at(price);
  const own = m.core.priceOverride > 0 ? m.core.priceOverride : compStats(m.core.comps).med;
  const ownRlv = own > 0 ? at(own) : NaN;
  return Number.isFinite(rlv) ? { price, pricePerM2: price / gfaEach, rlv, priceConfirmed: base.confirmed, current: Number.isFinite(ownRlv) ? { price: own, rlv: ownRlv } : null } : null;
}

function evaluateOption(site: PathwaySite, pack: RulePack, pathway: PathwayId, route: RouteId, money: PathwayMoney, today: string): PathwayOption | null {
  const p = prepare(site, pack, pathway, route);
  if (!p) return null;
  const y = yieldOf(p, site, pathway, today);
  const perm = route === "LMR" ? null : permissionTest(pack, site, pathway, today);
  const gate = route === "LMR" ? lmrTest(site) : null;
  const tests: PathwayTest[] = [gate, perm].filter((t) => t !== null);
  for (const rule of p.rules) {
    if (rule.excludes) tests.push(landTest(rule, site, ruleConfirmed(p.from, rule, today)));
    else if (rule.measure && rule.measure !== "gfa") tests.push(testRule(rule, p, site, y.gfa, today));
  }
  tests.push({
    id: "floor_area",
    label: "Floor area allowed",
    measure: "gfa",
    kind: y.rule?.kind ?? null,
    result: y.rule && y.confirmed ? "pass" : "unconfirmed",
    detail: y.rule ? `${n2(sum(y.gfa))} m² in total (${y.text})` : "Not known",
    margin: null,
    clause: y.rule ? `${y.rule.instrument} ${y.rule.clause}` : "",
    note: y.note,
  });

  const planning = stateOf(tests);
  const state: OptionState = gate?.result === "fail" ? "not-available" : planning !== "no-go" && gate && (site.lmr === "check" || site.lmr === "unread") ? "not-checked" : planning;
  const variation = (state === "marginal" || state === "not-checked") && tests.some((t) => t.result === "variation");
  const g = p.programme;
  const c = contributionsOf(pack, money.core && y.gfa.length ? levyCost(builtCore(money.core, y.gfa)) : null);
  const viaSepp = !!perm?.detail.includes(SEPP_166);
  const draft: Draft = {
    key: `${pathway}:${route}`,
    pathway,
    route,
    label: `${PATHWAY_LABEL[pathway]} (${ROUTE_LABEL[route]})`,
    state,
    tests,
    binding: gate && (state === "not-available" || state === "not-checked") ? [gate] : bindingTests(tests),
    variation,
    gfa: y.gfa,
    months: {
      approve: (variation ? g?.approveWithVariation : undefined) ?? g?.approve ?? money.core?.mApprove ?? 0,
      subdivision: p.twoStep && pathway === "dual_occ_torrens" ? (g?.subdivision ?? 0) : 0,
    },
    // A single house adds no dwelling, so it pays only a levy on its cost.
    contributions: pathway === "kdr" ? (c.levy?.amount ?? 0) : c.total,
    ...(c.levy ? { levy: c.levy } : {}),
    checks: [
      ...(p.major ? [p.major.text] : []),
      ...p.rules.filter((r) => r.id === "excluded_unmapped").map(ruleText),
      ...(viaSepp ? [ruleText(ruleOf("STATE-LMR", "excluded_unmapped"))] : []),
      ...(viaSepp || p.rules.some((r) => r.excludes) ? [S10_7] : []),
      ...(p.rules.some((r) => r.when?.siteType) ? ["That all parking comes from the rear or side road, which the narrower width needs"] : []),
    ],
    rankable: pathway === "dual_occ_torrens" || pathway === "semi_torrens",
    rules: rulesOf(p, site, pathway, tests, y, today),
  };
  // Two dwellings on one title can't be priced from single-dwelling sales.
  return { ...draft, money: pathway === "dual_occ" || state === "not-available" ? null : moneyOf(draft, money) };
}

/** Without a real floor area, options of different sizes can't be compared (never the default product size: owner, 27 Dec 2026). */
export const NO_BASE = "enter the floor area your price is for";
export const NO_SIMILAR = "add a sale with a floor area within 25% of the product's";

export function evaluatePathways(site: PathwaySite, money: PathwayMoney, today: string = sydneyDay(new Date())): PathwayEvaluation {
  const j = site.jurisdiction;
  if (!j.pack) return { state: "no-pack", reason: j.reason };
  const { pack } = j;
  if (!pack.applies!.zones.includes(site.zone)) return { state: "no-pack", reason: `The ${pack.name} rule pack covers ${pack.applies!.zones.join(", ")} only.` };
  const { base } = money;
  const noBase = money.own === false ? NO_SIMILAR : NO_BASE;
  const priced = !!money.core && (money.core.priceOverride > 0 || compStats(money.core.comps).n > 0);
  const options = OPTIONS.flatMap(([pathway, route]) => evaluateOption(site, pack, pathway, route, money, today) ?? []);
  const ranking = rankOptions(options);
  const best = options.find((o) => o.key === ranking[0]) ?? null;
  const passes = options.some((o) => o.rankable && (o.state === "go" || o.state === "marginal"));
  const c = contributionsOf(pack);
  const levy = pack.contributions.find((x) => x.percentOfCost)?.percentOfCost;
  return {
    state: "evaluated",
    options,
    ranking,
    close: closeCalls(options, ranking),
    unlocks: unlocks(options, best),
    unranked: best ? null : !passes ? "no two-dwelling option passes the planning tests" : site.area.value === null ? "add the site area" : !money.core ? "complete the cost and finance inputs" : !priced ? "add a sale price" : !base ? noBase : "no option has a residual land value",
    priceBasis: base
      ? `Assumed, for comparison only: prices scale from ${base.from === "typed" ? `your price, ${baseText(base)}` : `the median of ${base.sales === 1 ? "the 1 similar-size sale" : `the ${base.sales} similar-size sales`}${base.confirmed ? `, ${baseText(base)}` : ""}`}, by floor area to the power of ${money.elasticity}. ${base.unsized ? "Your own price has no floor area recorded: add it on the Sales step to compare from it instead. " : ""}The feasibility keeps your own price unless you choose another.`
      : priced
        ? `Prices aren't scaled: ${noBase}.`
        : "There's no sale price to scale from.",
    assumptions: [
      "Each option is built to the largest floor area allowed, over two storeys.",
      site.lots ? `Lots of ${n2(site.lots[0])} and ${n2(site.lots[1])} m².` : "Two equal lots.",
      `Contributions of $${c.fixed.toLocaleString("en-AU")} for the additional dwelling${levy ? `, plus a levy for every option: ${levyText(levy)}` : ""}${c.confirmed ? "" : " (unconfirmed)"}.${levy ? "" : " None for a single house: its s7.12 levy isn't known."}`,
      "Wall height, setbacks and parking layout aren't tested.",
    ],
  };
}
