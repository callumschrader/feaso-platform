/**
 * Publishing a council draft, going back to an earlier version, withdrawing
 * and cancelling (Package D5d). Database-taking, tested against staging.
 * Admins only: the caller's own client does every write, so the database
 * decides too. No NSW or Claude calls.
 *
 * Two steps, always: `previewPublish` shows every site before and after with
 * a fingerprint, and `publish` refuses unless nothing in it has moved.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayText, sydneyDay } from "../rules/label.ts";
import { addMonths, checkOf, isDate, readPackChecks, RECHECK_MONTHS, withNewer, withPackCheck } from "../rules/pack-checks.ts";
import { PACKS } from "../rules/packs.ts";
import type { RulePack } from "../rules/types.ts";
import { storedPacks } from "../rules/versions.ts";
import { siteImpact, sortImpacts, type SiteImpact } from "../sites/pack-impact.ts";
import { loadSiteBundle } from "../sites/load.ts";
import { applyRecalc, planRecalc } from "../sites/recalc.ts";
import { runSave, type Actor } from "../sites/save.ts";
import { BUSY, DRAFT_CONFLICT, loadDraft, NO_DRAFT, PUBLISHED, working, type LoadedDraft } from "./draft-run.ts";
import { evidenceOf, fingerprint, inForceOn, nextVersion, noteOf, overtaken, refusals, storedCopy, type Target, type VersionRow } from "./publish.ts";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const AGAIN = "Something went wrong. Try again.";
const ADMINS = "Only Admins can publish council rules.";
export const MOVED = "Something has changed since the before and after was worked out. Look at it again.";
const ROW = "id, org_id, pack_id, version, starts_on, pack, note, restored_from, published_by, created_at";

export async function loadVersions(db: SupabaseClient, orgId: string): Promise<VersionRow[] | null> {
  const r = await db.from("rule_pack_versions").select(ROW).eq("org_id", orgId).order("version", { ascending: false });
  if (r.error) console.error("rule pack versions failed:", r.error.code);
  return r.error ? null : (r.data as unknown as VersionRow[]);
}

/** Changes the organisation's pack checks, against whatever the defaults are now. */
export async function changeDefaults(db: SupabaseClient, orgId: string, change: (defaults: unknown) => Record<string, unknown>): Promise<boolean> {
  for (let n = 0; n < 4; n++) {
    const org = await db.from("organisations").select("defaults, updated_at").eq("id", orgId).single();
    if (org.error) return false;
    const next = change(org.data.defaults);
    if (JSON.stringify(next) === JSON.stringify(org.data.defaults)) return true;
    const w = await db.from("organisations").update({ defaults: next }).eq("id", orgId).eq("updated_at", org.data.updated_at).select("id");
    if (w.error) return false;
    if (w.data.length) return true;
  }
  return false;
}

/** `raw`: `{ draft, startsOn, recheckBy }`, or `{ pack, back: version }`, `{ pack, withdraw: true }`, `{ pack, cancel: true }`, all from today. */
type Worked = { target: Target; rows: VersionRow[]; defaults: unknown; draft: LoadedDraft | null; print: string; problems: string[]; name: string };

async function workOut(db: SupabaseClient, actor: Actor, raw: unknown, now: Date): Promise<Worked | Fail> {
  if (actor.role !== "admin") return fail(ADMINS);
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const today = sydneyDay(now);
  const [rows, org] = await Promise.all([loadVersions(db, actor.orgId), db.from("organisations").select("defaults").eq("id", actor.orgId).single()]);
  if (!rows || org.error) return fail(AGAIN);
  const done = (target: Target, name: string, draft: LoadedDraft | null, more: string[] = []): Worked => ({ target, rows, defaults: org.data.defaults, draft, name, problems: [...more, ...refusals(target, rows, today)], print: fingerprint(target, rows, draft?.draft.updated_at ?? null) });

  if (o.draft) {
    const l = await loadDraft(db, actor, String(o.draft), now);
    if (!l) return fail(NO_DRAFT);
    if (l.draft.status !== "open") return fail(PUBLISHED);
    const pack = l.worked.pack;
    if (!l.worked.ready || !pack) return fail("This draft isn't ready to publish: see \"Still to do\".");
    if (await working(db, l.draft.id, now)) return fail(BUSY);
    const startsOn = isDate(o.startsOn) ? o.startsOn : "";
    if (!startsOn) return fail("Give the day it starts.");
    if (o.recheckBy && !isDate(o.recheckBy)) return fail("Give the recheck date as a day, or clear it.");
    const recheckBy = isDate(o.recheckBy) ? o.recheckBy : null;
    const version = nextVersion(rows, pack.id);
    const live = !l.draft.base_pack_id && (PACKS.some((p) => p.id === pack.id) || inForceOn(rows, startsOn).some((r) => r.pack_id === pack.id && r.pack));
    return done({ packId: pack.id, version, startsOn, pack: storedCopy(pack, version, recheckBy), restoredFrom: null }, pack.name, l, live ? [`${pack.name} already has rules. Start an update of them instead`] : []);
  }

  const packId = typeof o.pack === "string" ? o.pack : "";
  const file = PACKS.find((p) => p.id === packId && p.kind === "council") ?? null;
  const mine = rows.filter((r) => r.pack_id === packId);
  if (!mine.length) return fail("There's no published version of these rules.");
  const live = inForceOn(rows, today).find((r) => r.pack_id === packId) ?? null;
  const waiting = overtaken(rows, packId, today);
  const version = nextVersion(rows, packId);
  const source = o.cancel ? live : typeof o.back === "number" ? (mine.find((r) => r.version === o.back && r.pack) ?? null) : null;
  if (o.cancel && !waiting.length) return fail("Nothing is scheduled.");
  if (typeof o.back === "number" && !source && o.back !== file?.version) return fail("That version isn't here.");
  if (o.withdraw && file) return fail(`Go back to version ${file.version} instead: it's built in.`);
  if (!o.cancel && !o.withdraw && typeof o.back !== "number") return fail(AGAIN);
  // Withdrawn, or back to the built-in file: a row with no pack.
  const pack = source?.pack ? storedCopy(source.pack, version, source.pack.recheckBy) : null;
  const same = !waiting.length && (pack ? source === live : !live?.pack);
  if (same) return fail("That's already in use.");
  return done({ packId, version, startsOn: today, pack, restoredFrom: pack ? source!.version : null }, pack?.name ?? file?.name ?? mine.find((r) => r.pack)?.pack?.name ?? packId, null);
}
const failed = (v: Worked | Fail): v is Fail => (v as Fail).ok === false;

/** The new version repeats an earlier one, so what was found about that one holds for it too. */
function withCopiedCheck(defaults: unknown, t: Target): unknown {
  const check = t.restoredFrom !== null ? checkOf(readPackChecks(defaults), t.packId, t.restoredFrom) : null;
  if (!check) return checkOf(readPackChecks(defaults), t.packId, t.version) && t.pack ? withPackCheck(defaults, t.packId, t.version, null) : defaults;
  return withPackCheck(defaults, t.packId, t.version, check);
}

export type Preview = { ok: true; name: string; version: number; startsOn: string; withdrawn: boolean; problems: string[]; warnings: string[]; sites: SiteImpact[]; print: string };

async function pool<T, R>(list: readonly T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let n = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (n < list.length) {
      const i = n++;
      out[i] = await fn(list[i]);
    }
  }));
  return out;
}

export async function previewPublish(db: SupabaseClient, actor: Actor, raw: unknown, now = new Date()): Promise<Preview | Fail> {
  try {
    const w = await workOut(db, actor, raw, now);
    if (failed(w)) return w;
    const { target: t, rows } = w;
    const warnings = overtaken(rows, t.packId, t.startsOn).map((r) => `Version ${r.version}, due to start on ${dayText(r.starts_on)}, is cancelled by this one.`);
    const today = sydneyDay(now);
    // Both sides on the day it starts, so nothing else due by then is mistaken for its effect.
    const at = t.startsOn > today ? new Date(`${t.startsOn}T02:00:00Z`) : now;
    const packs = (list: readonly VersionRow[], defaults: unknown) => withNewer(storedPacks(list).packs, defaults);
    const live = inForceOn(rows, t.startsOn);
    const before = packs(live, w.defaults);
    const after = packs([...live.filter((r) => r.pack_id !== t.packId), { org_id: actor.orgId, pack_id: t.packId, version: t.version, pack: t.pack } as VersionRow], withCopiedCheck(w.defaults, t));
    const list = await db.from("sites").select("id").eq("org_id", actor.orgId).order("name");
    if (list.error) return fail(AGAIN);
    const sites = w.problems.length
      ? []
      : (await pool(list.data as { id: string }[], 4, async (s) => {
          const bundle = await loadSiteBundle(db, s.id, { includeResearch: true });
          return bundle && siteImpact(bundle, { before, after, packId: t.packId }, at);
        })).filter((x): x is SiteImpact => !!x);
    return { ok: true, name: w.name, version: t.version, startsOn: t.startsOn, withdrawn: !t.pack, problems: w.problems, warnings, sites: sortImpacts(sites), print: w.print };
  } catch (e) {
    console.error("publish preview failed:", e instanceof Error ? e.message : "unknown");
    return fail("The before and after couldn't be worked out. Try again.");
  }
}

export type Published = { ok: true; packId: string; version: number; /** In force already, so sites' list values need refreshing. */ today: boolean; /** Values in doubt may be settled again, so results can move too. */ wasNewer: boolean };

export function publish(db: SupabaseClient, actor: Actor, raw: unknown, print: unknown, now = new Date()): Promise<Published | Fail> {
  return runSave(async () => {
    const w = await workOut(db, actor, raw, now);
    if (failed(w)) return w;
    if (w.print !== print) return fail(MOVED);
    if (w.problems.length) return fail(`Can't be published: ${w.problems.slice(0, 5).join("; ")}.`);
    const { target: t } = w;
    const note = noteOf((raw as { note?: unknown }).note);
    // First, so the version never appears without what's known about it.
    if (!(await changeDefaults(db, actor.orgId, (d) => withCopiedCheck(d, t) as Record<string, unknown>))) return fail(AGAIN);
    const r = w.draft
      ? await db.rpc("publish_council_draft", { p_draft: w.draft.draft.id, p_updated_at: w.draft.draft.updated_at, p_pack_id: t.packId, p_version: t.version, p_starts_on: t.startsOn, p_pack: t.pack, p_evidence: evidenceOf(w.draft.draft.id, w.draft.worked), p_note: note })
      : await db.from("rule_pack_versions").insert({ org_id: actor.orgId, published_by: actor.userId, pack_id: t.packId, version: t.version, starts_on: t.startsOn, pack: t.pack, restored_from: t.restoredFrom, note }).select("id").single();
    if (r.error) {
      console.error("publish failed:", r.error.code);
      return fail(r.error.code === "40001" ? DRAFT_CONFLICT : r.error.code === "23505" ? MOVED : r.error.code === "22023" ? "The start date has passed. Choose today or later." : r.error.code === "42501" ? ADMINS : AGAIN);
    }
    const live = inForceOn(w.rows, t.startsOn).find((x) => x.pack_id === t.packId);
    const was = live?.pack?.version ?? PACKS.find((p) => p.id === t.packId)?.version ?? 0;
    return { ok: true as const, packId: t.packId, version: t.version, today: t.startsOn <= sydneyDay(now), wasNewer: !!checkOf(readPackChecks(w.defaults), t.packId, was)?.newer.length };
  });
}

/** Brings the organisation's saved list values up to date; with `results`, results that are out of date too. Never throws. */
export async function refreshSites(db: SupabaseClient, orgId: string, results: boolean, now = new Date()): Promise<void> {
  try {
    await applyRecalc(db, await planRecalc(db, orgId, now, { listOnly: !results }));
  } catch (e) {
    console.error("refresh after publishing failed:", e instanceof Error ? e.message : "unknown");
  }
}

export const defaultRecheck = (startsOn: string): string => addMonths(startsOn, RECHECK_MONTHS);

/** One stored version or the built-in file, to download. */
export async function packToExport(db: SupabaseClient, actor: Actor, packId: string, version: number): Promise<RulePack | null> {
  if (actor.role !== "admin") return null;
  const row = (await loadVersions(db, actor.orgId))?.find((r) => r.pack_id === packId && r.version === version);
  return row ? row.pack : (PACKS.find((p) => p.id === packId && p.kind === "council" && p.version === version) ?? null);
}
