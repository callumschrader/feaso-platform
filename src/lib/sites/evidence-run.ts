/**
 * Saving site evidence on Prior to offer (Package C2b): the street lot
 * survey, the proposed lots and a record of the council's flood map.
 * Database-taking, tested against staging. The caller's RLS client does every
 * write, so the database decides who may (whoever may edit the site).
 *
 * Every save is worked out again on the server from freshly loaded data (the
 * browser sends only the form), shown first as before and after, guarded by
 * the version token and the row's updated_at, and ends by refreshing the
 * results and the Sites list block (the recommendation can move).
 * The survey itself reads only free public NSW services and writes nothing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FetchFn } from "../planning/arcgis.ts";
import type { Frontage } from "../planning/boundaries.ts";
import type { Pt } from "../planning/plane.ts";
import { fetchStreetSurvey } from "../planning/street-survey.ts";
import { sydneyDay } from "../rules/label.ts";
import { figuresOf, type Figures } from "./document-run.ts";
import { versionToken } from "./edit.ts";
import { readFacts, writeFacts, type FactKey } from "./facts.ts";
import { loadSiteBundle } from "./load.ts";
import { storedAnalysis } from "./planning-view.ts";
import { contributionFlags } from "./contributions.ts";
import { planAnswer } from "./contributions-plan.ts";
import { contributionsPlanOf, pathwayEvaluation } from "./pathways.ts";
import { CONFLICT, guardedUpdate, loadForEdit, refreshResults, runSave, type Actor, type SaveResult } from "./save.ts";
import {
  parseFlood,
  parseFloodDecision,
  parseProposedLots,
  parseStreetLots,
  patternLines,
  planFlood,
  proposedWarnings,
  streetAuthority,
  streetSource,
  type PatternLine,
  type StreetLots,
} from "./site-evidence.ts";
import { planBydaDone, planPole, type ServicesPlan } from "./services.ts";
import type { Json, SiteBundle } from "./types.ts";

export type Fail = Extract<SaveResult, { ok: false }>;
export const fail = (error: string, errors?: string[]): Fail => ({ ok: false, error, ...(errors ? { errors } : {}) });
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export type EvidenceFigures = Figures & { pattern: PatternLine[] };
export type EvidencePreview = { ok: true; before: EvidenceFigures; after: EvidenceFigures; notes: string[] };

/** The figures above Save: C1's four, and the lot-pattern tests of every option. */
export function evidenceFigures(bundle: SiteBundle, now: Date): EvidenceFigures {
  return { ...figuresOf(bundle, now), pattern: patternLines(pathwayEvaluation(bundle, sydneyDay(now))) };
}

/** The site as the person saw it, fresh, with its planning lookup. */
export async function fresh(db: SupabaseClient, actor: Actor, siteId: string, token: string): Promise<{ ok: true; bundle: SiteBundle } | Fail> {
  const loaded = await loadForEdit(db, actor, siteId, token);
  if (!loaded.ok) return loaded.result as Fail;
  const full = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!full || versionToken(full) !== token) return fail(CONFLICT);
  return { ok: true, bundle: full };
}

const withFacts = (bundle: SiteBundle, facts: ReturnType<typeof readFacts>): SiteBundle => ({ ...bundle, site: { ...bundle.site, facts: writeFacts(facts) } });

export async function write(db: SupabaseClient, bundle: SiteBundle, patch: Record<string, unknown>, now: Date): Promise<SaveResult> {
  if (!(await guardedUpdate(db, "sites", bundle.site.id, bundle.site.updated_at, patch))) return fail(CONFLICT);
  await refreshResults(db, bundle.site.id, now);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Street lot survey                                                    */
/* ------------------------------------------------------------------ */

const NO_LOOKUP = "Look up planning first: the survey starts from the site's boundary and street.";

/** The site's boundary and primary frontage, from its planning lookup. */
function siteGeometry(bundle: SiteBundle): { rings: Pt[][]; front: Frontage } | null {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning!.step_planning : null;
  const lookup = step && isObj(step.lookup) ? step.lookup : null;
  const property = lookup && isObj(lookup.property) ? lookup.property : null;
  const rings = property && Array.isArray(property.rings) ? (property.rings as unknown as Pt[][]) : null;
  const analysis = storedAnalysis(lookup && isObj(lookup.site) ? lookup.site.analysis : null);
  const front = analysis?.frontages.find((f) => f.role === "primary") ?? null;
  return rings?.length && front ? { rings, front } : null;
}

/** Surveys the street from the cadastre (free). Writes nothing: the person reviews it, then saves. */
export async function surveyStreetLots(db: SupabaseClient, actor: Actor, siteId: string, token: string, fetchFn: FetchFn, now = new Date()): Promise<({ ok: true; survey: StreetLots }) | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const geo = siteGeometry(f.bundle);
    if (!geo) return fail(NO_LOOKUP);
    const r = await fetchStreetSurvey(fetchFn, { street: geo.front.road, site: { rings: geo.rings, front: geo.front } });
    if (r.status === "failed") return fail("The NSW cadastre didn't answer. Try again in a minute.");
    if (!r.survey || !r.survey.lots.length) return fail(r.error ?? r.survey?.notes[0] ?? `No properties found along ${geo.front.road}.`);
    return { ok: true as const, survey: { street: r.survey.street, alongM: r.survey.alongM, checkedAt: sydneyDay(now), lots: r.survey.lots, notes: r.survey.notes } };
  });
}

function planStreet(bundle: SiteBundle, raw: unknown, actor: Actor, now: Date): { ok: true; bundle: SiteBundle; value: StreetLots } | Fail {
  const p = parseStreetLots(raw);
  if (!p.ok) return fail("Check the survey.", p.errors);
  const facts = readFacts(bundle.site.facts);
  facts.streetLots = { value: p.value as unknown as Json, source: streetSource(p.value), sourceUrl: null, authority: streetAuthority(p.value), accepted: true, runId: null, at: now.toISOString(), by: actor.userId };
  return { ok: true, bundle: withFacts(bundle, facts), value: p.value };
}

export function previewStreetLots(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planStreet(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return { ok: true as const, before: evidenceFigures(f.bundle, now), after: evidenceFigures(p.bundle, now), notes: [] };
  });
}

export function saveStreetLots(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planStreet(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return write(db, f.bundle, { facts: p.bundle.site.facts }, now);
  });
}

/* ------------------------------------------------------------------ */
/* Proposed lots                                                        */
/* ------------------------------------------------------------------ */

function planLots(bundle: SiteBundle, raw: unknown, actor: Actor, now: Date): { ok: true; bundle: SiteBundle; notes: string[] } | Fail {
  const p = parseProposedLots(raw);
  if (!p.ok) return fail("Check the lots.", p.errors);
  const facts = readFacts(bundle.site.facts);
  const source = `${p.value.authority === "plan" ? "Subdivision plan" : "Entered by hand"}: ${p.value.lots.map((l) => `${l.area} m² / ${l.frontage} m`).join(" and ")}`;
  facts.proposedLots = { value: p.value.lots as unknown as Json, source, sourceUrl: null, authority: p.value.authority, accepted: p.value.accepted, runId: null, at: now.toISOString(), by: actor.userId };
  return { ok: true, bundle: withFacts(bundle, facts), notes: proposedWarnings(p.value, bundle.site.site_area_m2, bundle.site.frontage_m) };
}

export function previewProposedLots(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planLots(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return { ok: true as const, before: evidenceFigures(f.bundle, now), after: evidenceFigures(p.bundle, now), notes: p.notes };
  });
}

export function saveProposedLots(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planLots(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return write(db, f.bundle, { facts: p.bundle.site.facts }, now);
  });
}

/** Removes the survey or the proposed lots: the tests go back to the precedents and equal halves. */
export function removeEvidence(db: SupabaseClient, actor: Actor, siteId: string, token: string, key: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    if (key !== "streetLots" && key !== "proposedLots") return fail("Nothing to remove.");
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const facts = readFacts(f.bundle.site.facts);
    if (!facts[key as FactKey]) return { ok: true as const };
    delete facts[key as FactKey];
    return write(db, f.bundle, { facts: writeFacts(facts) }, now);
  });
}

/* ------------------------------------------------------------------ */
/* Flood: a record of the council's map                                 */
/* ------------------------------------------------------------------ */

function planMap(bundle: SiteBundle, raw: unknown, actor: Actor, now: Date): { ok: true; bundle: SiteBundle; patch: Record<string, unknown> } | Fail {
  const r = isObj(raw) ? raw : {};
  const flood = parseFlood({ ...(isObj(r.flood) ? r.flood : {}), from: "council_map" });
  if (!flood.ok) return fail("Check the flood record.", flood.errors);
  if (flood.value.date && flood.value.date > sydneyDay(now)) return fail("Check the flood record.", ["The day the map was checked can't be in the future"]);
  const decision = parseFloodDecision(r.decision, flood.value);
  if (!decision.ok) return fail("Check the checklist item.", decision.errors);
  const link = typeof r.link === "string" && /^https:\/\/\S{4,990}$/i.test(r.link.trim()) ? r.link.trim() : null;
  if (typeof r.link === "string" && r.link.trim() && !link) return fail("Check the flood record.", ["The link must start with https://"]);
  const p = planFlood(bundle, flood.value, decision.value, { userId: actor.userId, at: now.toISOString(), sourceUrl: link });
  if ("refused" in p) return fail(p.refused);
  return { ok: true, bundle: p.bundle, patch: p.patch };
}

export function previewFloodMap(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planMap(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return { ok: true as const, before: evidenceFigures(f.bundle, now), after: evidenceFigures(p.bundle, now), notes: [] };
  });
}

export function saveFloodMap(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planMap(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return write(db, f.bundle, p.patch, now);
  });
}

/* ------------------------------------------------------------------ */
/* Services (D4): the council's pole check, and Before You Dig done     */
/* ------------------------------------------------------------------ */

const checked = (p: ServicesPlan): Extract<ServicesPlan, { ok: true }> | Fail => (p.ok ? p : fail(p.errors.join(". "), p.errors));
const planOf = (bundle: SiteBundle, raw: unknown, actor: Actor, now: Date) => checked(planPole(bundle, raw, { userId: actor.userId, at: now.toISOString(), today: sydneyDay(now) }));

export function previewPole(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planOf(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    return { ok: true as const, before: evidenceFigures(f.bundle, now), after: evidenceFigures(p.bundle, now), notes: p.notes };
  });
}

export function savePole(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = planOf(f.bundle, raw, actor, now);
    return p.ok ? write(db, f.bundle, p.patch, now) : p;
  });
}

export function saveBydaDone(db: SupabaseClient, actor: Actor, siteId: string, token: string, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = checked(planBydaDone(f.bundle, sydneyDay(now)));
    return p.ok ? write(db, f.bundle, p.patch, now) : p;
  });
}

/* ------------------------------------------------------------------ */
/* Which of the council's contributions plans applies (D5d)              */
/* ------------------------------------------------------------------ */

const answered = (bundle: SiteBundle, raw: unknown, actor: Actor, now: Date) => {
  const p = planAnswer(bundle, contributionsPlanOf(bundle), raw, { userId: actor.userId, at: now.toISOString(), today: sydneyDay(now) });
  return p.ok ? p : fail(p.errors.join(". "), p.errors);
};

export function previewPlan(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = answered(f.bundle, raw, actor, now);
    if (!p.ok) return p;
    const notes = contributionFlags(p.bundle).filter((x) => x.kind === "plan").map((x) => x.text);
    return { ok: true as const, before: evidenceFigures(f.bundle, now), after: evidenceFigures(p.bundle, now), notes };
  });
}

/** Saves the answer only: the contributions list, and so the feasibility, changes when a person saves the list. */
export function savePlan(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const p = answered(f.bundle, raw, actor, now);
    return p.ok ? write(db, f.bundle, { facts: p.bundle.site.facts }, now) : p;
  });
}
