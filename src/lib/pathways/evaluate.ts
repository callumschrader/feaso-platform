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
import { chargedPack, leviedOn, type Charged } from "../rules/contributions.ts";
import { dayText, leviesExpired, packSource, ruleConfirmed, sydneyDay } from "../rules/label.ts";
import { majorRoadAt, type MajorRoad } from "../rules/major-roads.ts";
import { packById } from "../rules/packs.ts";
import { rulesDay } from "../rules/lodgement.ts";
import { inForce, routeRules, ruleApplies } from "../rules/resolve.ts";
import { applyCertificate, FLOOD_STANDARDS, floodTest } from "./cdc.ts";
import type { EnvelopeRole, PackControl, PathwayId, RouteId, RouteProgramme, Rule, RulePack } from "../rules/types.ts";
import { levyText, ruleText, valueOf, type RuleContext } from "../rules/value.ts";
import { bindingTests, judge, stateOf } from "./judge.ts";
import { chapterExclusions, chapterTest, onLand, permissionOf, type PermissionAnswer } from "./permission.ts";
import { baseText, scaledPrice, type PriceBase } from "./price.ts";
import { BUILD_WIDTH, BUILD_WIDTH_ID, buildWidthTest, TOO_NARROW } from "./build-width.ts";
import { heldBack, heldFix, heldText } from "./held.ts";
import { closeCalls, rankOptions, unlocks } from "./rank.ts";
import { atOrBelow, patternStats, reliesOnOutliers } from "./street-pattern.ts";
import type { Fact, LmrAnswer, OptionMoney, OptionControlKey, OptionRules, OptionState, PatternBasis, PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite, PathwayTest } from "./types.ts";

export { onLand };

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

/** A rule some kinds of lot fail outright (s 169: no battle-axe lots). */
function siteTypeTest(rule: Rule, site: PathwaySite, confirmed: boolean): PathwayTest {
  const fails = site.siteType !== null && rule.notSiteType!.includes(site.siteType);
  return { id: rule.id, label: rule.label, measure: "land", kind: rule.kind, result: fails ? "fail" : site.siteType === null || !confirmed ? "unconfirmed" : "pass", detail: fails ? "No road frontage" : site.siteType === null ? "Not known: look up planning again" : "Fronts a road", margin: null, clause: `${rule.instrument} ${rule.clause}`, note: rule.note ?? null };
}

/** The width at the building line: the measurement nearest the route's front setback. */
function widthAt(site: PathwaySite, setback: number): Fact {
  const near = site.widths.filter((x) => x.widthM !== null).sort((a, b) => Math.abs(a.setbackM - setback) - Math.abs(b.setbackM - setback))[0];
  return { value: near?.widthM ?? null, confirmed: site.widthConfirmed };
}

type Prepared = { /** The day whose rules apply: the application's, else today. */ day: string; pack: RulePack; from: RulePack; rules: Rule[]; programme: RouteProgramme | null; twoStep: boolean; ctx: RuleContext; lots: readonly [number, number] | null; /** Whether cl 4.1A's exception can be used here; null where the land isn't in its area. */ exception: "open" | "unknown" | null; major: MajorRoad | null };

const envelopeRule = (rules: readonly Rule[], role: EnvelopeRole) => rules.find((r) => r.envelope === role);

/** The route's rules at this site, from the council's pack or the state's. */
function prepare(site: PathwaySite, pack: RulePack, pathway: PathwayId, route: RouteId, today: string): Prepared | null {
  const day = rulesDay(site.lodgement, route, today);
  const j = site.jurisdiction;
  const def = pack.pathways[pathway]?.routes[route];
  if (!j.pack || !def) return null;
  const from = def.ref ? packById(def.ref) : pack;
  if (!from) return null;
  const stateRoute = def.ref ? from.pathways[pathway]?.routes[route] : undefined;
  let rules = routeRules(from, def.rules ?? stateRoute?.rules ?? [], j, day).filter((r) => ruleApplies(r, j, site.form));
  // The narrower width applies only where parking can come from another road, and then replaces the usual one.
  const rear = rules.find((r) => r.when?.siteType && site.siteType !== null && r.when.siteType.includes(site.siteType));
  rules = rules.filter((r) => (r.when?.siteType ? r === rear : !(rear && r.measure === rear.measure)));
  const a = site.area.value;
  const council: Partial<Record<PackControl, number | null>> = {};
  for (const id of pack.pathways.dual_occ_torrens?.routes.DA?.rules ?? []) {
    const r = pack.rules.find((x) => x.id === id)!;
    if (r.control && council[r.control] === undefined && inForce(r, day) && ruleApplies(r, j, site.form)) council[r.control] = valueOf(r, { siteArea: a, lotSizeMap: site.lotSizeMap });
  }
  const frontage = site.frontage.value;
  const width = widthAt(site, BUILDING_LINE_M).value ?? frontage;
  const lots = site.lots ?? (a !== null ? ([a / 2, a / 2] as const) : null);
  const excepted = lotException(rules, from, site, lots);
  rules = excepted.rules;
  return {
    exception: excepted.exception,
    day,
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
      width,
      frontParking: !rear,
      council,
    },
    // The council's DCP sets it, so it doesn't reach the state's codes.
    major: from === pack ? majorRoadAt(pack, site.roads) : null,
    lots,
  };
}

/**
 * The Lot Size Map's minimum, or a clause's exception to it (Inner West LEP
 * 2022 cl 4.1A(2), "Area 1"). Lots that meet the map's own minimum don't need
 * the exception, and a heritage item or conservation area can't use it.
 */
function lotException(rules: Rule[], from: RulePack, site: PathwaySite, lots: readonly [number, number] | null): { rules: Rule[]; exception: Prepared["exception"] } {
  const own = rules.filter((r) => r.when?.lotSizeMapArea && r.mustMeet);
  if (!own.length) return { rules, exception: null };
  const map = from.rules.find((r) => r.mustMeet && r.value.type === "from" && r.value.from === "lot_size_map");
  const heritage = site.land.heritage?.status;
  const meetsMap = site.lotSizeMap !== null && lots !== null && Math.min(...lots) >= site.lotSizeMap - 1e-9;
  if (map && (meetsMap || heritage === "found")) return { rules: [...rules.filter((r) => !own.includes(r)), map], exception: null };
  return { rules, exception: heritage === "not found" ? "open" : "unknown" };
}

/** Below an LEP lot minimum: No-go, with what it would take. */
const CL_4_6 = "Below the LEP's minimum, so No-go: it would need a clause 4.6 variation.";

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
  // Detached dwellings lose the space between them: less at ground level, where the code says so.
  const between = of(envelopeRule(p.rules, "separation")) ?? 0;
  const ground = of(envelopeRule(p.rules, "separation_ground")) ?? between;
  const open = area - Math.max(0, of(p.rules.find((r) => r.id === "landscaped_min")) ?? 0);
  return sum([ground, between].map((gap) => Math.min(Math.max(0, width - 2 * side - gap) * Math.max(0, depth), open)));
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
    case "dwelling_width": {
      // Each dwelling from the centre of the shared wall, or of its own outside walls (cl 3B.13(5)), its car space included.
      const w = width();
      if (w.value === null || site.form === null) return { value: null, confirmed: false };
      const of = (role: EnvelopeRole) => { const r = envelopeRule(p.rules, role); return r ? valueOf(r, p.ctx) : null; };
      const gap = site.form === "detached" ? (of("separation_ground") ?? of("separation") ?? 0) : 0;
      return { value: Math.round(((w.value - 2 * (of("side") ?? 0) - gap) / 2) * 100) / 100, confirmed: w.confirmed };
    }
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
  if (rule.streetOnly) return streetTest(rule, base, measured(rule, p, site, gfa), site);
  if (rule.measure === "dwelling_width" && site.form === null) return { ...base, result: "unconfirmed", detail: "Depends on the layout: no dwelling may be behind another (cl 3B.13(2))", margin: null };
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
    // No minimum doesn't mean the lots are settled, unless another rule gives them a figure.
    if (noLotFigure(p, site)) return { ...base, result: "unconfirmed", detail: "Not on the Lot Size Map, so the LEP sets no minimum: decided on merit", margin: null };
    if (site.lotSizeMapState === "none") return { ...base, result: conf.ok ? "pass" : "unconfirmed", detail: "Not on the Lot Size Map, so no LEP minimum", margin: null };
    return { ...base, result: "unconfirmed", detail: "Couldn't check the Lot Size Map", margin: null };
  }
  if (v.type === "from" && v.from.startsWith("council:") && p.ctx.council?.[v.from.slice("council:".length) as PackControl] == null) {
    // No council minimum has been captured: the code's own applies, unconfirmed.
    limit = limit ?? v.atLeast ?? null;
    conf = { ok: false, note: "No council minimum for a dual occupancy has been captured, so only the code's own is tested." };
  }
  if (limit === null) return { ...base, result: "unconfirmed", detail: ruleText(rule), margin: null };
  if (rule.meritUnder !== undefined) return openSpaceTest(rule, base, p, site, gfa, conf.ok, packSource(p.from, rule));
  if (rule.when?.lotSizeMapArea && p.exception === "unknown") conf = { ok: false, note: "Only if the land isn't a heritage item or in a conservation area, and the heritage map wasn't read." };
  const actual = measured(rule, p, site, gfa);
  const r = judge({ actual: actual.value, limit, bound, kind: rule.kind, ruleConfirmed: conf.ok, actualConfirmed: actual.confirmed, pattern, noVariation: rule.noVariation || rule.mustMeet });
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
  if (rule.mustMeet && r.result === "fail") {
    const map = rule.when?.lotSizeMapArea && site.lotSizeMap !== null ? ` Without this exception the map's ${n2(site.lotSizeMap)} m² applies.` : "";
    note = [CL_4_6 + map, note].filter(Boolean).join(" ");
  }
  return { ...base, ...r, detail, note, limit, actual: actual.value, actualConfirmed: actual.confirmed, ruleConfirmed: ruleOk && !pattern, source: packSource(p.from, rule), ...(basis ? { pattern: basis } : {}) };
}

/**
 * Private open space set by the width of each new lot (Inner West DCP 2026
 * Table 3.1.2): each lot against its own figure, the worse one shown. A lot
 * narrower than `meritUnder` is for a merit assessment, never a pass. Without proposed lots, each is
 * half the site: the frontage or the width at the building line, whichever asks for more.
 */
function openSpaceTest(rule: Rule, base: Pick<PathwayTest, "id" | "label" | "measure" | "kind" | "clause" | "note">, p: Prepared, site: PathwaySite, gfa: readonly number[], ruleOk: boolean, source: string): PathwayTest {
  const building = widthAt(site, BUILDING_LINE_M).value;
  const frontage = site.frontage.value;
  const half = frontage === null ? null : Math.max(frontage, building ?? frontage) / 2;
  // The wider measurement sets the figure, and the narrower one says whether the lot is narrow.
  const widths = site.lotFrontages ?? (half === null ? null : [half, half]);
  if (!widths || !p.lots || !gfa.length) return { ...base, result: "unconfirmed", detail: ruleText(rule), margin: null };
  const confirmed = site.lotFrontages ? (site.lotsConfirmed ?? false) : site.area.confirmed && site.frontage.confirmed;
  const each = p.lots.map((lot, i) => {
    const actual = lot - (gfa[i] ?? gfa[0]) / STOREYS;
    const limit = valueOf(rule, { ...p.ctx, lotWidth: widths[i] })!;
    return { width: widths[i], actual, limit, ...judge({ actual, limit, bound: "min", kind: rule.kind, ruleConfirmed: ruleOk, actualConfirmed: confirmed }) };
  });
  const worst = each.reduce((a, b) => (b.margin! < a.margin! ? b : a));
  const narrow = Math.min(...widths, ...(site.lotFrontages || building === null ? [] : [building / 2]), ...(site.lotFrontages || frontage === null ? [] : [frontage / 2]));
  const merit = narrow < rule.meritUnder! - 1e-9;
  return {
    ...base,
    result: merit && worst.result === "pass" ? "unconfirmed" : worst.result,
    margin: worst.margin,
    detail: `${n2(worst.actual)} / ${n2(worst.limit)}${unitText(rule.unit)} (${pctText(worst.margin!)})${merit ? "" : `, lot ${n2(worst.width)} m wide`}`,
    note: merit ? `Merit assessment: a new lot would be ${n2(narrow)} m wide, under ${rule.meritUnder} m. ${base.note ?? ""}`.trim() : base.note,
    limit: worst.limit,
    actual: worst.actual,
    actualConfirmed: confirmed,
    ruleConfirmed: ruleOk,
    source,
  };
}

/** The pathways that end in two separate Torrens lots. */
const TORRENS: readonly PathwayId[] = ["dual_occ_torrens", "semi_torrens"];
const mapLot = (r: Rule) => r.measure === "lot" && r.value.type === "from" && r.value.from === "lot_size_map";
/** A DA lodged before the pack's street rules began: it keeps how its lots were judged then. */
const beforeStreetRules = (p: Prepared): boolean => p.from.rules.some((r) => r.streetOnly && !inForce(r, p.day));
/** No rule here gives the new lots a figure to meet when the Lot Size Map sets none. */
const noLotFigure = (p: Prepared, site: PathwaySite): boolean => !beforeStreetRules(p) && site.lotSizeMapState === "none" && p.rules.some(mapLot) && !p.rules.some((r) => r.measure === "lot" && !mapLot(r) && !r.streetOnly);

const SURVEY = "save a street lot survey on Prior to offer";
const EVIDENCE = "record evidence for the lots on the Pathway step (pre-DA advice, a planner's advice or comparable approved lots)";

/**
 * What about the new Torrens lots is still open, and what would settle it: the
 * option isn't ranked until then (owner, 2 Jan 2027). A figure that's tested
 * settles it either way. Evidence settles the rest, but never an unread map.
 */
function lotsOpen(p: Prepared, site: PathwaySite, pathway: PathwayId, tests: readonly PathwayTest[]): PathwayOption["lotsOpen"] | null {
  if (!TORRENS.includes(pathway)) return null;
  const unread = site.lotSizeMapState === "unknown" && site.lotSizeMap === null && p.rules.some((r) => mapLot(r) || (r.value.type === "from" && r.value.from === "council:minSub" && p.ctx.council?.minSub == null));
  if (unread) return { why: "the Lot Size Map couldn't be read", fix: "look up planning again" };
  if (site.lotEvidence) return null;
  const street = p.rules.filter((r) => r.streetOnly);
  const open = street.map((r) => tests.find((t) => t.id === r.id)).filter((t) => t?.result === "unconfirmed");
  if (street.length) return open.length ? { why: open.map((t) => `${t!.label.charAt(0).toLowerCase()}${t!.label.slice(1)}`).join(" and "), fix: `${site.streetLots?.length ? "" : `${SURVEY}, or `}${EVIDENCE}` } : null;
  return noLotFigure(p, site) ? { why: "the LEP sets no minimum lot size here", fix: EVIDENCE } : null;
}

/**
 * A DCP with no figure for lots, only the street's character, on merit (Inner
 * West DCP 2026 s 2.2). Compared with the surveyed lots: at worst Unconfirmed,
 * so it can hold an option at Marginal and never rules one out. It sets no
 * control (no `limit`), since the DCP gives no number.
 */
function streetTest(rule: Rule, base: Pick<PathwayTest, "id" | "label" | "measure" | "kind" | "clause" | "note">, actual: Fact, site: PathwaySite): PathwayTest {
  const key = rule.measure === "lot" ? "area" : "frontage";
  const lots = (site.streetLots ?? []).flatMap((l) => (typeof l[key] === "number" && l[key]! > 0 ? [l[key]!] : []));
  if (!lots.length) return { ...base, result: "unconfirmed", detail: "No street lot survey yet: survey the street on Prior to offer", margin: null };
  const basis = patternBasis(site, lots, actual.value);
  const min = basis.min!;
  const label = `${rule.label} (smallest of ${lots.length} lots ${site.streetSurvey?.street ? `in ${streetName(site.streetSurvey.street)}` : "in the street"})`;
  if (actual.value === null) return { ...base, label, result: "unconfirmed", detail: `Not known / ${n2(min)} ${rule.unit}`, margin: null, pattern: basis };
  const margin = (actual.value - min) / min;
  const note = basis.reliesOnOutliers ? `Only ${basis.atOrBelow} of ${basis.count} surveyed lots are this small or smaller, so the lot relies on outliers. ${base.note ?? ""}`.trim() : base.note;
  return { ...base, label, note, result: margin >= -1e-9 && !basis.reliesOnOutliers && actual.confirmed ? "pass" : "unconfirmed", detail: `${n2(actual.value)} / ${n2(min)} ${rule.unit} (${pctText(margin)})`, margin, pattern: basis };
}

/** Whether the pathway is allowed in the zone (permission.ts). */
function permissionTest(answer: PermissionAnswer | null): PathwayTest | null {
  if (!answer) return null;
  return { id: "permission", label: "Permitted in the zone", measure: "permission", kind: null, margin: null, clause: answer.clause, note: answer.note, result: answer.result, detail: answer.detail };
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
export function contributionsOf(pack: RulePack, cost: number | null = null, extra = 1): { total: number; fixed: number; levy: { percent: number; amount: number; cost: number } | null; confirmed: boolean } {
  const { rows, dearerOf, total, fixed, levy } = leviedOn(pack, cost, extra);
  const used = rows.filter((c) => c.perAdditionalDwelling !== null || c.percentOfCost);
  return { total, fixed, levy, confirmed: used.length > 0 && !dearerOf.length && !leviesExpired(pack) && used.every((c) => c.status === "Confirmed") };
}

/** The contributions in words, for the evaluation's assumptions. */
function contributionsText(pack: RulePack, charged: Charged | undefined): string {
  if (charged?.elsewhere) return "The council's own contributions are left out: this land is under a plan these rules don't hold, so its amount isn't known. Enter it by hand.";
  const c = contributionsOf(pack);
  const { dearerOf } = leviedOn(pack, null);
  if (dearerOf.length) return `Contributions: the dearer of ${dearerOf.join(" and ")}, until someone checks which applies (unconfirmed).`;
  const levy = pack.contributions.find((x) => x.percentOfCost)?.percentOfCost;
  const plan = charged?.areas.length === 1 ? ` (${charged.areas[0]})` : "";
  return `Contributions${plan} of $${c.fixed.toLocaleString("en-AU")} for the additional dwelling${levy ? `, plus a levy for every option: ${levyText(levy)}` : ""}${c.confirmed ? "" : " (unconfirmed)"}.${levy ? "" : " None for a single house: its s7.12 levy isn't known."}`;
}

/**
 * The planning controls an option is tested on, for adopting it (P4). Where
 * two rules share a measurement the stricter wins; the whole frontage comes
 * before each lot's share of it.
 */
function rulesOf(p: Prepared, site: PathwaySite, pathway: PathwayId, tests: readonly PathwayTest[], y: Yield, perm: PermissionAnswer | null, today: string): OptionRules {
  const out: OptionRules = { controls: {}, frontageBasis: null, setbackM: null, permission: null, floorFormula: null };
  if (perm?.value === "Permitted") out.permission = { value: "Permitted", source: perm.source, confirmed: perm.confirmed };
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
  // No lot figure to test the feasibility on: its lot size stays "not known", so its verdict is Marginal at best.
  if (!out.controls.minSub && noLotFigure(p, site)) out.lotsOnMerit = true;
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
  const p = prepare(site, pack, pathway, route, today);
  if (!p) return null;
  const y = yieldOf(p, site, pathway, today);
  const { fromMap } = site.jurisdiction as Extract<PathwaySite["jurisdiction"], { fromMap: boolean }>;
  const answer = permissionOf({ ...site, pack, fromMap }, pathway, today);
  const perm = route === "LMR" ? null : permissionTest(answer);
  const gate = route === "LMR" ? lmrTest(site) : null;
  const tests: PathwayTest[] = [gate, perm].filter((t) => t !== null);
  for (const rule of p.rules) {
    if (rule.certify === "flood") {
      const ok = ruleConfirmed(p.from, rule, today);
      tests.push(floodTest(landTest({ ...rule, excludes: [{ layer: "flood" }], effect: "check" }, site, ok), site, ok));
      continue;
    }
    if (rule.chapter) tests.push(chapterTest(rule, site, ruleConfirmed(p.from, rule, today)));
    else if (rule.notSiteType) tests.push(siteTypeTest(rule, site, ruleConfirmed(p.from, rule, today)));
    else if (rule.excludes) tests.push(landTest(rule, site, ruleConfirmed(p.from, rule, today)));
    else if (rule.measure && rule.measure !== "gfa") tests.push(testRule(rule, p, site, y.gfa, today));
  }
  if (TORRENS.includes(pathway)) {
    const half = (f: Fact): Fact => ({ value: f.value === null ? null : f.value / 2, confirmed: f.confirmed });
    tests.push(buildWidthTest(site.lotFrontages ? [{ value: Math.min(...site.lotFrontages), confirmed: site.lotsConfirmed ?? false }] : [half(site.frontage), half(widthAt(site, BUILDING_LINE_M))], site.widthProblem ?? null));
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

  // Evidence lets the option be ranked; the tests it answers stay unconfirmed, so it's Marginal.
  if (site.lotEvidence && TORRENS.includes(pathway)) for (const t of tests) if (t.result === "unconfirmed" && p.rules.some((r) => r.id === t.id && (r.streetOnly || (mapLot(r) && site.lotSizeMapState === "none")))) t.note = [`Evidence: ${site.lotEvidence}`, t.note].filter(Boolean).join(" ");

  // What a variation certificate does to a complying development miss, once every test is in.
  const varied = applyCertificate(tests, p.rules, p.from.variations, site, p.day);
  tests.splice(0, tests.length, ...varied.tests);

  const planning = stateOf(tests);
  const state: OptionState = gate?.result === "fail" ? "not-available" : planning !== "no-go" && gate && (site.lmr === "check" || site.lmr === "unread") ? "not-checked" : planning;
  const open = state === "go" || state === "marginal" ? lotsOpen(p, site, pathway, tests) : null;
  const width = (state === "go" || state === "marginal") && TORRENS.includes(pathway) ? site.widthProblem : undefined;
  const variation = (state === "marginal" || state === "not-checked") && tests.some((t) => t.result === "variation");
  const g = p.programme;
  // A single house adds no dwelling, so it pays only a levy on its cost.
  const c = contributionsOf(pack, money.core && y.gfa.length ? levyCost(builtCore(money.core, y.gfa)) : null, pathway === "kdr" ? 0 : 1);
  const viaSepp = !!perm && answer?.via === "sepp";
  const chapter = p.rules.find((r) => r.chapter);
  const unchecked = site.permission?.confirmed ? [] : viaSepp ? answer!.unchecked : chapter ? chapterExclusions(chapter, site).unchecked : [];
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
      approve: ((variation ? g?.approveWithVariation : undefined) ?? g?.approve ?? money.core?.mApprove ?? 0) + (state === "needs-certificate" ? (p.from.variations?.months ?? 0) : 0),
      subdivision: p.twoStep && pathway === "dual_occ_torrens" ? (g?.subdivision ?? 0) : 0,
    },
    contributions: c.total,
    ...(c.levy ? { levy: c.levy } : {}),
    ...(varied.certificate ? { certificate: varied.certificate } : {}),
    ...(open ? { lotsOpen: open } : {}),
    ...(width ? { widthOpen: width } : {}),
    checks: [
      ...(varied.certificate?.status === "needed" ? [`That the council grants a variation certificate (${varied.certificate.clauses}), which it can refuse with no appeal`] : []),
      ...varied.conditions,
      ...(tests.some((t) => t.id === "flood_certified" && t.result !== "fail") && (site.land.flood?.status === "found" || site.floodCertification) ? [FLOOD_STANDARDS] : []),
      ...(p.major ? [p.major.text] : []),
      // The CDC pack's land no map shows (easements, contamination).
      ...p.rules.filter((r) => r.toCheck || r.id === "excluded_unmapped").map(ruleText),
      ...unchecked.map((u) => `Housing SEPP ${u.clause}, ${u.text}: ${u.why}`),
      ...(viaSepp || p.rules.some((r) => r.excludes || r.chapter) ? [S10_7] : []),
      ...(p.rules.some((r) => r.when?.siteType) ? ["That all parking comes from the rear or side road, which the narrower width needs"] : []),
    ],
    rankable: TORRENS.includes(pathway),
    rules: rulesOf(p, site, pathway, tests, y, answer, today),
  };
  // Two dwellings on one title can't be priced from single-dwelling sales.
  return { ...draft, money: pathway === "dual_occ" || state === "not-available" ? null : moneyOf(draft, money) };
}

/** The only thing about the price that stops a ranking: a missing floor area never does (owner, 27 Dec 2026). */
export const NO_PRICE = "add a sale price";

export const NONE_PASSES = "no two-dwelling option passes the planning tests";

/** Every option side by side on separate lots fails the app's own practical width, in words; null otherwise. */
export function tooNarrow(options: readonly PathwayOption[]): string | null {
  const split = options.filter((o) => o.rankable && o.state !== "not-available");
  const fails = split.map((o) => o.tests.find((t) => t.id === BUILD_WIDTH_ID && t.result === "fail"));
  return split.length && fails.every(Boolean) ? `${TOO_NARROW}: each new lot would be ${n2(fails[0]!.actual!)} m wide, and the app needs at least ${BUILD_WIDTH.min} m (an app rule, not a planning control)` : null;
}

/** Where the compared prices scale from, in words. */
function basisText(b: PriceBase): string {
  if (b.from === "typed") return `your price, ${baseText(b)}${b.unsized ? " (the product's floor area, unconfirmed: accept or change it beside the price)" : ""}`;
  const figures = b.confirmed ? `, ${baseText(b)}` : "";
  if (b.far) return `the median of ${b.sales === 1 ? "the 1 sale" : `the ${b.sales} sales`} with a floor area${figures} (none is within 25% of the product's size, so treat it as rough)`;
  if (b.unsized) return `the median of ${b.sales === 1 ? "the 1 sale" : `the ${b.sales} sales`} at the product's floor area, ${Math.round(b.gfa)} m² (unconfirmed: no sale has one recorded)`;
  return `the median of ${b.sales === 1 ? "the 1 similar-size sale" : `the ${b.sales} similar-size sales`}${figures}`;
}

export function evaluatePathways(site: PathwaySite, money: PathwayMoney, today: string = sydneyDay(new Date())): PathwayEvaluation {
  const j = site.jurisdiction;
  if (!j.pack) return { state: "no-pack", reason: j.reason };
  const pack = chargedPack(j.pack, site.charged);
  if (!pack.applies!.zones.includes(site.zone)) return { state: "no-pack", reason: `The ${pack.name} rule pack covers ${pack.applies!.zones.join(", ")} only.` };
  const { base } = money;
  const options = OPTIONS.flatMap(([pathway, route]) => evaluateOption(site, pack, pathway, route, money, today) ?? []);
  const ranking = rankOptions(options);
  const first = options.find((o) => o.key === ranking[0]) ?? null;
  // The option worth the most isn't settled: nothing is recommended, and the next isn't promoted.
  const held = heldBack(options, first);
  const best = held ? null : first;
  const passes = options.some((o) => o.rankable && (o.state === "go" || o.state === "marginal"));
  return {
    state: "evaluated",
    options,
    ranking,
    recommended: best?.key ?? null,
    close: best ? closeCalls(options, ranking) : [],
    unlocks: unlocks(options, best),
    unranked: best ? null : held ? `${held.label} is worth the most, but ${heldText(held)}. To resolve it: ${heldFix(held)}` : !passes ? (tooNarrow(options) ?? NONE_PASSES) : site.area.value === null ? "add the site area" : !money.core ? "complete the cost and finance inputs" : !base ? NO_PRICE : "no option has a residual land value",
    ...(best && money.provisional ? { provisional: true as const } : {}),
    priceBasis: base
      ? `Assumed, for comparison only: prices scale from ${basisText(base)}, by floor area to the power of ${money.elasticity}. The feasibility keeps your own price unless you choose another.`
      : "There's no sale price to scale from.",
    assumptions: [
      "Each option is built to the largest floor area allowed, over two storeys.",
      site.lots ? `Lots of ${n2(site.lots[0])} and ${n2(site.lots[1])} m².` : "Two equal lots.",
      ...(site.lodgement?.planned && site.lodgement.date >= today ? [`Planned, not lodged: a ${site.lodgement.application} on ${dayText(site.lodgement.date)}. Its options use the rules expected on that day.`] : []),
      contributionsText(pack, site.charged),
      "Wall height, setbacks and parking layout aren't tested.",
    ],
  };
}
