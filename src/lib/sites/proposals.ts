/**
 * Values research proposes for a site, and how they reach it (Phase 5a,
 * approved rules, 7 Dec 2026). Pure, tested.
 *
 * - An empty field is filled with the researched value, UNCONFIRMED, with its
 *   source ("filled").
 * - A field that already holds the same value is left alone ("same").
 * - A field that holds a different value, confirmed or not, is never
 *   overwritten: the difference waits for the user to Accept or Reject it
 *   ("pending"). Accepting writes the researched value, still unconfirmed.
 * - Confirmed automatically (D1, owner 27 Dec 2026): what the Planning Portal
 *   and the cadastre are the authority for: zone, council, Lot/DP, the Lot
 *   Size Map, and the mapped height, FSR and lot size, unless the map flags
 *   another clause that may change the number. A site value they agree with is
 *   confirmed too. Also the low and mid-rise screen's "Outside", and a
 *   Confirmed rule-pack value whose sub-area was read from the LEP's map
 *   (pathway engine P2, pack-proposals.ts). Everything else, and all research,
 *   arrives unconfirmed.
 */
import type { RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { addressPointSource } from "./location.ts";
import { SITE_TYPE_TEXT } from "../planning/boundaries.ts";
import { WIDTH_SHOWN_AT_M } from "../planning/findings.ts";
import type { Interpreted } from "../planning/interpret.ts";
import type { PlanningLookup } from "../planning/lookup.ts";
import { sydneyDay } from "../rules/label.ts";
import { adoptedOf, configForSite } from "./adopted.ts";
import { isPolicyItem } from "./certificate-policy.ts";
import { readChecks, readControls } from "./engine-request.ts";
import { AUTHORITY_RANK, AUTHORITY_TEXT, certificateSource, columnAuthority, readFacts, settled, writeFacts, LMR_TEXT, type Authority, type FactKey, type Facts } from "./facts.ts";
import { checkText } from "./format.ts";
import { readFieldMeta, writeFieldMeta, type FieldMeta, type MetaEntry } from "./field-meta.ts";
import { VIA_SEPP } from "../pathways/permission.ts";
import { packNone, packValues, type PackValue } from "./pack-proposals.ts";
import { packOffers, permissibilityOf } from "./pathways.ts";
import { answerKind } from "./permission-meta.ts";
import { canonicalJson } from "./results.ts";
import { NO_MINIMUM, type ControlKey, type Json, type SiteBundle, type SiteRow } from "./types.ts";

export type ProposalValue = number | string | { s: string; n: string } | { lat: number; lng: number } | Json;
/** "outranked": differs, but the site's value comes from a stronger source (deposited plan, survey, s10.7, or a confirmed answer), so nothing is offered. */
export type Outcome = "filled" | "same" | "pending" | "accepted" | "rejected" | "outranked";

/** Proposals for site facts use the field "fact:<key>". */
export const FACT_FIELD = "fact:";

export type Proposal = {
  /** "siteArea" | "frontage" | "zone" | "permissibility" | "council" | "lotDp" | "location" | a control key | "check:<item>" */
  field: string;
  label: string;
  value: ProposalValue;
  /** The value as shown to people. */
  display: string;
  source: string;
  sourceUrl: string | null;
  note?: string;
  /** The site's value when the run compared them (pending ones only). */
  current?: string;
  outcome: Outcome;
  /** Never filled, even into an empty field: waits for a decision (research that differs from the Planning Portal, 5c-2). */
  hold?: boolean;
  /** How much weight the source carries (pathway engine P1); absent = as before (map or cadastre). */
  authority?: Authority;
  /** Arrives already confirmed: see the rules at the top. */
  confirmed?: boolean;
  /** "No minimum" (D3): the rule pack says the council has none here. */
  none?: true;
  /** Worked out by the rules, not found (D3, permissibility): it replaces its own earlier answer, never a person's. */
  output?: true;
  /** The rule pack it came from (P2). */
  pack?: string;
  decidedBy?: string;
  decidedAt?: string;
};

const CONTROL_UNITS: Record<string, string> = { maxFSR: ":1", maxHt: " m", minFront: " m", minLot: " m²", minSub: " m²" };
const showControl = (k: string, v: number) => (CONTROL_UNITS[k] === ":1" ? `${v}:1` : `${v.toLocaleString("en-AU")}${CONTROL_UNITS[k] ?? ""}`);
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

/** The values a planning lookup proposes, for the site's development type. */
export function planningProposals(lookup: PlanningLookup, found: Interpreted, bundle: Pick<SiteBundle, "scenario" | "site" | "rulePacks">): Proposal[] {
  const cfg = configForSite(bundle);
  // An adopted pathway set these controls (P4): a lookup doesn't offer the dual occupancy's back.
  const setByPathway = new Set(Object.keys(adoptedOf(bundle)?.decision.wrote.rules.values ?? {}));
  const usable = (k: string) => (cfg.controlKeys as readonly string[]).includes(k) && !setByPathway.has(k);
  const on = dateText(lookup.checkedAt);
  const out: Proposal[] = [];
  const add = (p: Omit<Proposal, "outcome">) => out.push({ ...p, outcome: "pending" });

  const a = lookup.address;
  if (a.status === "found" && a.point) {
    add({
      field: "location",
      label: "Location",
      value: { lat: a.point.lat, lng: a.point.lng },
      display: `${a.point.lat.toFixed(6)}, ${a.point.lng.toFixed(6)}`,
      source: addressPointSource(a.matched ?? "", on),
      sourceUrl: a.url,
    });
  }
  if (lookup.lot?.status === "found" && lookup.lot.lotDp) {
    add({ field: "lotDp", label: "Lot / DP", value: lookup.lot.lotDp, display: lookup.lot.lotDp, source: `NSW cadastre (Spatial Services), ${on}`, sourceUrl: lookup.lot.url, confirmed: true });
  }
  const prop = lookup.property;
  if (prop?.status === "found" && prop.areaM2) {
    add({
      field: "siteArea",
      label: "Site area",
      value: prop.areaM2,
      display: `${prop.areaM2.toLocaleString("en-AU")} m²`,
      source: `Calculated from the NSW cadastre property boundary (not a survey), ${on}`,
      sourceUrl: prop.url,
      note: prop.lotCount && prop.lotCount > 1 ? `The property spans ${prop.lotCount} lots; the area covers all of them.` : undefined,
      authority: "cadastre",
    });
  }
  const analysis = lookup.site?.status !== "failed" ? (lookup.site?.analysis ?? null) : null;
  const primary = analysis?.frontages.find((f) => f.role === "primary") ?? null;
  const title = (t: string) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  if (analysis && primary) {
    const cadastre = `Measured on the NSW cadastre boundary (not a survey), ${on}`;
    add({ field: "frontage", label: "Frontage", value: primary.lengthM, display: `${primary.lengthM.toLocaleString("en-AU")} m`, source: cadastre, sourceUrl: lookup.site!.url, note: `To ${title(primary.road)}.`, authority: "cadastre" });
    add({
      field: `${FACT_FIELD}frontages`,
      label: "Road frontages",
      value: analysis.frontages.map((f) => ({ road: f.road, lengthM: f.lengthM, role: f.role, lane: f.lane, majorRoad: f.majorRoad })),
      display: analysis.frontages.map((f) => `${title(f.road)} ${f.lengthM} m`).join("; "),
      source: cadastre,
      sourceUrl: lookup.site!.url,
      authority: "cadastre",
    });
    add({ field: `${FACT_FIELD}siteType`, label: "Site type", value: analysis.siteType, display: SITE_TYPE_TEXT[analysis.siteType], source: cadastre, sourceUrl: lookup.site!.url, authority: "cadastre", note: analysis.notes.join(" ") || undefined });
    const widths = analysis.widths.filter((w) => w.widthM !== null);
    if (widths.length) {
      add({
        field: `${FACT_FIELD}widthAtBuildingLine`,
        label: "Width at the building line",
        value: widths,
        display: widths.filter((w) => (WIDTH_SHOWN_AT_M as readonly number[]).includes(w.setbackM)).map((w) => `${w.widthM} m at ${w.setbackM} m`).join(", ") || `${widths[0].widthM} m at ${widths[0].setbackM} m`,
        source: cadastre,
        sourceUrl: lookup.site!.url,
        authority: "cadastre",
      });
    }
  }
  if (found.localProvisions) {
    add({ field: `${FACT_FIELD}localProvisions`, label: "Clause Application area", value: found.localProvisions.value, display: found.localProvisions.value, source: `${found.localProvisions.source}, ${on}`, sourceUrl: found.localProvisions.sourceUrl, authority: "map" });
  }
  if (found.minSub) {
    add({ field: `${FACT_FIELD}lotSizeMap`, label: "Lot Size Map", value: found.minSub.value, display: `${found.minSub.value.toLocaleString("en-AU")} m²`, source: `${found.minSub.source}, ${on}`, sourceUrl: found.minSub.sourceUrl, authority: "map", note: found.minSub.note, ...(found.minSub.note ? {} : { confirmed: true }) });
  }
  const screen = lookup.lmr?.screen;
  if (screen && screen.state !== "unread") {
    add({
      field: `${FACT_FIELD}lmr`,
      label: "Low and mid-rise housing area",
      value: screen.state,
      display: LMR_TEXT[screen.state],
      source: `Straight-line screen: NSW stations and the Housing SEPP Town Centres Map, ${on}`,
      sourceUrl: lookup.lmr!.url,
      note: screen.note,
      authority: "map",
      ...(screen.state === "outside" ? { confirmed: true } : {}),
    });
  }
  if (found.council) add({ field: "council", label: "Council / LEP", value: found.council.value, display: found.council.value, source: `${found.council.source}, ${on}`, sourceUrl: found.council.sourceUrl, confirmed: true });
  if (found.zone) add({ field: "zone", label: "Zoning", value: found.zone.value, display: found.zone.value, source: `${found.zone.source}, ${on}`, sourceUrl: found.zone.sourceUrl, confirmed: true });
  // Permissibility is worked out, not typed (D3): the LEP's table, Housing SEPP s 166 and any applied s10.7.
  const looked = { id: "", status: "ok", started_at: lookup.checkedAt, finished_at: lookup.checkedAt, updated_at: lookup.checkedAt, step_planning: { lookup } as unknown as Json, proposals: [] } as unknown as SiteBundle["planning"];
  const answer = permissibilityOf({ ...bundle, planning: looked }, sydneyDay(new Date(lookup.checkedAt)));
  if (answer && (answer.value !== "Check" || answerKind(bundle.site) !== "none")) {
    add({ field: "permissibility", label: `${cfg.useName} permitted`, value: answer.value, display: answer.detail, source: answer.source, sourceUrl: null, output: true, ...(answer.note ? { note: answer.note } : {}), ...(answer.confirmed ? { confirmed: true } : {}) });
  }
  // One value per control: where a rule pack sets one, it stands in for the map's.
  const fromPack = packValues(found, bundle, prop?.status === "found" ? prop.areaM2 : null, sydneyDay(new Date(lookup.checkedAt))).filter((v) => usable(v.control));
  for (const v of fromPack) {
    add({
      field: v.control,
      label: cfg.controlLabels[v.control] ?? v.control,
      value: v.value,
      display: showControl(v.control, v.value),
      source: v.source,
      sourceUrl: null,
      pack: v.pack.id,
      ...(v.note ? { note: v.note } : {}),
      ...(v.confirmed ? { confirmed: true } : {}),
    });
  }
  const none = usable("minSub") && !fromPack.some((x) => x.control === "minSub") ? packNone(found, bundle, sydneyDay(new Date(lookup.checkedAt))) : null;
  if (none) add({ field: "minSub", label: cfg.controlLabels.minSub ?? "minSub", value: NO_MINIMUM, display: NO_MINIMUM, source: none.source, sourceUrl: null, pack: none.pack.id, none: true, confirmed: true });
  for (const k of ["maxFSR", "maxHt", "minSub"] as const) {
    const v = found[k];
    if (!v || !usable(k) || fromPack.some((x) => x.control === k)) continue;
    add({
      field: k,
      label: cfg.controlLabels[k] ?? k,
      value: v.value,
      display: showControl(k, v.value),
      source: `${v.source}, ${on}`,
      sourceUrl: v.sourceUrl,
      note: v.note,
      // "Another clause may change the value": a person has to look (owner, 27 Dec 2026).
      ...(v.note ? {} : { confirmed: true }),
    });
  }
  for (const c of found.checklist) {
    add({
      field: `check:${c.item}`,
      label: c.item,
      value: { s: c.status, n: c.note },
      display: [c.status, c.note].filter(Boolean).join(": "),
      source: `${c.source}, ${on}`,
      sourceUrl: c.sourceUrl,
    });
  }
  return out;
}

type Current = { empty: boolean; same: boolean; display: string; settled?: boolean };

/** Key order doesn't count: the database (jsonb) stores keys in its own order. */
const sameJson = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const undatedSource = (s: string | null | undefined) => (s ?? "").replace(/, checked \d.*$/, "");
/** A finding's note without the day it was checked: the same finding on another day is no difference. */
const undated = (note: string) => note.replace(/ ?\(checked \d{4}-\d{2}-\d{2}\)/g, "");

function currentOf(site: SiteRow, p: Proposal, packs: readonly RulePack[]): Current {
  if (p.field.startsWith(FACT_FIELD)) {
    const e = readFacts(site.facts)[p.field.slice(FACT_FIELD.length) as FactKey];
    if (!e) return { empty: true, same: false, display: "" };
    const incoming = p.authority ?? "map";
    // A confirmed answer from the user (e.g. the LMR viewer) outranks a map or cadastre value.
    const userConfirmed = e.accepted && AUTHORITY_RANK[e.authority] > AUTHORITY_RANK[incoming];
    return { empty: false, same: sameJson(e.value, p.value), display: `${typeof e.value === "string" || typeof e.value === "number" ? String(e.value) : "set"} (${AUTHORITY_TEXT[e.authority]})`, settled: userConfirmed || settled(e.authority, incoming) };
  }
  if ((p.field === "siteArea" || p.field === "frontage") && p.authority) {
    const c = currentOf(site, { ...p, authority: undefined }, packs);
    const auth = columnAuthority(site, p.field);
    return { ...c, settled: settled(auth, p.authority), display: c.display && auth ? `${c.display} (${AUTHORITY_TEXT[auth]})` : c.display };
  }
  if (p.field === "siteArea") {
    const v = site.site_area_m2;
    return { empty: v === null, same: v !== null && Math.round(v) === p.value, display: v === null ? "" : `${v.toLocaleString("en-AU")} m²` };
  }
  if (p.field === "frontage") {
    const v = site.frontage_m;
    return { empty: v === null, same: v !== null && Math.abs(v - (p.value as number)) < 0.05, display: v === null ? "" : `${v.toLocaleString("en-AU")} m` };
  }
  if (p.field === "location") {
    if (site.lat === null || site.lng === null) return { empty: true, same: false, display: "" };
    const q = p.value as { lat: number; lng: number };
    const close = Math.abs(site.lat - q.lat) < 0.0002 && Math.abs(site.lng - q.lng) < 0.0002;
    return { empty: false, same: close, display: `${site.lat.toFixed(6)}, ${site.lng.toFixed(6)}` };
  }
  if (p.field === "zone" || p.field === "council" || p.field === "lotDp" || p.field === "permissibility") {
    let v = (p.field === "lotDp" ? site.lot_dp : site[p.field])?.trim() ?? "";
    // "Check" is New site's default for permissibility: nothing known yet.
    const shown = v;
    if (p.field === "permissibility") {
      const kind = answerKind(site);
      const e = readFieldMeta(site.field_meta).fields.permissibility;
      const same = v.toLowerCase() === String(p.value).toLowerCase();
      if (kind === "override") return { empty: false, same, display: v, settled: true };
      // The rules' own earlier answer gives way to today's; a tick on the same answer stands.
      if (p.output && kind === "rules" && !(same && undatedSource(e?.source) === undatedSource(p.source)) && !(same && e?.authority)) return { empty: true, same: false, display: shown };
      // Housing SEPP s 166 applies despite the LEP, so research that the LEP prohibits it settles nothing.
      if (!p.output && kind === "rules" && e?.source?.startsWith(VIA_SEPP)) return { empty: false, same, display: v, settled: true };
    }
    if (p.field === "permissibility" && v === "Check") v = "";
    if (!v) return { empty: true, same: false, display: shown };
    return { empty: !v, same: !!v && v.toLowerCase() === String(p.value).toLowerCase(), display: v, settled: settled(readFieldMeta(site.field_meta).fields[p.field]?.authority ?? null, p.authority ?? "map") };
  }
  if (p.field.startsWith("check:")) {
    const c = readChecks(site.checks)[p.field.slice(6)];
    const q = p.value as { s: string; n: string };
    const s = c?.s ?? "";
    const n = c?.n ?? "";
    // An Issue stays an Issue: a finding only adds to its note, so one already there is nothing new.
    const [mine, theirs] = [undated(n), undated(q.n)];
    const same = mine === theirs ? s === q.s || s === "Issue" : s === "Issue" && !!theirs && mine.includes(theirs);
    // A certificate's "no policy restriction" doesn't settle what the map shows (D1).
    const overcleared = isPolicyItem(p.field.slice(6)) && s === "Clear / complies" && !!q.s;
    return { empty: !s && !n, same, display: [checkText(c), n].filter(Boolean).join(": "), settled: !overcleared && settled(readFieldMeta(site.field_meta).checks[p.field.slice(6)]?.authority ?? null, p.authority ?? "map") };
  }
  const c = readControls(site.controls, packs)[p.field as ControlKey];
  const v = c?.value ?? null;
  // "No minimum" is an answer, not a blank: a value found later waits as a difference.
  if (c?.none) return { empty: false, same: p.none === true, display: "No minimum" };
  return { empty: v === null, same: v !== null && v === p.value, display: v === null ? "" : String(v), settled: v !== null && certificateSource(c?.source) };
}

/** The site holds this value but nobody has confirmed it. */
function unticked(site: SiteRow, field: string, packs: readonly RulePack[]): boolean {
  if (field.startsWith(FACT_FIELD)) return readFacts(site.facts)[field.slice(FACT_FIELD.length) as FactKey]?.accepted === false;
  if (field === "zone" || field === "council" || field === "lotDp" || field === "permissibility") return readFieldMeta(site.field_meta).fields[field]?.accepted === false;
  return readControls(site.controls, packs)[field as ControlKey]?.accepted === false;
}

/** Writes one proposal's value into a site patch (unconfirmed unless it arrives confirmed, with its source). */
function write(site: SiteRow, meta: FieldMeta, patch: Record<string, unknown>, p: Proposal, runId: string, at: string): SiteRow {
  const m: MetaEntry = { source: p.source, sourceUrl: p.sourceUrl, accepted: p.confirmed === true, runId, at };
  const set = (k: string, v: unknown) => {
    patch[k] = v;
    site = { ...site, [k]: v };
  };
  const setFact = (key: FactKey, accepted: boolean) => {
    const facts: Facts = readFacts(site.facts);
    facts[key] = { value: p.value as Json, source: p.source, sourceUrl: p.sourceUrl, authority: p.authority ?? "map", accepted, runId, at, by: null };
    set("facts", writeFacts(facts));
  };
  if (p.field.startsWith(FACT_FIELD)) {
    setFact(p.field.slice(FACT_FIELD.length) as FactKey, p.confirmed === true);
  } else if (p.field === "siteArea") {
    set("site_area_m2", p.value);
    set("site_area_source", p.source);
    set("site_area_accepted", false);
    if (p.authority) setFact("siteArea", false);
  } else if (p.field === "frontage") {
    set("frontage_m", p.value);
    set("frontage_source", p.source);
    set("frontage_accepted", false);
    if (p.authority) setFact("frontage", false);
  } else if (p.field === "location") {
    const q = p.value as { lat: number; lng: number };
    set("lat", q.lat);
    set("lng", q.lng);
    meta.fields.location = m;
  } else if (p.field === "zone" || p.field === "council" || p.field === "lotDp" || p.field === "permissibility") {
    set(p.field === "lotDp" ? "lot_dp" : p.field, p.value);
    const certificate = p.field === "permissibility" ? meta.fields.permissibility?.certificate : undefined;
    if (p.value === "Check" && !certificate) delete meta.fields[p.field];
    else meta.fields[p.field] = { ...m, ...(certificate ? { certificate } : {}) };
  } else if (p.field.startsWith("check:")) {
    const item = p.field.slice(6);
    const checks = readChecks(site.checks);
    const was = checks[item];
    const found = p.value as { s: string; n: string };
    // A person's Issue keeps its choice, cost and months, and their note: the finding is added to it.
    const note = [was?.n?.trim(), undated(was?.n ?? "").includes(undated(found.n)) ? "" : found.n].filter(Boolean).join(" ").slice(0, 1000);
    set("checks", { ...checks, [item]: was?.s === "Issue" ? { ...was, n: note } : found });
    meta.checks[item] = m;
  } else {
    const controls = { ...((site.controls && typeof site.controls === "object" && !Array.isArray(site.controls) ? site.controls : {}) as Record<string, Json>) };
    controls[p.field] = p.none ? { value: null, source: p.source, accepted: true, none: true } : { value: p.value as number, source: p.source, accepted: p.confirmed === true };
    set("controls", controls);
  }
  return site;
}

/**
 * Compares proposals with the site as it is now: fills the empty fields and
 * marks the rest "same" or "pending". Returns the site patch (null if nothing
 * to write) and the proposals with their outcomes.
 */
export function planFill(site: SiteRow, proposals: Proposal[], runId: string, at: string, packs: readonly RulePack[]): { patch: Record<string, unknown> | null; proposals: Proposal[] } {
  const meta = readFieldMeta(site.field_meta);
  const patch: Record<string, unknown> = {};
  let s = site;
  const out = proposals.map((p): Proposal => {
    const c = currentOf(s, p, packs);
    // An applied certificate or plan settles it, even against research that differs from the Portal.
    if (p.hold && !(c.settled && !c.empty && !c.same)) return { ...p, outcome: "pending", current: c.display };
    if (c.empty) {
      s = write(s, meta, patch, p, runId, at);
      return { ...p, outcome: "filled" };
    }
    if (c.same) {
      // The official source agrees with a value nobody had ticked: that confirms it.
      if (p.confirmed && !p.pack && !p.hold && unticked(s, p.field, packs)) s = write(s, meta, patch, p, runId, at);
      return { ...p, outcome: "same" };
    }
    if (c.settled) return { ...p, outcome: "outranked", current: c.display };
    return { ...p, outcome: "pending", current: c.display };
  });
  if (Object.keys(patch).length) patch.field_meta = writeFieldMeta(meta);
  return { patch: Object.keys(patch).length ? patch : null, proposals: out };
}

/** The site patch for accepting one pending proposal. */
export function acceptPatch(site: SiteRow, p: Proposal, runId: string, at: string): Record<string, unknown> {
  const meta = readFieldMeta(site.field_meta);
  const patch: Record<string, unknown> = {};
  write(site, meta, patch, p, runId, at);
  patch.field_meta = writeFieldMeta(meta);
  return patch;
}

/**
 * Values today's rule pack gives that aren't the site's, and that its last
 * lookup didn't offer: the pack has changed since (D5d). Not the ones an
 * adopted pathway or an s10.7 set, nor one a person has already seen.
 */
export function packChanges(bundle: SiteBundle, today?: string): (PackValue & { /** Null: the site has "No minimum". */ current: number | null })[] {
  const setByPathway = new Set(Object.keys(adoptedOf(bundle)?.decision.wrote.rules.values ?? {}));
  const seen = readProposals(bundle.planning?.proposals);
  const controls = readControls(bundle.site.controls, packsOf(bundle));
  return packOffers(bundle, today).flatMap((v) => {
    const c = controls[v.control];
    const current = typeof c?.value === "number" ? c.value : null;
    if ((current === null && !c?.none) || current === v.value || setByPathway.has(v.control) || certificateSource(c?.source)) return [];
    return seen.some((p) => p.field === v.control && p.value === v.value) ? [] : [{ ...v, current }];
  });
}

/** Reads research_runs.proposals, dropping anything malformed. */
export function readProposals(json: Json | undefined): Proposal[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return [];
    const p = v as Record<string, Json>;
    if (typeof p.field !== "string" || typeof p.label !== "string" || typeof p.source !== "string" || typeof p.display !== "string") return [];
    if (!["filled", "same", "pending", "accepted", "rejected", "outranked"].includes(String(p.outcome))) return [];
    return [p as unknown as Proposal];
  });
}
