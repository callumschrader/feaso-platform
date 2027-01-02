/**
 * What the planning lookup panel shows (Phase 5a), read from a stored run.
 * The run's content came from outside services, so every field is checked
 * and only http(s) links are kept. The rows are rebuilt from the stored raw
 * lookup with mapFindings, so every run, old or new, uses the same three
 * states. Pure, tested.
 */
import type { BoundaryAnalysis, Frontage, SiteType } from "../planning/boundaries.ts";
import { mapFindings, type Finding } from "../planning/findings.ts";
import type { LmrScreen } from "../planning/lmr.ts";
import { interpret, type LayerResult } from "../planning/interpret.ts";
import { LAYERS } from "../planning/layers.ts";
import { dayText, leviesExpired, packExpired, ruleConfirmed, sydneyDay } from "../rules/label.ts";
import { packById } from "../rules/packs.ts";
import { packsOf } from "../rules/versions.ts";
import type { PathwayId, RouteId, Rule, RulePack } from "../rules/types.ts";
import { majorRoadAt, siteRoads, type SiteRoads } from "../rules/major-roads.ts";
import { levyText, ruleText, valueOf } from "../rules/value.ts";
import { routeRules, ruleApplies, type Form, type Jurisdiction } from "../rules/resolve.ts";
import { chargedPack, type PlanView } from "../rules/contributions.ts";
import { rulesDay } from "../rules/lodgement.ts";
import { readLodgement } from "./approvals.ts";
import { sitePlan } from "./contributions-plan.ts";
import { devTypeOf, productFromJson } from "./dev-types.ts";
import { safeUrl } from "./format.ts";
import { formOf, jurisdictionOf, zoneCode } from "./pack-proposals.ts";
import { readProposals, type Proposal } from "./proposals.ts";
import type { Json, PlanningRunRow, SiteBundle } from "./types.ts";

export type OnSite = "filled" | "same" | "pending" | "accepted" | "rejected" | "outranked" | "pack";

export const ON_SITE_TEXT: Record<OnSite, string> = {
  filled: "Filled in on the site (unconfirmed)",
  same: "Matches the site",
  pending: "Differs from the site: see Differences to review",
  accepted: "Accepted (unconfirmed)",
  rejected: "Rejected: the site's value kept",
  outranked: "Differs, but the site's value comes from a deposited plan, survey or a confirmed answer: kept",
  pack: "Set by the council rule pack, not this map",
};

/** One rule as shown on the Research page. */
export type PackRuleRow = { id: string; label: string; text: string; clause: string; checked: string; confirmed: boolean; note: string | null; url?: string | null; /** The rule worked out for this site (FSR) or product (parking). */ here: string | null };
export type PackGroup = { title: string; rows: PackRuleRow[]; /** Shown open. */ open?: boolean };
export type PackView =
  | { name: null; reason: string }
  | { name: string; id: string; version: number; checked: string; areas: string | null; note: string | null; recheck: string | null; gaps: string[]; groups: PackGroup[]; fsr: FsrOption[] };

/** What one pathway's FSR allows at the site. */
export type FsrOption = {
  pathway: "dual_occ_torrens" | "semi_torrens";
  label: string;
  fsr: number;
  /** Floor area over the whole site (both lots), m². */
  gfa: number;
  clause: string;
  confirmed: boolean;
};
export const fsrText = (o: FsrOption): string => `${o.fsr}:1 · ~${m2(o.gfa)}${o.confirmed ? "" : " (unconfirmed)"}`;

/** The site's area, for working rules out: the site's own (a deposited plan outranks the cadastre), else the cadastre's. */
export type SiteArea = { m2: number | null; confirmed: boolean };
export const siteAreaOf = (s: Pick<SiteBundle["site"], "site_area_m2" | "site_area_accepted">): SiteArea => ({ m2: s.site_area_m2, confirmed: s.site_area_m2 !== null && s.site_area_accepted !== false });

/** Bedrooms in each dwelling of a duplex product, for its parking rate; null for townhouses, whose rate isn't in the packs. */
export function duplexBeds(bundle: Pick<SiteBundle, "scenario">): number | null {
  if (devTypeOf(bundle) !== "duplex") return null;
  const beds = Number(productFromJson(bundle.scenario?.product, "duplex").stored.beds);
  return Number.isInteger(beds) && beds > 0 ? beds : null;
}

/** What else the rules are worked out on: the product's form (undefined: not known here, so every form's rules count) and the site's frontage and streets. */
export type RuleSite = { form?: Form; frontage?: number | null; roads?: SiteRoads | null; /** For the person's answer about the contributions plan (D5d). */ facts?: Json; plan?: PlanView | null };
export const ruleSiteOf = (bundle: Pick<SiteBundle, "site" | "scenario">): RuleSite =>
  devTypeOf(bundle) === "duplex" ? { form: formOf(productFromJson(bundle.scenario?.product, "duplex").stored.type), frontage: bundle.site.frontage_m, facts: bundle.site.facts } : {};

const m2 = (n: number, dp = 0) => `${n.toLocaleString("en-AU", { maximumFractionDigits: dp })} m²`;

/**
 * An FSR rule worked out for the site. A dual occupancy's is for the whole
 * site; a semi-detached pair's is for each Torrens lot (Inner West cl
 * 4.5(3)(a)), assuming two equal lots until lots can be entered.
 */
function fsrHere(rule: Rule, pathway: PathwayId, area: SiteArea, fsrMap: number | null): { text: string; fsr: number } | null {
  if (rule.unit !== ":1" || area.m2 === null) return null;
  const perLot = pathway === "semi_torrens";
  const lot = area.m2 / 2;
  const fsr = valueOf(rule, { siteArea: area.m2, lotArea: perLot ? lot : null, fsrMap });
  if (fsr === null) return null;
  const total = `${fsr}:1, about ${m2(area.m2 * fsr)} in total`;
  const on = perLot ? `per lot (2 equal lots of ${m2(lot, 2)})` : `whole site (${m2(area.m2, 2)})`;
  return { text: `This site, ${on}: ${total}${area.confirmed ? "" : ". Site area not confirmed"}`, fsr };
}

/** A setback worked out for the site; the deeper front setback where it fronts a major road. */
function setbackHere(rule: Rule, pack: RulePack, area: SiteArea, at: RuleSite): string | null {
  if (!rule.envelope) return null;
  const major = rule.envelope === "front" ? majorRoadAt(pack, at.roads) : null;
  if (major) return `This site: ${major.text}`;
  const w = at.frontage;
  if (!w || rule.value.type === "number") return null;
  const v = valueOf(rule, { frontage: w, lotWidth: w / 2, depth: area.m2 ? area.m2 / w : null });
  if (v === null) return null;
  const wall = rule.value.type === "by_height" ? ` with a ${rule.value.height} m wall` : "";
  return `This site: ${v.toLocaleString("en-AU", { maximumFractionDigits: 2 })} m${wall} (${w} m frontage)`;
}

const PATHWAY_TEXT: Record<PathwayId, string> = {
  kdr: "Single dwelling (knockdown rebuild)",
  dual_occ: "Dual occupancy",
  dual_occ_torrens: "Dual occupancy + Torrens",
  semi_torrens: "Semi-detached (Torrens)",
};
const ROUTE_TEXT: Record<RouteId, string> = { DA: "development application", CDC: "complying development", LMR: "low and mid-rise housing area" };

/** The rules that could apply at the site, by pathway. VERIFY and out-of-date rules show as unconfirmed, never hidden. */
export function packView(j: Jurisdiction, today: string, area: SiteArea = { m2: null, confirmed: false }, fsrMap: number | null = null, beds: number | null = null, at: RuleSite = {}): PackView {
  if (!j.pack) return { name: null, reason: j.reason };
  const { pack } = j;
  // The rules for the site's own application, once one is lodged or planned; today's otherwise.
  const lodgement = readLodgement({ site: { facts: at.facts ?? {} } });
  const row = (p: RulePack, r: Rule, pid: PathwayId): PackRuleRow => ({ here: p.kind === "council" ? (fsrHere(r, pid, area, fsrMap)?.text ?? setbackHere(r, p, area, at)) : null, id: `${p.id}:${r.id}`, label: r.label, text: ruleText(r), clause: `${r.instrument} ${r.clause}`, checked: dayText(r.checked), confirmed: (p.kind === "state" || j.fromMap) && ruleConfirmed(p, r, today), note: r.note ?? null });
  const groups: PackGroup[] = [];
  // Parking and landscaping are the same for every pathway, so they're listed once.
  const topicIds = new Set(Object.values(pack.pathways).flatMap((p) => p.routes.DA?.rules ?? []));
  const building = pack.rules.filter((r) => r.topic === "building" && topicIds.has(r.id));
  const topics = pack.rules.filter((r) => r.topic && r.topic !== "building" && r.topic !== "land" && topicIds.has(r.id));
  if (topics.length) {
    const spaces = (r: Rule) => (r.value.type === "bands" && r.value.basis === "bedrooms" ? valueOf(r, { bedrooms: beds }) : null);
    const rows = topics.map((r) => {
      const n = spaces(r);
      return { ...row(pack, r, "dual_occ"), here: n === null ? null : `This product, ${beds} bedrooms each: ${n} ${n === 1 ? "space" : "spaces"} per dwelling` };
    });
    groups.push({ title: "Parking and landscaping (DCP, information only)", rows, open: true });
  }
  if (building.length) groups.push({ title: "Building form (DCP, information only)", rows: building.map((r) => row(pack, r, "dual_occ")) });
  const land = pack.rules.filter((r) => r.topic === "land" && topicIds.has(r.id));
  if (land.length) groups.push({ title: "Land and subdivision (information only)", rows: land.map((r) => row(pack, r, "dual_occ")) });
  for (const pid of ["dual_occ_torrens", "semi_torrens"] as const) {
    const pathway = pack.pathways[pid];
    for (const [route, def] of Object.entries(pathway?.routes ?? {}) as [RouteId, NonNullable<RulePack["pathways"][PathwayId]>["routes"][RouteId]][]) {
      const from = def?.ref ? packById(def.ref) : pack;
      const ids = def?.rules ?? from?.pathways[pid]?.routes[route]?.rules ?? [];
      if (!from) continue;
      const rows = routeRules(from, ids, j, rulesDay(lodgement, route, today)).filter((r) => !r.topic).map((r) => row(from, r, pid));
      for (const form of ["detached", "attached"] as const) {
        const p = route !== "DA" ? undefined : form === "detached" ? pathway?.detachedPermission : pathway?.permission;
        if (!p) continue;
        rows.unshift({ here: null, id: `${pack.id}:permission:${pid}${form === "detached" ? ":detached" : ""}`, label: pathway?.detachedPermission ? `Permitted in the zone (${form})` : "Permitted in the zone", text: p.unconfirmed ? `${p.value} by the LEP, possible under Housing SEPP s 166` : p.value, clause: `${pack.applies!.lep} ${p.clause}`, checked: dayText(pack.checked), confirmed: p.status === "Confirmed" && !p.unconfirmed, note: p.note ?? null });
      }
      groups.push({ title: `${PATHWAY_TEXT[pid]}: ${ROUTE_TEXT[route]}`, rows });
    }
  }
  const { contributions } = chargedPack(pack, at.plan?.charged);
  groups.push({
    title: contributions.some((c) => c.percentOfCost) ? "Contributions" : "Contributions, each additional dwelling",
    rows: [...contributions.map((c): PackRuleRow => ({ here: at.plan?.charged.areas.includes(c.area?.name ?? "") ? (at.plan.open ? "May apply to this site: not checked yet" : `Applies to this site, by ${at.plan.by === "person" ? "a person's check" : "suburb, unconfirmed"}`) : null, id: `${pack.id}:${c.id}`, label: c.label, text: c.percentOfCost ? levyText(c.percentOfCost) : c.perAdditionalDwelling === null ? "Not known" : `$${c.perAdditionalDwelling.toLocaleString("en-AU")}${contributions.some((x) => x.percentOfCost) ? " for each additional dwelling" : ""}`, clause: "", checked: dayText(c.checked), confirmed: c.status === "Confirmed" && !leviesExpired(pack) && !(c.area && at.plan?.by !== "person"), note: c.note })),
    ...(at.plan?.others ?? []).map((o): PackRuleRow => ({ here: null, id: `${pack.id}:other:${o.title}`, label: o.title, text: "Different plan: not in this pack", clause: "", checked: dayText(pack.checked), confirmed: false, note: [o.land ? `For ${o.land}.` : o.part ? `For only part of ${o.suburbs.join(", ")}.` : null, o.ruledOut ? `Only land zoned ${o.zones!.join(", ")}, so not this site.` : null].filter(Boolean).join(" ") || null, url: safeUrl(o.url) }))],
  });
  const areas = [...j.fsrAreas.map((a) => `FSR Map ${a}`), ...j.lotSizeAreas.map((a) => `Lot Size Map ${a}`)].join(", ");
  const states = [packById("STATE-LRHDC"), packById("STATE-LMR")].filter((p): p is RulePack => !!p?.recheckBy);
  const newer = pack.newer?.length ? `${pack.newer.map((n) => n.title).join(" and ")} ${pack.newer.length > 1 ? "are" : "is"} newer than these rules: ${packExpired(pack, today) ? "unconfirmed" : "contributions unconfirmed"} until they're updated. ` : "";
  const recheck = newer || states.length
    ? newer + states.map((p) => `${p.name}: ${packExpired(p, today) ? "unconfirmed since" : "recheck by"} ${dayText(p.recheckBy!)}.${p.recheckNote ? ` ${p.recheckNote}` : ""}`).join(" ")
    : null;
  const fsr = (["dual_occ_torrens", "semi_torrens"] as const).flatMap((pathway): FsrOption[] => {
    for (const r of routeRules(pack, pack.pathways[pathway]?.routes.DA?.rules ?? [], j, rulesDay(lodgement, "DA", today))) {
      if (at.form !== undefined && !ruleApplies(r, j, at.form)) continue;
      const w = fsrHere(r, pathway, area, fsrMap);
      if (!w) continue;
      const label = pathway === "semi_torrens" ? `Semi-detached (Torrens, per lot 2 × ${m2(area.m2! / 2, 2)})` : "Dual occupancy (whole site)";
      return [{ pathway, label, fsr: w.fsr, gfa: area.m2! * w.fsr, clause: r.clause, confirmed: area.confirmed && j.fromMap && ruleConfirmed(pack, r, today) }];
    }
    return [];
  });
  return { fsr, name: pack.name, id: pack.id, version: pack.version, checked: dayText(pack.checked), areas: areas || null, note: j.note, recheck, gaps: pack.gaps, groups };
}

export type FindingRow = Finding & { onSite: OnSite | null };

export type PlanningView = {
  runId: string;
  status: "ok" | "partial" | "failed" | "running";
  checkedAt: string | null;
  error: string | null;
  matchedAddress: string | null;
  candidates: string[];
  /** One row per value and hazard; empty when the address wasn't found. */
  findings: FindingRow[];
  /** The council rules for the site (P2); null when the address wasn't found. */
  pack: PackView | null;
  pending: Proposal[];
  decided: Proposal[];
  lmr: string | null;
  attribution: string[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const STATUSES = ["found", "not found", "failed"] as const;
const stepStatus = (v: unknown) => STATUSES.find((s) => s === v) ?? "failed";
const LABEL_OF = new Map<string, string>(LAYERS.map((l) => [l.key, l.label]));

/** The stored layers, trusted only as far as their shape is right. Unknown layers are dropped, so they count as not read. */
export function storedLayers(v: unknown): LayerResult[] {
  return list(v).flatMap((l) => {
    if (!isObj(l) || typeof l.key !== "string" || !LABEL_OF.has(l.key)) return [];
    const key = l.key as LayerResult["key"];
    return [{ key, label: LABEL_OF.get(key)!, status: stepStatus(l.status), features: list(l.features).filter(isObj), url: safeUrl(l.url) ?? "" }];
  });
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const SITE_TYPES: readonly SiteType[] = ["mid_block", "corner", "rear_lane", "rear_road", "no_road"];
const ROLES = ["primary", "corner", "rear", "minor"] as const;
const pt = (v: unknown): [number, number] | null => (Array.isArray(v) && num(v[0]) !== null && num(v[1]) !== null ? [v[0] as number, v[1] as number] : null);

/** A stored boundary analysis (P1), trusted only as far as its shape is right. */
export function storedAnalysis(v: unknown): BoundaryAnalysis | null {
  if (!isObj(v)) return null;
  const siteType = SITE_TYPES.find((t) => t === v.siteType);
  if (!siteType) return null;
  const frontages: Frontage[] = list(v.frontages).flatMap((f) => {
    if (!isObj(f)) return [];
    const road = text(f.road);
    const lengthM = num(f.lengthM);
    const role = ROLES.find((r) => r === f.role);
    const a = pt(f.a);
    const b = pt(f.b);
    return road && lengthM !== null && role && a && b ? [{ road, lengthM, role, lane: f.lane === true, majorRoad: f.majorRoad === true, a, b }] : [];
  });
  const boundaries = list(v.boundaries).flatMap((b) => {
    if (!isObj(b)) return [];
    const kind = (["road", "lot", "other"] as const).find((k) => k === b.kind);
    const lengthM = num(b.lengthM);
    const a = pt(b.a);
    const e = pt(b.b);
    if (!kind || lengthM === null || !a || !e) return [];
    return [{ kind, lengthM, a, b: e, ...(text(b.road) ? { road: text(b.road)! } : {}), ...(text(b.neighbour) ? { neighbour: text(b.neighbour)! } : {}) }];
  });
  const widths = list(v.widths).flatMap((w) => (isObj(w) && num(w.setbackM) !== null ? [{ setbackM: w.setbackM as number, widthM: num(w.widthM) }] : []));
  return { siteType, frontages, boundaries, widths, notes: list(v.notes).map(text).filter((x): x is string => !!x) };
}

/** A stored low and mid-rise housing screen (P1). */
export function storedLmr(v: unknown): LmrScreen | null {
  if (!isObj(v)) return null;
  const state = (["outside", "check", "unread"] as const).find((x) => x === v.state);
  if (!state) return null;
  const st = isObj(v.nearestStation) && text(v.nearestStation.name) && num(v.nearestStation.distanceM) !== null ? { name: text(v.nearestStation.name)!, distanceM: v.nearestStation.distanceM as number } : null;
  const tc = isObj(v.townCentre) && num(v.townCentre.distanceM) !== null ? { label: text(v.townCentre.label) ?? "Town Centre", distanceM: v.townCentre.distanceM as number } : null;
  return { state, nearestStation: st, townCentre: tc, excluded: typeof v.excluded === "boolean" ? v.excluded : null, note: text(v.note) ?? "" };
}

export function readPlanningRun(row: PlanningRunRow | null | undefined, packs: readonly RulePack[], today: string = sydneyDay(new Date()), siteArea?: SiteArea, beds: number | null = null, at: RuleSite = {}): PlanningView | null {
  if (!row) return null;
  const step = isObj(row.step_planning) ? row.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const found = isObj(step.found) ? step.found : {};
  const address = isObj(lookup.address) ? lookup.address : {};
  const proposals = readProposals(row.proposals as Json).map((p) => ({ ...p, sourceUrl: safeUrl(p.sourceUrl) }));
  const runStatus = (["ok", "partial", "failed", "running"] as const).find((s) => s === row.status) ?? "failed";
  const checkedAt = text(lookup.checkedAt) ?? row.finished_at;

  let findings: FindingRow[] = [];
  let pack: PackView | null = null;
  if (address.status === "found") {
    const layers = storedLayers(lookup.layers);
    const l = isObj(lookup.lot) ? lookup.lot : null;
    const lot = l ? { status: stepStatus(l.status), lotDp: text(l.lotDp), url: safeUrl(l.url) ?? "" } : null;
    const p = isObj(lookup.property) ? lookup.property : null;
    const property = p ? { status: stepStatus(p.status), areaM2: typeof p.areaM2 === "number" && p.areaM2 > 0 ? p.areaM2 : null, url: safeUrl(p.url) ?? "" } : null;
    const st = isObj(lookup.site) ? lookup.site : null;
    const site = st ? { status: stepStatus(st.status), url: safeUrl(st.url) ?? "", analysis: storedAnalysis(st.analysis) } : null;
    const lm = isObj(lookup.lmr) ? lookup.lmr : null;
    const lmr = lm ? { status: stepStatus(lm.status), url: safeUrl(lm.url) ?? "", screen: storedLmr(lm.screen) } : null;
    // A pack value stands in for the map's, so "matches" or "filled in" would be about the wrong number.
    const onSite = (p: Proposal): OnSite => (p.pack && ["filled", "same", "accepted"].includes(p.outcome) ? "pack" : p.outcome);
    const outcome = new Map(proposals.map((x) => [x.field, onSite(x)]));
    const mapped = interpret(layers, (checkedAt ?? "").slice(0, 10), lmr?.screen ?? null);
    const area = siteArea?.m2 != null ? siteArea : { m2: property?.areaM2 ?? null, confirmed: false };
    const j = jurisdictionOf(mapped, text(address.matched), packs);
    const plan = j.pack ? sitePlan({ planning: row, site: { facts: at.facts ?? {} } }, j.pack, zoneCode(mapped.zone?.value)) : null;
    pack = packView(j, today, area, mapped.maxFSR?.value ?? null, beds, { ...at, plan, roads: siteRoads(site?.analysis, text(address.matched)) });
    findings = mapFindings({ layers, lot, property, site, lmr }, mapped).map((f) => ({
      ...f,
      url: f.url || null,
      onSite: outcome.get(f.field) ?? outcome.get(`fact:${f.field}`) ?? null,
    }));
  }

  return {
    runId: row.id,
    status: runStatus,
    checkedAt,
    error: runStatus === "failed" ? (text(address.error) ?? "The lookup failed.") : null,
    matchedAddress: text(address.matched),
    candidates: list(address.candidates).map(text).filter((s): s is string => !!s),
    findings,
    pack,
    pending: proposals.filter((p) => p.outcome === "pending"),
    decided: proposals.filter((p) => p.outcome === "accepted" || p.outcome === "rejected"),
    lmr: isObj(found.lmr) ? text(found.lmr.note) : null,
    attribution: list(lookup.attribution).map(text).filter((s): s is string => !!s),
  };
}

/**
 * The FSR by pathway, for the Max FSR row and the overview: a dual occupancy
 * on the whole site, a semi-detached pair per lot. Empty for other development
 * types, and where no rule pack covers the site or its zone. Information only:
 * which pathway is best comes from pathwayEvaluation (P3), and the site's
 * control and the feasibility stay the dual occupancy's until P4.
 */
export function fsrOptions(bundle: SiteBundle, today?: string): FsrOption[] {
  if (devTypeOf(bundle) !== "duplex") return [];
  const pack = readPlanningRun(bundle.planning, packsOf(bundle), today, siteAreaOf(bundle.site), null, ruleSiteOf(bundle))?.pack;
  if (!pack || pack.name === null) return [];
  const zones = packsOf(bundle).find((p) => p.id === pack.id)?.applies?.zones ?? [];
  return zones.includes(zoneCode(bundle.site.zone)) ? pack.fsr : [];
}
