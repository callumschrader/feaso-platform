/**
 * Saving site edits (Phase 4b-2). Takes the caller's database client: in the
 * app that's the signed-in user's RLS client, so the database permissions are
 * the final gate; tests run it with each role's client against staging.
 *
 * Every save:
 *  1. loads the site as this user (not found → "Site not found");
 *  2. checks they may edit it (Admins; Analysts on sites they created);
 *  3. refuses if the site changed since their page loaded (version token);
 *  4. validates the edit for that tab, then writes, each row guarded by the
 *     updated_at it was read with;
 *  5. recalculates and stores the results.
 * The audit triggers record every insert, update and delete.
 *
 * The writes aren't one transaction: if a later step fails, earlier writes
 * stay and the stored results are simply out of date until the next save.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECKLIST_ITEMS, type Checks } from "../engine/core/checklist.ts";
import { adoptableKeys, certificateKeys, planAdopt, planUndo, type AdoptPlan } from "./adopt.ts";
import { adoptedOf } from "./adopted.ts";
import { canCheckLater, withCheckLater } from "./check-later.ts";
import { pathwayDrift, pathwayEvaluation } from "./pathways.ts";
import { configFor, devTypeOf, productFromJson, type AppDevType } from "./dev-types.ts";
import { applyEdit, parseEdit, parseNewSite, parseVariation, versionToken } from "./edit.ts";
import { blockingItems, canWaiveSales, GATE_OPEN, isWaivable, noGoKeys, parseWaiverReason, siteGates } from "./gates.ts";
import { movesFrom } from "./archive.ts";
import { listBlock, listBlockCurrent, readListBlock, resultsToStore, sinceArchived, type SinceArchived } from "./list-block.ts";
import { isUuid, loadSiteBundle } from "./load.ts";
import { parseKeepBothRequest, parseMergeRequest, planKeepBoth, planMerge } from "./merge-sales.ts";
import { readChecks } from "./engine-request.ts";
import { blankCheckItem, type ResolveItem } from "./to-resolve.ts";
import { evaluateSite, readStoredResults, type StoredResults } from "./results.ts";
import { sydneyDay } from "../rules/label.ts";
import { gatesCrossed, isSiteStatus, modeFor } from "./stages.ts";
import { nearMissKey, nearMissOnFile, nearMissRow, parseNearMissAdd, readNearMisses } from "./near-misses.ts";
import type { FetchFn } from "../planning/arcgis.ts";
import { distanceM } from "../research/comps.ts";
import { propertyKey } from "../research/dedupe.ts";
import { locateSale } from "../research/locate.ts";
import { planHistory } from "./pathway-history.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { HISTORY_COLUMNS, NOT_ENTERED, type PathwayHistoryRow, type Json, type SiteBundle, type SiteRow } from "./types.ts";

export type Actor = { userId: string; orgId: string; role: "admin" | "analyst" | "viewer" };

export type SaveResult = { ok: true } | { ok: false; error: string; errors?: string[] };

/** `since`: what came up while a restored site was archived (A3). */
export type MoveResult = { ok: true; since?: SinceArchived } | Extract<SaveResult, { ok: false }>;

export const CONFLICT = "Someone else changed this site. Reload to see their changes.";
export const NOT_FOUND = "Site not found.";
export const NOT_ALLOWED = "You can't edit this site.";
const FAILED = "Couldn't save. Try again.";
export const NEW_SITE_SOURCE = "Entered on New site";

export const ARCHIVED = "This site is archived (Not proceeding). Restore it to make changes.";

type Access = { site: Pick<SiteRow, "org_id" | "created_by" | "status">; shares?: SiteBundle["shares"] };

/** Admins: every site in their org. Analysts: the sites they created and those shared with them to edit. Viewers: nothing. As private.can_write_site. */
export function mayEdit(actor: Actor, { site, shares }: Access): boolean {
  if (site.org_id !== actor.orgId) return false;
  if (actor.role === "admin") return true;
  return actor.role === "analyst" && (site.created_by === actor.userId || !!shares?.some((s) => s.user_id === actor.userId && s.access === "edit"));
}

/** Why this person can't change the site now; null when they can. An archived site is view only for everyone until it's restored. */
export function editProblem(actor: Actor, at: Access): string | null {
  if (!mayEdit(actor, at)) return NOT_ALLOWED;
  return at.site.status === "not_proceeding" ? ARCHIVED : null;
}

export const canEdit = (actor: Actor, at: Access): boolean => editProblem(actor, at) === null;

export function canCreate(actor: Actor): boolean {
  return actor.role === "admin" || actor.role === "analyst";
}

type Loaded = { ok: true; bundle: SiteBundle } | { ok: false; result: SaveResult };

export async function loadForEdit(db: SupabaseClient, actor: Actor, siteId: string, token: string): Promise<Loaded> {
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: false });
  if (!bundle || bundle.site.org_id !== actor.orgId) return { ok: false, result: { ok: false, error: NOT_FOUND } };
  const problem = editProblem(actor, bundle);
  if (problem) return { ok: false, result: { ok: false, error: problem } };
  if (versionToken(bundle) !== token) return { ok: false, result: { ok: false, error: CONFLICT } };
  return { ok: true, bundle };
}

/** Updates one row only if it's unchanged since it was read. False when nothing was updated. */
export async function guardedUpdate(db: SupabaseClient, table: string, id: string, seenUpdatedAt: string, patch: Record<string, unknown>): Promise<boolean> {
  const res = await db.from(table).update(patch).eq("id", id).eq("updated_at", seenUpdatedAt).select("id");
  if (res.error) throw new SaveError(res.error.code === "23505" ? "A sale at that address and date is already listed." : FAILED, res.error.code);
  return (res.data?.length ?? 0) > 0;
}

export class SaveError extends Error {
  readonly code: string | undefined;
  // No parameter properties: scripts may load this file with Node's type stripping.
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Recalculates and stores the site's results, with the Sites list's block
 * (skipped if the scenario changed meanwhile). `archive` records what's open
 * as the site is set to Not proceeding.
 */
export async function storeResults(db: SupabaseClient, siteId: string, now: Date = new Date(), opts: { archive?: boolean } = {}): Promise<boolean> {
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!bundle?.scenario) return false;
  const results = resultsToStore(bundle, now, opts);
  const res = await db.from("scenarios").update({ results }).eq("id", bundle.scenario.id).eq("updated_at", bundle.scenario.updated_at).select("id");
  return !res.error && (res.data?.length ?? 0) > 0;
}

/** storeResults for work that has already succeeded: a failure is logged, and the results are just out of date. */
export async function refreshResults(db: SupabaseClient, siteId: string, now: Date = new Date(), opts: { archive?: boolean } = {}): Promise<void> {
  try {
    await storeResults(db, siteId, now, opts);
  } catch (e) {
    console.error("results refresh failed:", e instanceof Error ? e.message : "unknown");
  }
}

/**
 * Saves a fresh Sites list block when someone who may edit the site opens it
 * and the saved one is old (the rules, a rule pack or the site changed). Only
 * the block: the saved verdict, margin, max offer and their date stay as they
 * are. Returns the bundle to carry on with, its version included, so the
 * page's token matches what's now saved. Never fails the page.
 */
export async function refreshListBlock(db: SupabaseClient, actor: Actor, bundle: SiteBundle, results: StoredResults | null, now: Date = new Date()): Promise<SiteBundle> {
  const sc = bundle.scenario;
  const stored = readStoredResults(sc?.results);
  if (!sc || !stored || !results || !mayEdit(actor, bundle)) return bundle;
  try {
    if (listBlockCurrent(readListBlock(stored.list), bundle, sydneyDay(now))) return bundle;
    const next = { ...stored, list: listBlock(bundle, results, now) };
    const res = await db.from("scenarios").update({ results: next }).eq("id", sc.id).eq("updated_at", sc.updated_at).select("updated_at");
    const saved = res.data?.[0] as { updated_at: string } | undefined;
    if (res.error || !saved) return bundle;
    return { ...bundle, scenario: { ...sc, results: next as unknown as Json, updated_at: saved.updated_at } };
  } catch (e) {
    console.error("list refresh failed:", e instanceof Error ? e.message : "unknown");
    return bundle;
  }
}

/**
 * Records a change of the recommended pathway, with what moved it (D3), when
 * someone who may edit the site opens it (every save reopens the page). A
 * second person doing the same at once is refused by the unique number.
 * Returns the bundle with the row added. Never fails the page.
 */
export async function recordRecommendation(db: SupabaseClient, actor: Actor, bundle: SiteBundle, ev: PathwayEvaluation | null, now: Date = new Date()): Promise<SiteBundle> {
  if (!mayEdit(actor, bundle)) return bundle;
  try {
    const plan = planHistory(bundle, ev, sydneyDay(now));
    if (!plan) return bundle;
    const res = await db.from("pathway_history").insert({ org_id: bundle.site.org_id, site_id: bundle.site.id, ...plan }).select(HISTORY_COLUMNS).single();
    if (res.error) {
      if (res.error.code !== "23505") console.error("pathway history failed:", res.error.code);
      return bundle;
    }
    return { ...bundle, pathwayHistory: [res.data as unknown as PathwayHistoryRow, ...(bundle.pathwayHistory ?? [])] };
  } catch (e) {
    console.error("pathway history failed:", e instanceof Error ? e.message : "unknown");
    return bundle;
  }
}

/** Runs a save, turning unexpected errors into a plain message (details only in the server log). */
export async function runSave<T = SaveResult>(fn: () => Promise<T>): Promise<T | Extract<SaveResult, { ok: false }>> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof SaveError) {
      if (e.code) console.error("site save failed:", e.code);
      return { ok: false, error: e.message };
    }
    console.error("site save failed:", e instanceof Error ? e.message : "unknown");
    return { ok: false, error: FAILED };
  }
}

/** Saves one tab's edits. */
export function saveEdit(db: SupabaseClient, actor: Actor, siteId: string, token: string, tab: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    // Going back to the rules' answer on permissibility reads the planning lookup (D3).
    const loaded = await (raw && typeof raw === "object" && "permission" in raw ? loadForGate : loadForEdit)(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    // What a tab may change depends on the development type, so parse once the site is loaded.
    const parsed = parseEdit(tab, raw, devTypeOf(bundle) ?? "duplex");
    if (!parsed.ok) return { ok: false, error: "Some values need fixing.", errors: parsed.errors };
    const applied = applyEdit(bundle, parsed.value, { userId: actor.userId, at: now.toISOString() });
    // Only a change someone else made is a conflict; anything else is a value to fix.
    if (applied.issues.length) return { ok: false, error: applied.issues.some((i) => i.includes("someone else")) ? CONFLICT : "Some values need fixing.", errors: applied.issues };

    if (applied.scenarioPatch && bundle.scenario) {
      if (!(await guardedUpdate(db, "scenarios", bundle.scenario.id, bundle.scenario.updated_at, applied.scenarioPatch))) return { ok: false, error: CONFLICT };
    }
    if (applied.sitePatch) {
      if (!(await guardedUpdate(db, "sites", bundle.site.id, bundle.site.updated_at, applied.sitePatch))) return { ok: false, error: CONFLICT };
    }
    if (applied.sales) {
      const { insert, update, remove } = applied.sales;
      if (remove.length) {
        const res = await db.from("sales_evidence").delete().eq("site_id", siteId).in("id", remove).select("id");
        if (res.error) throw new SaveError(FAILED, res.error.code);
        if ((res.data?.length ?? 0) !== remove.length) return { ok: false, error: CONFLICT };
      }
      for (const u of update) {
        if (!(await guardedUpdate(db, "sales_evidence", u.id, u.seenUpdatedAt, u.patch))) return { ok: false, error: CONFLICT };
      }
      if (insert.length) {
        const rows = insert.map((s) => ({ ...s, org_id: bundle.site.org_id, site_id: siteId, source: "manual" }));
        const res = await db.from("sales_evidence").insert(rows).select("id");
        if (res.error) throw new SaveError(res.error.code === "23505" ? "A sale at that address and date is already listed." : FAILED, res.error.code);
      }
    }
    await storeResults(db, siteId, now);
    return { ok: true };
  });
}

/** Sets (entry) or clears (null) a variation sought on a standards test. */
export function setVariation(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  testId: string,
  raw: unknown | null,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const parsed = raw === null ? null : parseVariation(raw);
    if (parsed && !parsed.ok) return { ok: false, error: "Some values need fixing.", errors: parsed.errors };
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    if (!(configFor(devTypeOf(bundle)).variableTests as readonly string[]).includes(testId)) return { ok: false, error: "A variation can't be sought for this test." };
    const current = (bundle.site.variations && typeof bundle.site.variations === "object" && !Array.isArray(bundle.site.variations)
      ? { ...(bundle.site.variations as Record<string, Json>) }
      : {}) as Record<string, Json>;
    if (parsed) {
      // Only for a test that doesn't pass as things stand.
      const test = evaluateSite(bundle, now).standards?.find((t) => t.id === testId);
      if (test?.status === "pass") return { ok: false, error: "This test passes, so no variation is needed." };
      current[testId] = { ...parsed.value, setBy: actor.userId, setAt: now.toISOString() };
    } else {
      delete current[testId];
    }
    if (!(await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, { variations: current }))) return { ok: false, error: CONFLICT };
    await storeResults(db, siteId, now);
    return { ok: true };
  });
}

/**
 * "Same sale – merge" on a Possible duplicate pair (A2b, merge-sales.ts): the
 * kept row gains the links and empty details, the duplicate is deleted, then
 * the address key and (only if the person accepted it) the other's price and
 * date are written. Each step is guarded by the row's updated_at. The audit
 * triggers record the kept row's update (with the changed fields) and the
 * duplicate's delete, each with who did it.
 */
export function mergeSales(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const req = parseMergeRequest(raw);
    if (!req) return { ok: false, error: "Choose which sale to keep." };
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    const plan = planMerge(bundle.sales, req);
    if (!plan.ok) return { ok: false, error: plan.error };

    let seen = plan.keep.updated_at;
    if (Object.keys(plan.before).length) {
      const res = await db.from("sales_evidence").update(plan.before).eq("id", plan.keep.id).eq("updated_at", seen).select("updated_at");
      if (res.error) throw new SaveError(FAILED, res.error.code);
      if (!res.data?.length) return { ok: false, error: CONFLICT };
      seen = res.data[0].updated_at as string;
    }
    const del = await db.from("sales_evidence").delete().eq("id", plan.remove.id).eq("site_id", siteId).eq("updated_at", plan.remove.updated_at).select("id");
    if (del.error) throw new SaveError(FAILED, del.error.code);
    if (!del.data?.length) return { ok: false, error: CONFLICT };
    if (Object.keys(plan.after).length && !(await guardedUpdate(db, "sales_evidence", plan.keep.id, seen, plan.after))) {
      return { ok: false, error: "The sales were merged, but the price couldn't be updated. Reload and check it." };
    }
    await storeResults(db, siteId, now);
    return { ok: true };
  });
}

/**
 * "Not a duplicate – keep both" on a Possible duplicate pair (A2b): each row
 * lists the other in `distinct_from`, so the flag clears and never comes back
 * for that pair (research and lookups never write the column). Both writes are
 * guarded by updated_at and audited by the triggers. Results don't change (the
 * engine doesn't read the column); they're stored again only to keep them current.
 */
export function keepBothSales(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const req = parseKeepBothRequest(raw);
    if (!req) return { ok: false, error: "Choose the two sales to keep apart." };
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const plan = planKeepBoth(loaded.bundle.sales, req);
    if (!plan.ok) return { ok: false, error: plan.error };
    const [first, second] = plan.writes;
    if (!(await guardedUpdate(db, "sales_evidence", first.sale.id, first.sale.updated_at, { distinct_from: first.distinct_from }))) return { ok: false, error: CONFLICT };
    // The first write already clears the flag; the second records the decision on the other row too.
    if (!(await guardedUpdate(db, "sales_evidence", second.sale.id, second.sale.updated_at, { distinct_from: second.distinct_from }))) {
      return { ok: false, error: "Recorded on one of the two sales only. Reload and check." };
    }
    await storeResults(db, siteId, now);
    return { ok: true };
  });
}

export const NEAR_MISS_GONE = "This near miss has changed. Reload the page.";

function nearMissSaleId(siteId: string, runId: string, key: string): string {
  const h = createHash("sha256").update(`${siteId}:${runId}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * "Add as sale…" on a research near miss (research improvements part 2). The
 * person completes the price (and date); the sale arrives as a research sale
 * (source 'claude', licensed, unconfirmed, not used in the price) with its
 * link as the source and the price recorded as entered by hand
 * (field_sources). Editors only; the near miss is read again from the stored
 * run, a sale already on file is refused, and the address is placed on the
 * register for its distance and de-duplication key. Audited by the insert trigger.
 */
export function addNearMissSale(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, fetchFn: FetchFn, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const parsed = parseNearMissAdd(raw, sydneyDay(now));
    if (!parsed.ok) return { ok: false, error: "Some values need fixing.", errors: parsed.errors };
    const add = parsed.value;
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    const run = await db.from("research_runs").select("id, step_claude").eq("id", add.runId).eq("site_id", siteId).eq("kind", "research").maybeSingle();
    if (run.error) throw new SaveError(FAILED, run.error.code);
    const nm = run.data ? readNearMisses(run.data.step_claude as Json)[add.index] : undefined;
    if (!nm || nm.address !== add.address) return { ok: false, error: NEAR_MISS_GONE };

    const located = await locateSale(fetchFn, nm.address, { lotDp: nm.lotDp });
    const key = propertyKey(nm.address, located.placed?.official ?? null);
    const same = nearMissOnFile(nm.address, bundle.sales, located.placed?.official);
    if (same) return { ok: false, error: `This sale is already on file: ${same.address}.` };

    const site = bundle.site;
    const point = located.placed?.point;
    const distance = point && site.lat !== null && site.lng !== null ? distanceM({ lat: site.lat, lng: site.lng }, point) : null;
    const row = nearMissRow(nm, add, { addressKey: key, distanceM: distance, distanceBasis: located.basis }, { orgId: site.org_id, siteId, userId: actor.userId, at: now.toISOString() });
    // The id is fixed by the run and the property, so two adds at the same moment can't both succeed.
    const id = nearMissSaleId(siteId, add.runId, key);
    const res = await db.from("sales_evidence").insert({ id, ...row }).select("id");
    if (res.error) throw new SaveError(res.error.code === "23505" ? `This sale is already on file: ${nm.address}.` : FAILED, res.error.code);
    // Not used in the price, so the results don't change; stored again to keep them current.
    await storeResults(db, siteId, now);
    return { ok: true };
  });
}

export const MAX_IGNORED = 200;

/** Ignores a near miss, or restores it (D1). Stored as a hashed property, so a later run's find of the same one stays ignored too. */
export function setNearMissIgnored(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, ignored: boolean): Promise<SaveResult> {
  return runSave(async () => {
    const r = (raw && typeof raw === "object" ? raw : {}) as { runId?: unknown; index?: unknown; address?: unknown };
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { site } = loaded.bundle;
    if (typeof r.runId !== "string" || !isUuid(r.runId) || typeof r.index !== "number") return { ok: false, error: NEAR_MISS_GONE };
    const run = await db.from("research_runs").select("id, step_claude").eq("id", r.runId).eq("site_id", siteId).eq("kind", "research").maybeSingle();
    if (run.error) throw new SaveError(FAILED, run.error.code);
    const nm = run.data ? readNearMisses(run.data.step_claude as Json)[r.index] : undefined;
    if (!nm || nm.address !== r.address) return { ok: false, error: NEAR_MISS_GONE };
    const key = nearMissKey(siteId, nm.address);
    const was = site.ignored_near_misses ?? [];
    if (was.includes(key) === ignored) return { ok: true };
    const next = ignored ? [...was, key].slice(-MAX_IGNORED) : was.filter((k) => k !== key);
    return (await guardedUpdate(db, "sites", siteId, site.updated_at, { ignored_near_misses: next })) ? { ok: true } : { ok: false, error: CONFLICT };
  });
}

/** Loads the site with its lookup and research (the gates read them), then the usual edit checks. `archived`: a stage move, the one change an archived site takes. */
async function loadForGate(db: SupabaseClient, actor: Actor, siteId: string, token: string, archived = false): Promise<Loaded> {
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!bundle || bundle.site.org_id !== actor.orgId) return { ok: false, result: { ok: false, error: NOT_FOUND } };
  const problem = archived && mayEdit(actor, bundle) ? null : editProblem(actor, bundle);
  if (problem) return { ok: false, result: { ok: false, error: problem } };
  if (versionToken(bundle) !== token) return { ok: false, result: { ok: false, error: CONFLICT } };
  return { ok: true, bundle };
}

export { GATE_OPEN };

/**
 * Moves a site to a stage (Package A2). Forward moves pass every gate on the
 * way (`gatesCrossed`): each item done or waived, and the result calculating.
 * Moving back always works. Not proceeding needs a reason, and records the
 * stage it came from; restoring to that stage passes no gate, and says what
 * has come up since (`since`, A3). The mode follows the stage
 * (Quick screen → quick, later stages → full; Not proceeding keeps it). The
 * mode isn't in the request hash, so the stored results stay current.
 */
export function moveStage(db: SupabaseClient, actor: Actor, siteId: string, token: string, to: string, now = new Date(), reason: unknown = null): Promise<MoveResult> {
  return runSave(async (): Promise<MoveResult> => {
    if (!isSiteStatus(to)) return { ok: false, error: "Unknown stage." };
    const loaded = await loadForGate(db, actor, siteId, token, true);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    if (bundle.site.status === to) return { ok: true };
    const archiving = to === "not_proceeding";
    const restoring = bundle.site.status === "not_proceeding";
    let why: string | null = null;
    if (archiving) {
      const r = parseWaiverReason(reason, "Give a short reason for not proceeding.");
      if (!r.ok) return { ok: false, error: r.error };
      why = r.reason;
    }
    const from = movesFrom(bundle.site);
    let since: SinceArchived | null = null;
    if (restoring || gatesCrossed(from, to).length) {
      const results = evaluateSite(bundle, now);
      const stage = siteGates(bundle, results, sydneyDay(now));
      if (restoring) since = sinceArchived(bundle, results, stage);
      const open = blockingItems(stage.gates, from, to);
      if (open.length) return { ok: false, error: GATE_OPEN, errors: open.map((i) => `${i.label}: ${i.detail}`) };
    }
    const mode = modeFor(to);
    if (mode && bundle.scenario && bundle.scenario.mode !== mode) {
      if (!(await guardedUpdate(db, "scenarios", bundle.scenario.id, bundle.scenario.updated_at, { mode }))) return { ok: false, error: CONFLICT };
    }
    if (!(await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, {
      status: to,
      ...(archiving ? { not_proceeding: { reason: why, from: bundle.site.status, by: actor.userId, at: now.toISOString() } } : restoring ? { not_proceeding: null } : {}),
    }))) return { ok: false, error: CONFLICT };
    if (archiving || restoring) await refreshResults(db, siteId, now, { archive: archiving });
    return since ? { ok: true, since } : { ok: true };
  });
}

/**
 * Waives a gate item with a reason, or withdraws its waiver (reason null).
 * Only waivable items; the `full.sales` waiver (the price override's reason)
 * only when an override is set. Records who and when, on the server, and for
 * a No-go (`offer.verdict`, C3) what it was given for.
 */
export function setWaiver(db: SupabaseClient, actor: Actor, siteId: string, token: string, item: string, reason: unknown | null, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    if (!isWaivable(item)) return { ok: false, error: "This item can't be waived." };
    let parsed: string | null = null;
    if (reason !== null) {
      const r = parseWaiverReason(reason);
      if (!r.ok) return { ok: false, error: r.error };
      parsed = r.reason;
    }
    const noGo = item === "offer.verdict" && parsed !== null;
    const loaded = await (noGo ? loadForGate : loadForEdit)(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    if (parsed !== null && item === "full.sales" && !canWaiveSales(bundle)) {
      return { ok: false, error: 'Use 3 confirmed sales, an appraisal or "Accept, check later" on Sales, or enter your own price there first.' };
    }
    const current = (bundle.site.gate_waivers && typeof bundle.site.gate_waivers === "object" && !Array.isArray(bundle.site.gate_waivers)
      ? { ...(bundle.site.gate_waivers as Record<string, Json>) }
      : {}) as Record<string, Json>;
    if (parsed !== null) {
      const results = noGo ? evaluateSite(bundle, now) : null;
      const waiver: Record<string, Json> = { reason: parsed, by: actor.userId, at: now.toISOString() };
      if (noGo) waiver.covers = noGoKeys(results, siteGates(bundle, results, sydneyDay(now)).resolve);
      current[item] = waiver;
    }
    else delete current[item];
    if (!(await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, { gate_waivers: current }))) return { ok: false, error: CONFLICT };
    return { ok: true };
  });
}

/** A checklist item with no answer, or "Needs review", ready to go on the Check later list. */
function unanswered(bundle: SiteBundle, itemId: string): { item: ResolveItem; bundle: SiteBundle; checks: Checks | null } | null {
  const name = CHECKLIST_ITEMS.find((x) => itemId === `unconfirmed:check:${x}`);
  if (!name) return null;
  const had = readChecks(bundle.site.checks);
  const checks = had[name]?.s === "Needs review" ? { ...had, [name]: { s: "", n: had[name]!.n ?? "" } } : null;
  const next = checks ? { ...bundle, site: { ...bundle.site, checks: checks as unknown as Json } } : bundle;
  const item = blankCheckItem(next, name);
  return item && { item, bundle: next, checks };
}

export const NOT_CHECK_LATER = "Only an unconfirmed value can be left to check later. Reload the page to see what it needs now.";

/**
 * "Accept and check later" (D1), or taking it off the list (`on` false). The
 * item is worked out again here, so nothing that must be settled now (a
 * deal-breaker, a failed test, a difference, a duplicate, or a blank other
 * than a lot size minimum) can be put off. The value stays unconfirmed; only a
 * lot minimum changes the request, where its test reads "Not known" (D3).
 */
export function setCheckLater(db: SupabaseClient, actor: Actor, siteId: string, token: string, itemId: string, on: boolean, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const loaded = await loadForGate(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    const { resolve } = siteGates(bundle, evaluateSite(bundle, now), sydneyDay(now));
    const listed = (on ? resolve.items : resolve.checkLater).find((i) => i.id === itemId);
    // A checklist item with no answer isn't in To resolve (D4). One that "Needs review" counts as answered, so it's blanked and keeps its note.
    const blank = on && !listed ? unanswered(bundle, itemId) : null;
    const item = listed ?? blank?.item;
    if (!item || !canCheckLater(item)) return { ok: false, error: NOT_CHECK_LATER };
    const next = withCheckLater(blank?.bundle ?? bundle, resolve.checkLater, item, on ? { by: actor.userId, at: now.toISOString() } : null);
    if (!(await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, { check_later: next, ...(blank?.checks ? { checks: blank.checks } : {}) }))) return { ok: false, error: CONFLICT };
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/**
 * New site: the site (created_by = the user; private until shared), a quick
 * scenario of the chosen development type (fixed from then on) from the
 * defaults, and its results. Planning controls start empty and unconfirmed;
 * permissibility starts as "Check". If a step fails, the site is deleted again
 * by `cleanup`: only Admins may delete sites through RLS (Package A1), so the
 * app passes one that uses the secret key (`removeHalfMadeSite`).
 */
export const RECOMMENDATION_CHANGED = "The recommendation has changed. Reload the page.";
export const NOT_ADOPTABLE = "This option doesn't pass the planning tests, so it can't be adopted. Reload the page to see why.";
export const MAY_REFUSE = "Tick that you understand the council may refuse the variation certificate.";
export const ALREADY_ADOPTED = "This pathway is already adopted.";
export const NOTHING_ADOPTED = "No pathway is adopted on this site.";

/**
 * Writes an adoption or an undo: the site, then the scenario, then the
 * results. If the scenario was changed in between, the site is put back, so
 * neither row is left half adopted.
 */
async function writePlan(db: SupabaseClient, before: SiteBundle, plan: AdoptPlan, now: Date): Promise<SaveResult> {
  const { site, scenario } = before;
  const res = await db.from("sites").update(plan.sitePatch).eq("id", site.id).eq("updated_at", site.updated_at).select("updated_at");
  if (res.error) throw new SaveError(FAILED, res.error.code);
  const written = res.data?.[0]?.updated_at as string | undefined;
  if (!written) return { ok: false, error: CONFLICT };
  let ok = false;
  let failure: unknown = null;
  try {
    ok = await guardedUpdate(db, "scenarios", scenario!.id, scenario!.updated_at, plan.scenarioPatch);
  } catch (e) {
    failure = e;
  }
  if (!ok) {
    const back = Object.fromEntries(Object.keys(plan.sitePatch).map((k) => [k, site[k as keyof SiteRow] ?? (k === "gate_waivers" ? {} : null)]));
    if (!(await guardedUpdate(db, "sites", site.id, written, back))) console.error("adoption: the site couldn't be put back");
    if (failure) throw failure;
    return { ok: false, error: CONFLICT };
  }
  await storeResults(db, site.id, now);
  return { ok: true };
}

/**
 * Adopts a pathway option (P4). The evaluation is run again here: the
 * recommended option (and any too close to it to call, D2) needs no reason,
 * another that passes needs one, and one that doesn't pass can't be adopted.
 * The sale price stays unless `useAssumed` takes the suggested one.
 */
export function adoptPathway(db: SupabaseClient, actor: Actor, siteId: string, token: string, key: string, reason: unknown | null, now = new Date(), useAssumed = false, /** The person ticked that the council may refuse the variation certificate. */ mayRefuse = false): Promise<SaveResult> {
  return runSave(async () => {
    const loaded = await loadForGate(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const { bundle } = loaded;
    const ev = pathwayEvaluation(bundle, sydneyDay(now));
    const certificate = certificateKeys(ev).includes(key);
    if (ev?.state !== "evaluated" || !adoptableKeys(ev).includes(key)) return { ok: false, error: NOT_ADOPTABLE };
    if (certificate && !mayRefuse) return { ok: false, error: MAY_REFUSE };
    let why: string | null = null;
    const close = ev.close.includes(key);
    if (key !== ev.recommended && !(close && (reason === null || reason === ""))) {
      if (reason === null) return { ok: false, error: RECOMMENDATION_CHANGED };
      const r = parseWaiverReason(reason, "Give a short reason for choosing this option.");
      if (!r.ok) return { ok: false, error: r.error };
      why = r.reason;
    }
    if (adoptedOf(bundle)?.key === key && !pathwayDrift(bundle, ev)) return { ok: false, error: ALREADY_ADOPTED };
    const plan = planAdopt(bundle, ev, key, why, { userId: actor.userId, at: now.toISOString() }, useAssumed);
    return plan ? writePlan(db, bundle, plan, now) : { ok: false, error: NOT_ADOPTABLE };
  });
}

/** Takes an adoption back: what it replaced returns, except values edited since. */
export function undoPathway(db: SupabaseClient, actor: Actor, siteId: string, token: string, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const loaded = await loadForEdit(db, actor, siteId, token);
    if (!loaded.ok) return loaded.result;
    const plan = planUndo(loaded.bundle);
    return plan ? writePlan(db, loaded.bundle, plan, now) : { ok: false, error: NOTHING_ADOPTED };
  });
}

export async function createSite(
  db: SupabaseClient,
  actor: Actor,
  raw: unknown,
  now = new Date(),
  cleanup: (siteId: string) => Promise<unknown> = async (siteId) => db.from("sites").delete().eq("id", siteId),
): Promise<{ ok: true; siteId: string } | { ok: false; error: string; errors?: string[] }> {
  if (!canCreate(actor)) return { ok: false, error: "You can't add sites." };
  const parsed = parseNewSite(raw);
  if (!parsed.ok) return { ok: false, error: "Some values need fixing.", errors: parsed.errors };
  const n = parsed.value;

  const cfg = configFor(n.devType);
  const controls = Object.fromEntries(cfg.controlKeys.map((k) => [k, { value: null, source: NOT_ENTERED, accepted: false }]));
  const site = await db
    .from("sites")
    .insert({
      org_id: actor.orgId,
      created_by: actor.userId,
      name: n.name,
      address: n.address,
      site_area_m2: n.siteArea,
      frontage_m: n.frontage,
      // Typed on the form, not yet checked (4b-3, Q1).
      site_area_accepted: false,
      site_area_source: NEW_SITE_SOURCE,
      frontage_accepted: false,
      frontage_source: NEW_SITE_SOURCE,
      permissibility: "Check",
      controls,
    })
    .select("id")
    .single();
  if (site.error || !site.data) {
    console.error("site create failed:", site.error?.code);
    return { ok: false, error: "Couldn't create the site. Try again." };
  }
  const siteId = site.data.id as string;

  try {
    const org = await db.from("organisations").select("defaults").eq("id", actor.orgId).maybeSingle();
    const defaults = ((org.data as { defaults?: Json } | null)?.defaults ?? null) as Json;
    const product = n.devType === "townhouses" ? { ...cfg.defaultProduct, dwellings: String(n.dwellings) } : cfg.defaultProduct;
    const lines = cfg.productLines(productFromJsonTyped(product, n.devType), n.siteArea, null, defaults);
    const scen = await db
      .from("scenarios")
      .insert({
        org_id: actor.orgId,
        site_id: siteId,
        name: cfg.scenarioName,
        dev_type: n.devType,
        mode: "quick",
        product,
        inputs: { scenario: cfg.defaultExit, ...lines },
      })
      .select("id")
      .single();
    if (scen.error || !scen.data) throw new SaveError("scenario", scen.error?.code);
    const link = await db.from("sites").update({ active_scenario_id: scen.data.id }).eq("id", siteId).select("id");
    if (link.error || !link.data?.length) throw new SaveError("link", link.error?.code);
    await storeResults(db, siteId, now);
    return { ok: true, siteId };
  } catch (e) {
    console.error("site create failed:", e instanceof SaveError ? `${e.message} ${e.code ?? ""}` : "unknown");
    try {
      await cleanup(siteId);
    } catch {
      console.error("site create clean-up failed");
    }
    return { ok: false, error: "Couldn't create the site. Try again." };
  }
}

/**
 * Deletes a site that createSite left half-made. Pass the SECRET-KEY client
 * (server code only): it deletes only that site, in that org, created by that
 * user, and only while it has no active scenario (createSite links it last).
 */
export async function removeHalfMadeSite(adminDb: SupabaseClient, actor: Pick<Actor, "userId" | "orgId">, siteId: string): Promise<boolean> {
  const res = await adminDb
    .from("sites")
    .delete()
    .eq("id", siteId)
    .eq("org_id", actor.orgId)
    .eq("created_by", actor.userId)
    .is("active_scenario_id", null)
    .select("id");
  return !res.error && (res.data?.length ?? 0) === 1;
}

const productFromJsonTyped = (product: Record<string, string>, devType: AppDevType) => productFromJson(product, devType).typed;
