/**
 * Site evidence on Prior to offer (Package C2b): the street lot survey, the
 * proposed lots and flood and overland flow, as kept in sites.facts. Pure,
 * tested. Nothing here writes: the plans are written by evidence-run.ts.
 *
 *   streetLots    the survey a person reviewed and saved (cadastre rows,
 *                 their edits, rows added by hand or from a precedent)
 *   proposedLots  the two Torrens lots as proposed: replaces the equal halves
 *   flood         council flood mapping and overland flow, from a council
 *                 flood certificate (outranks the s10.7 for flood, owner,
 *                 22 Dec 2026) or a person's record of the council's map
 *
 * Viewers can read facts: no quote and no person goes in them.
 */
import type { ChecklistEntry } from "../engine/core/checklist.ts";
import { allowanceOf, defaultPhase, ISSUE_NOTE_MIN, MAX_RISK_MONTHS, RISK_PHASES, type RiskPhase, type Severity } from "../engine/core/risk.ts";
import type { SurveyLot, SurveyOrigin } from "../planning/street-survey.ts";
import { streetKeyOf } from "../precedents/precedents.ts";
import type { MapLand, PathwayEvaluation, PathwaySite, PathwayTest } from "../pathways/types.ts";
import { readChecks } from "./engine-request.ts";
import { readCertificate, readFacts, writeFacts, type Authority, type FactEntry } from "./facts.ts";
import { readFieldMeta, writeFieldMeta } from "./field-meta.ts";
import type { Json, SiteBundle } from "./types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);
const numIn = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const FLOOD_ITEM = "Flood planning area";
export const MAX_SURVEY_ROWS = 120;
const ORIGINS: readonly SurveyOrigin[] = ["cadastre", "user", "precedent"];

/* ------------------------------------------------------------------ */
/* Street lot survey                                                    */
/* ------------------------------------------------------------------ */

export type StreetRow = SurveyLot & { /** A cadastre row whose figures a person changed. */ edited?: boolean };
export type StreetLots = { street: string; alongM: number; checkedAt: string; lots: StreetRow[]; notes: string[] };

function row(v: unknown, i: number, errors: string[]): StreetRow | null {
  const at = `Row ${i + 1}`;
  if (!isObj(v)) return void errors.push(`${at}: not a lot`), null;
  const origin = ORIGINS.find((o) => o === v.origin);
  if (!origin) errors.push(`${at}: where it came from is missing`);
  const area = v.area === null || v.area === undefined || v.area === "" ? null : numIn(typeof v.area === "string" ? Number(v.area) : v.area, 1, 100_000);
  const frontage = v.frontage === null || v.frontage === undefined || v.frontage === "" ? null : numIn(typeof v.frontage === "string" ? Number(v.frontage) : v.frontage, 0.5, 500);
  if (area === null && v.area !== null && v.area !== undefined && v.area !== "") errors.push(`${at}: area must be between 1 and 100,000 m²`);
  if (frontage === null && v.frontage !== null && v.frontage !== undefined && v.frontage !== "") errors.push(`${at}: frontage must be between 0.5 and 500 m`);
  const counts = v.counts === true;
  const why = str(v.why, 120);
  const address = str(v.address, 120);
  if (!counts && !why) errors.push(`${at}${address ? ` (${address})` : ""}: say why it's left out`);
  if (counts && area === null && frontage === null) errors.push(`${at}${address ? ` (${address})` : ""}: a counted lot needs an area or a frontage`);
  if (origin !== "cadastre" && !address) errors.push(`${at}: give the address`);
  const id = str(v.id, 60) ?? `row-${i + 1}`;
  return {
    id,
    address,
    lotDp: str(v.lotDp, 120),
    area: area === null ? null : Math.round(area * 10) / 10,
    frontage: frontage === null ? null : Math.round(frontage * 100) / 100,
    counts,
    why,
    origin: origin ?? "user",
    distanceM: numIn(v.distanceM, 0, 5000),
    ...(origin === "cadastre" && v.edited === true ? { edited: true } : {}),
  };
}

/** The survey as the browser sends it back → checked rows, every problem listed. */
export function parseStreetLots(raw: unknown): { ok: true; value: StreetLots } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Not a street survey"] };
  const street = str(raw.street, 80);
  if (!street) errors.push("Which street was surveyed is missing");
  const checkedAt = typeof raw.checkedAt === "string" && DAY.test(raw.checkedAt) ? raw.checkedAt : null;
  if (!checkedAt) errors.push("The survey's date is missing");
  const alongM = numIn(raw.alongM, 10, 2000) ?? 250;
  const list = Array.isArray(raw.lots) ? raw.lots : null;
  if (!list) errors.push("No lots");
  else if (list.length > MAX_SURVEY_ROWS) errors.push(`At most ${MAX_SURVEY_ROWS} lots`);
  const lots = (list ?? []).slice(0, MAX_SURVEY_ROWS).flatMap((v, i) => row(v, i, errors) ?? []);
  if (list && !lots.some((l) => l.counts)) errors.push("At least one lot must count");
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).flatMap((n) => str(n, 200) ?? []).slice(0, 10);
  return errors.length ? { ok: false, errors } : { ok: true, value: { street: street!, alongM, checkedAt: checkedAt!, lots, notes } };
}

const asStreet = (v: Json | undefined): StreetLots | null => {
  const p = parseStreetLots(v);
  return p.ok ? p.value : null;
};

export function readStreetLots(bundle: Pick<SiteBundle, "site">): { value: StreetLots; entry: FactEntry } | null {
  const e = readFacts(bundle.site.facts).streetLots;
  const value = e ? asStreet(e.value) : null;
  return e && value ? { value, entry: e } : null;
}

/** Cadastre only while no row was added or changed by a person. */
export const streetAuthority = (v: StreetLots): Authority => (v.lots.every((l) => l.origin === "cadastre" && !l.edited) ? "cadastre" : "user");

/** "Survey of Neville St, 22 Dec 2026: 52 lots, 47 counted". */
export function streetSource(v: StreetLots): string {
  const counted = v.lots.filter((l) => l.counts).length;
  return `Street lot survey of ${v.street} (NSW cadastre${streetAuthority(v) === "user" ? ", with changes by hand" : ""}), ${v.checkedAt}: ${v.lots.length} lots, ${counted} counted`;
}

/* ------------------------------------------------------------------ */
/* Proposed lots                                                        */
/* ------------------------------------------------------------------ */

export type ProposedLot = { area: number; frontage: number };
export type ProposedLots = { lots: [ProposedLot, ProposedLot]; authority: "user" | "plan"; accepted: boolean };

export function parseProposedLots(raw: unknown): { ok: true; value: ProposedLots } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(raw) || !Array.isArray(raw.lots) || raw.lots.length !== 2) return { ok: false, errors: ["Give both lots"] };
  const lots = raw.lots.map((l, i) => {
    const n = (v: unknown) => (typeof v === "string" && v.trim() ? Number(v) : v);
    const area = isObj(l) ? numIn(n(l.area), 20, 100_000) : null;
    const frontage = isObj(l) ? numIn(n(l.frontage), 1, 500) : null;
    if (area === null) errors.push(`Lot ${i + 1}: area between 20 and 100,000 m²`);
    if (frontage === null) errors.push(`Lot ${i + 1}: frontage between 1 and 500 m`);
    return { area: Math.round((area ?? 0) * 10) / 10, frontage: Math.round((frontage ?? 0) * 1000) / 1000 };
  });
  const authority = raw.authority === "plan" ? "plan" : "user";
  return errors.length ? { ok: false, errors } : { ok: true, value: { lots: [lots[0], lots[1]], authority, accepted: raw.accepted === true } };
}

export function readProposedLots(bundle: Pick<SiteBundle, "site">): { value: ProposedLots; entry: FactEntry } | null {
  const e = readFacts(bundle.site.facts).proposedLots;
  if (!e) return null;
  const p = parseProposedLots({ lots: e.value, authority: e.authority, accepted: e.accepted });
  return p.ok ? { value: p.value, entry: e } : null;
}

/** A warning when the lots don't add up to the site (2% either way). */
export function proposedWarnings(v: ProposedLots, siteArea: number | null, frontage: number | null): string[] {
  const out: string[] = [];
  const area = v.lots[0].area + v.lots[1].area;
  if (siteArea !== null && Math.abs(area - siteArea) > 0.02 * siteArea) out.push(`The lots add up to ${area.toLocaleString("en-AU")} m²; the site is ${siteArea.toLocaleString("en-AU")} m².`);
  const front = v.lots[0].frontage + v.lots[1].frontage;
  if (frontage !== null && Math.abs(front - frontage) > Math.max(0.1, 0.02 * frontage)) out.push(`The frontages add up to ${front.toLocaleString("en-AU")} m; the site's is ${frontage.toLocaleString("en-AU")} m.`);
  return out;
}

/* ------------------------------------------------------------------ */
/* Flood and overland flow                                              */
/* ------------------------------------------------------------------ */

export const FLOOD_ANSWERS = ["affected", "not affected", "not stated"] as const;
export type FloodAnswer = (typeof FLOOD_ANSWERS)[number];
/**
 * Flood hazard (owner, 22 Dec 2026, on the H1–H6 hazard categories): floodway and
 * H5–H6 → deal-breaker; H3–H4 (unsafe for people and vehicles) → "Needs review"
 * until a person gives a cost or chooses deal-breaker; H1–H2 → allow for it.
 */
export const HAZARDS = ["floodway", "high", "medium", "low"] as const;
export type Hazard = (typeof HAZARDS)[number];
export const HAZARD_TEXT: Readonly<Record<Hazard, string>> = { floodway: "Floodway", high: "High hazard", medium: "Medium hazard", low: "Low hazard" };
export const HAZARD_HINT: Readonly<Record<Hazard, string>> = {
  floodway: "Floodway",
  high: "High hazard (H5–H6)",
  medium: "Medium hazard (H3–H4, unsafe for people and vehicles)",
  low: "Low hazard (H1–H2)",
};

export type Flood = {
  /** Council flood mapping (mainstream flooding). */
  mapping: FloodAnswer;
  overland: FloodAnswer;
  hazard: Hazard | null;
  /** Flood planning level and 1% AEP level, m AHD. */
  fplM: number | null;
  aep1M: number | null;
  from: "flood_certificate" | "council_map";
  /** The certificate's date, or the day the map was checked. */
  date: string | null;
};

/** A class or note from a certificate → a hazard. An H category wins over words; the worse of two wins. */
export function hazardOf(text: string | null | undefined): Hazard | null {
  const t = (text ?? "").toLowerCase();
  if (/floodway/.test(t)) return "floodway";
  const h = [...t.matchAll(/\bh([1-6])\b/g)].map((m) => Number(m[1]));
  if (h.length) {
    const worst = Math.max(...h);
    return worst >= 5 ? "high" : worst >= 3 ? "medium" : "low";
  }
  if (/\bhigh\b|extreme/.test(t)) return "high";
  if (/\bmedium\b|\bmoderate\b/.test(t)) return "medium";
  if (/\blow\b|flood fringe|flood storage/.test(t)) return "low";
  return null;
}

export function parseFlood(raw: unknown): { ok: true; value: Flood } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Not a flood record"] };
  const answer = (v: unknown, name: string): FloodAnswer => {
    const a = FLOOD_ANSWERS.find((x) => x === v);
    if (!a) errors.push(`${name}: affected, not affected or not stated`);
    return a ?? "not stated";
  };
  const mapping = answer(raw.mapping, "Council flood mapping");
  const overland = answer(raw.overland, "Overland flow");
  const hazard = raw.hazard === null || raw.hazard === undefined || raw.hazard === "" ? null : (HAZARDS.find((h) => h === raw.hazard) ?? null);
  if (raw.hazard && !hazard) errors.push("Hazard: floodway, high, medium or low");
  const level = (v: unknown, name: string) => {
    if (v === null || v === undefined || v === "") return null;
    const n = numIn(typeof v === "string" ? Number(v) : v, -10, 500);
    if (n === null) errors.push(`${name}: a level in m AHD`);
    return n;
  };
  const fplM = level(raw.fplM, "Flood planning level");
  const aep1M = level(raw.aep1M, "1% AEP level");
  const from = raw.from === "flood_certificate" ? "flood_certificate" : raw.from === "council_map" ? "council_map" : null;
  if (!from) errors.push("Where it came from is missing");
  const date = typeof raw.date === "string" && DAY.test(raw.date) ? raw.date : null;
  if (from === "council_map" && !date) errors.push("The day the map was checked");
  if (mapping === "not stated" && overland === "not stated" && !errors.length) errors.push("Say whether the council's mapping shows the site affected");
  return errors.length ? { ok: false, errors } : { ok: true, value: { mapping, overland, hazard, fplM, aep1M, from: from!, date } };
}

export function readFlood(bundle: Pick<SiteBundle, "site">): { value: Flood; entry: FactEntry } | null {
  const e = readFacts(bundle.site.facts).flood;
  const p = e ? parseFlood(e.value) : null;
  return e && p?.ok ? { value: p.value, entry: e } : null;
}

const affected = (f: Flood) => f.mapping === "affected" || f.overland === "affected";
const clear = (f: Flood) => f.mapping === "not affected" && f.overland === "not affected";
const FROM_TEXT = { flood_certificate: "council flood certificate", council_map: "council's flood map" } as const;

/** The checklist severity a flood finding suggests: floodway or high hazard → deal-breaker (the item's hint). */
export const floodSeverity = (f: Flood): Severity => (f.hazard === "floodway" || f.hazard === "high" ? "stop" : "allow");

/** Medium hazard (H3–H4): allowing for it needs a cost; without one the item stays "Needs review". */
export const floodNeedsCost = (f: Pick<Flood, "hazard">): boolean => f.hazard === "medium";

/** "Overland flow affected (High hazard), flood planning level 12.4 m AHD, per the council flood certificate dated 2026-11-02." */
export function floodNote(f: Flood): string {
  const what = clear(f)
    ? "Not affected by council flood mapping or overland flow"
    : [f.mapping === "affected" ? "Council flood mapping: affected" : null, f.overland === "affected" ? "Overland flow: affected" : null, f.mapping === "not stated" && f.overland !== "affected" ? "Council flood mapping not stated" : null]
        .filter(Boolean)
        .join("; ") || "Not stated";
  const extra = [f.hazard ? HAZARD_TEXT[f.hazard] : null, f.fplM !== null ? `flood planning level ${f.fplM} m AHD` : null, f.aep1M !== null ? `1% AEP ${f.aep1M} m AHD` : null].filter(Boolean).join(", ");
  return `${what}${extra ? ` (${extra})` : ""}, per the ${FROM_TEXT[f.from]}${f.date ? ` ${f.from === "council_map" ? "checked" : "dated"} ${f.date}` : ""}.`;
}

/** What the flood finding does to the checklist item: nothing when it says nothing. */
export function floodCheckAction(f: Flood, was: ChecklistEntry | undefined): "issue" | "note" | "clear" | null {
  if (!affected(f) && !clear(f)) return null;
  if (was?.s === "Issue") return "note";
  return affected(f) ? "issue" : "clear";
}

export type FloodDecision = { severity: Severity; cost: number | null; months: number | null; phase: RiskPhase; note: string };

export function parseFloodDecision(raw: unknown, f: Flood): { ok: true; value: FloodDecision } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const d = isObj(raw) ? raw : {};
  const severity: Severity = d.severity === "stop" ? "stop" : d.severity === "allow" ? "allow" : floodSeverity(f);
  const amount = (v: unknown, name: string, max: number, whole: boolean): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max && (!whole || Number.isInteger(n))) return n;
    errors.push(`${name} must be ${whole ? `whole months, up to ${max}` : "a positive number"}`);
    return null;
  };
  const cost = severity === "allow" ? amount(d.cost, "Cost", 100_000_000, false) : null;
  const months = severity === "allow" ? amount(d.months, "Time", MAX_RISK_MONTHS, true) : null;
  const phase = RISK_PHASES.find((p) => p === d.phase) ?? defaultPhase(FLOOD_ITEM);
  const note = str(d.note, 1000) ?? floodNote(f);
  if (note.length < ISSUE_NOTE_MIN) errors.push("Say what it is in the note");
  return errors.length ? { ok: false, errors } : { ok: true, value: { severity, cost, months, phase, note } };
}

/** The checklist entry: an allowance with no figures yet is "Needs review", as with documents (C1). */
export function floodEntry(f: Flood, d: FloodDecision, was: ChecklistEntry | undefined): ChecklistEntry | null {
  const action = floodCheckAction(f, was);
  if (!action) return null;
  if (action === "note") {
    const before = was?.n?.trim() ?? "";
    return { ...was!, n: [before, before.includes(d.note) ? "" : d.note].filter(Boolean).join(" ").slice(0, 1000) };
  }
  if (action === "clear") return { s: "Clear / complies", n: d.note };
  if (d.severity === "stop") return { s: "Issue", sev: "stop", n: d.note };
  const e: ChecklistEntry = { s: "Issue", sev: "allow", n: d.note, cost: d.cost, months: d.months, phase: d.phase };
  if (floodNeedsCost(f) && !(d.cost !== null && d.cost > 0)) return { s: "Needs review", n: d.note };
  return allowanceOf(FLOOD_ITEM, e) ? e : { s: "Needs review", n: d.note };
}

/** Writes the flood fact and the checklist item. A certificate's fact can't be replaced by a person's map record. */
export function planFlood(bundle: SiteBundle, f: Flood, d: FloodDecision, ctx: { userId: string; at: string; runId?: string | null; source?: string; sourceUrl?: string | null }): { patch: Record<string, unknown>; bundle: SiteBundle } | { refused: string } {
  const site = bundle.site;
  const facts = readFacts(site.facts);
  const had = readFlood(bundle);
  const authority: Authority = f.from === "flood_certificate" ? "flood_certificate" : "user";
  if (had && had.entry.authority === "flood_certificate" && authority !== "flood_certificate") return { refused: "A council flood certificate is on file; it outranks a record of the map. Upload a newer certificate instead." };
  if (had && had.value.from === "flood_certificate" && authority === "flood_certificate" && had.value.date && f.date && f.date < had.value.date) return { refused: `The certificate on file (${had.value.date}) is newer than this one.` };
  const source = ctx.source ?? `${f.from === "flood_certificate" ? "Council flood certificate" : "Council flood map"}${f.date ? ` ${f.date}` : ""}`;
  facts.flood = { value: f as unknown as Json, source, sourceUrl: ctx.sourceUrl ?? null, authority, accepted: true, runId: ctx.runId ?? null, at: ctx.at, by: ctx.userId };
  const patch: Record<string, unknown> = { facts: writeFacts(facts) };
  const checks = readChecks(site.checks);
  const entry = floodEntry(f, d, checks[FLOOD_ITEM]);
  if (entry) {
    patch.checks = { ...checks, [FLOOD_ITEM]: entry };
    const meta = readFieldMeta(site.field_meta);
    meta.checks[FLOOD_ITEM] = { source, sourceUrl: ctx.sourceUrl ?? null, accepted: true, runId: ctx.runId ?? null, at: ctx.at, authority };
    patch.field_meta = writeFieldMeta(meta);
  }
  return { patch, bundle: { ...bundle, site: { ...site, ...patch } as typeof site } };
}

/** The flood fact as a hazard map for the pathway land tests: it outranks the s10.7 for flood. */
export function floodLand(f: Flood | null): MapLand | null {
  if (!f) return null;
  const by = f.from === "flood_certificate" ? "the council flood certificate" : "the council's flood map";
  if (affected(f)) return { status: "found", classes: [f.hazard ? HAZARD_TEXT[f.hazard] : f.overland === "affected" && f.mapping !== "affected" ? "Overland flow" : "Flood affected"], ...(f.from === "flood_certificate" ? { certificate: true as const } : {}), by };
  if (clear(f)) return { status: "not found", classes: [], ...(f.from === "flood_certificate" ? { certificate: true as const } : {}), by };
  return null;
}

/* ------------------------------------------------------------------ */
/* Into the pathway evaluator                                           */
/* ------------------------------------------------------------------ */

/** The evaluator's survey and lot inputs from the site's facts; nothing when there are none. */
export function evidenceExtras(bundle: Pick<SiteBundle, "site">): Pick<PathwaySite, "streetLots" | "streetSurvey" | "lots" | "lotFrontages" | "lotsConfirmed"> {
  const out: Pick<PathwaySite, "streetLots" | "streetSurvey" | "lots" | "lotFrontages" | "lotsConfirmed"> = {};
  const street = readStreetLots(bundle);
  if (street) {
    const counted = street.value.lots.filter((l) => l.counts).map((l) => ({ area: l.area, frontage: l.frontage }));
    if (counted.length) {
      out.streetLots = counted;
      out.streetSurvey = { street: street.value.street, checkedAt: street.value.checkedAt };
    }
  }
  const proposed = readProposedLots(bundle);
  if (proposed) {
    out.lots = [proposed.value.lots[0].area, proposed.value.lots[1].area];
    out.lotFrontages = [proposed.value.lots[0].frontage, proposed.value.lots[1].frontage];
    out.lotsConfirmed = proposed.value.accepted;
  }
  return out;
}

export type PatternLine = { option: string; state: string; test: string; result: PathwayTest["result"]; detail: string; note: string | null; pattern: PathwayTest["pattern"] | null };

/** The lot-pattern tests of every option that has them, for the before and after. */
export function patternLines(ev: PathwayEvaluation | null): PatternLine[] {
  if (!ev || ev.state !== "evaluated") return [];
  return ev.options.flatMap((o) => o.tests.filter((t) => t.pattern || /^(lot_pattern|street_lots)_/.test(t.id)).map((t) => ({ option: o.label, state: o.state, test: t.label, result: t.result, detail: t.detail, note: t.note, pattern: t.pattern ?? null })));
}

const n1 = (v: number) => v.toLocaleString("en-AU", { maximumFractionDigits: 2 });

/** The line under a lot-pattern test: what the street looks like, or that there's no survey yet. */
export function patternText(t: Pick<PathwayTest, "measure" | "pattern">): string | null {
  const p = t.pattern;
  if (!p) return null;
  if (p.basis === "precedents") return "No street lot survey yet: the limit is the smallest lot approved in precedents. Survey the street on Prior to offer.";
  const unit = t.measure === "lot" ? " m²" : " m";
  const street = p.street ? p.street.toLowerCase().replace(/(^|\s)([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase()) : "the street";
  const yours = p.atOrBelow === null ? "" : `; ${p.atOrBelow === 0 ? "yours is smaller than every one" : `yours is no bigger than ${p.atOrBelow} of them`}`;
  return `${street}${p.checkedAt ? `, surveyed ${p.checkedAt}` : ""}: ${p.count} lots counted, median ${n1(p.median!)}${unit}, lower quartile ${n1(p.lowerQuartile!)}${unit}${yours}.`;
}

/* ------------------------------------------------------------------ */
/* The flood row on Prior to offer                                      */
/* ------------------------------------------------------------------ */

export type FloodLine = { label: string; text: string; state: "affected" | "clear" | "open"; source?: string | null; sourceUrl?: string | null };

/**
 * What each source says about flooding, strongest last: the Planning Portal's
 * LEP map, an applied s10.7, then the council's own mapping. The row is done
 * only once the council's mapping is answered: the s10.7 alone doesn't settle
 * overland flow.
 */
export function floodLines(bundle: Pick<SiteBundle, "site" | "planning">, layerStatus: "found" | "not found" | "failed" | null): { lines: FloodLine[]; done: boolean } {
  const lep: FloodLine =
    layerStatus === "found"
      ? { label: "LEP flood planning map", text: "Found on map", state: "affected" }
      : layerStatus === "not found"
        ? { label: "LEP flood planning map", text: "Not affected per map (confirm via s10.7)", state: "clear" }
        : layerStatus === "failed"
          ? { label: "LEP flood planning map", text: "Couldn't check — the map didn't load. Look up again.", state: "open" }
          : { label: "LEP flood planning map", text: "Not looked up yet", state: "open" };
  const cert = readCertificate(bundle.site.facts);
  const c = cert?.findings.flood;
  const s107: FloodLine = c
    ? { label: "s10.7 certificate", text: `${c.status === "affected" ? "Flood related development controls apply" : "Not affected"}${c.class ? ` (${c.class})` : ""}${cert?.date ? `, dated ${cert.date}` : ""}`, state: c.status === "affected" ? "affected" : "clear" }
    : { label: "s10.7 certificate", text: "Not applied yet", state: "open" };
  const f = readFlood(bundle);
  const council: FloodLine = f
    ? { label: f.value.from === "flood_certificate" ? "Council flood certificate" : "Council flood map", text: floodNote(f.value), state: affected(f.value) ? "affected" : clear(f.value) ? "clear" : "open", source: f.entry.source, sourceUrl: f.entry.sourceUrl }
    : { label: "Council flood mapping and overland flow", text: "To do: upload a council flood certificate, or record what the council's map shows", state: "open" };
  return { lines: [lep, s107, council], done: !!f && council.state !== "open" };
}


/** The site's street key for precedents: the NSW address the lookup matched, else the site's own address. */
export function siteStreetKey(bundle: Pick<SiteBundle, "site" | "planning">): string | null {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning!.step_planning : null;
  const lookup = step && isObj(step.lookup) ? step.lookup : null;
  const matched = lookup && isObj(lookup.address) && typeof lookup.address.matched === "string" ? lookup.address.matched : null;
  return (matched ? streetKeyOf(matched) : null) ?? (bundle.site.address ? streetKeyOf(bundle.site.address) : null);
}

/** The flood layer's status in the stored planning lookup, or null when there's none. */
export function floodLayerStatus(bundle: Pick<SiteBundle, "planning">): "found" | "not found" | "failed" | null {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning!.step_planning : null;
  const lookup = step && isObj(step.lookup) ? step.lookup : null;
  const layers = lookup && Array.isArray(lookup.layers) ? lookup.layers : [];
  const flood = layers.find((l) => isObj(l) && l.key === "flood");
  const status = isObj(flood) ? flood.status : null;
  return status === "found" || status === "not found" || status === "failed" ? status : null;
}
