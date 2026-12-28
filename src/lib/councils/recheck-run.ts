/**
 * "Check for updates" (Package D5d; owner, 29 Dec 2026): whether a newer LEP,
 * DCP or contributions plan exists for a council whose rules are in use.
 * Database-taking, tested against staging with a replayed Claude.
 *
 * It runs through an update draft, with "Find the documents" (same cost and
 * spend rules). A newer document found turns the pack's values Unconfirmed;
 * otherwise one click marks the pack checked and sets the next date. The
 * date alone changes nothing. State packs aren't checked here.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripContacts } from "../documents/money.ts";
import { sydneyDay } from "../rules/label.ts";
import { addMonths, checkOf, isDate, nextCheck, readPackChecks, RECHECK_MONTHS, withNewer, withPackCheck, type PackCheck } from "../rules/pack-checks.ts";
import { PACKS } from "../rules/packs.ts";
import type { NewerDocument, RulePack } from "../rules/types.ts";
import { packsOf, storedPacks } from "../rules/versions.ts";
import { runSave, type Actor } from "../sites/save.ts";
import { createDraft, deleteDraft, startSearch, stale, type PaidStart } from "./draft-run.ts";
import { readFinder, type Update } from "./finder.ts";
import { inForceOn, overtaken, type VersionRow } from "./publish.ts";
import { changeDefaults, loadVersions, refreshSites } from "./publish-run.ts";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const AGAIN = "Something went wrong. Try again.";
const ADMINS = "Only Admins can check council rules.";
const GONE = "These rules are no longer in use. Reload the page.";

export type PackState = {
  pack: RulePack;
  /** From the app itself, or published here. */
  builtIn: boolean;
  startsOn: string | null;
  scheduled: { version: number; startsOn: string; withdrawn: boolean }[];
  /** Null: none set. */
  next: string | null;
  due: boolean;
  check: PackCheck | null;
  /** The last search for updates that nobody has settled yet. */
  search: { draftId: string; status: string; error: string | null; at: string; updates: Update[] | null } | null;
  /** A published pack stands in for a built-in one that a release has since changed. */
  fileChanged: number | null;
};

type SearchRow = { id: string; status: string; error: string | null; created_at: string; updated_at: string; result: unknown; draft_id: string; council_drafts: { base_pack_id: string; base_version: number; status: string } };

export async function packStates(db: SupabaseClient, orgId: string, now = new Date()): Promise<{ states: PackState[]; rows: VersionRow[]; stateful: RulePack[] } | null> {
  const [rows, org, searches] = await Promise.all([
    loadVersions(db, orgId),
    db.from("organisations").select("defaults").eq("id", orgId).single(),
    db.from("council_searches").select("id, status, error, created_at, updated_at, result, draft_id, council_drafts!inner(base_pack_id, base_version, status)").eq("org_id", orgId).eq("council_drafts.status", "open").not("council_drafts.base_pack_id", "is", null).order("created_at", { ascending: false }).limit(50),
  ]);
  if (!rows || org.error || searches.error) {
    console.error("council packs failed:", org.error?.code ?? searches.error?.code ?? "versions");
    return null;
  }
  const today = sydneyDay(now);
  const live = inForceOn(rows, today);
  const checks = readPackChecks(org.data.defaults);
  const all = packsOf({ rulePacks: withNewer(storedPacks(live).packs, org.data.defaults) });
  const found = searches.data as unknown as SearchRow[];
  const states = all.filter((p) => p.kind === "council").map((pack): PackState => {
    const row = live.find((r) => r.pack_id === pack.id && r.version === pack.version && r.pack);
    const check = checkOf(checks, pack.id, pack.version);
    const next = nextCheck(pack, checks);
    const s = found.find((x) => x.council_drafts.base_pack_id === pack.id && x.council_drafts.base_version === pack.version);
    const file = PACKS.find((p) => p.id === pack.id);
    const based = row && file ? Math.min(...rows.filter((r) => r.pack_id === pack.id).map((r) => r.version)) - 1 : null;
    return {
      pack, builtIn: !row, startsOn: row?.starts_on ?? null, next, check, due: next !== null && today >= next,
      scheduled: overtaken(rows, pack.id, today).map((r) => ({ version: r.version, startsOn: r.starts_on, withdrawn: !r.pack })),
      search: s && s.id !== check?.search ? { draftId: s.draft_id, at: s.created_at, ...(s.status === "running" && stale(s.updated_at, now) ? { status: "failed", error: "It stopped before finishing. Try again." } : { status: s.status, error: s.error }), updates: readFinder(s.result)?.updates ?? null } : null,
      fileChanged: based !== null && file!.version > based ? file!.version : null,
    };
  });
  return { states, rows, stateful: all.filter((p) => p.kind === "state") };
}

/** Starts the search, in this version's open update draft or a new one. The caller runs it after the response, then `settleCheck`. */
export async function startCheck(db: SupabaseClient, secret: SupabaseClient, actor: Actor, packId: string, now = new Date()): Promise<(Extract<PaidStart, { ok: true }> & { draftId: string }) | Fail> {
  if (actor.role !== "admin") return fail(ADMINS);
  const s = (await packStates(db, actor.orgId, now))?.states.find((x) => x.pack.id === packId);
  if (!s) return fail(GONE);
  const had = await db.from("council_drafts").select("id").eq("org_id", actor.orgId).eq("status", "open").eq("base_pack_id", packId).eq("base_version", s.pack.version).order("created_at").limit(1);
  if (had.error) return fail(AGAIN);
  let draftId = had.data[0]?.id as string | undefined;
  const made = !draftId;
  if (!draftId) {
    const d = await createDraft(db, actor, { packId });
    if (!d.ok) return d;
    draftId = d.id;
  }
  const r = await startSearch(db, secret, actor, draftId, now);
  // Refused, usually by the budget: nothing is left behind.
  if (!r.ok && made) await deleteDraft(db, actor, draftId, now);
  return r.ok ? { ...r, draftId } : r;
}

const newerIn = (updates: readonly Update[] | null): NewerDocument[] => (updates ?? []).filter((u) => u.state === "newer").map(({ kind, title, date, url, note }) => ({ kind, title, date, url, note }));

/** After the search: a newer document is recorded at once, so nobody keeps relying on the old rules. Never throws. */
export async function settleCheck(db: SupabaseClient, actor: Actor, packId: string, searchId: string, now = new Date()): Promise<boolean> {
  try {
    const r = await db.from("council_searches").select("result, council_drafts!inner(base_pack_id, base_version)").eq("id", searchId).maybeSingle();
    const row = r.data as unknown as { result: unknown; council_drafts: { base_pack_id: string; base_version: number } } | null;
    const newer = newerIn(readFinder(row?.result)?.updates ?? null);
    if (!row || row.council_drafts.base_pack_id !== packId || !newer.length) return false;
    const version = row.council_drafts.base_version;
    const pack = (await packStates(db, actor.orgId, now))?.states.find((x) => x.pack.id === packId)?.pack;
    const saved = await changeDefaults(db, actor.orgId, (d) => {
      const was = checkOf(readPackChecks(d), packId, version);
      return withPackCheck(d, packId, version, { checkedOn: sydneyDay(now), by: actor.userId, next: was ? was.next : pack?.version === version ? pack.recheckBy : null, newer, note: null, search: searchId });
    });
    if (saved) await refreshSites(db, actor.orgId, true, now);
    return saved;
  } catch (e) {
    console.error("check for updates failed:", e instanceof Error ? e.message : "unknown");
    return false;
  }
}

/**
 * "Mark as checked". `raw`: `{ next, note }`. After a search that found
 * nothing newer it's one click; with a newer document found, or no search at
 * all, it needs the reason. The check's own draft goes if nothing was added.
 */
export function markChecked(db: SupabaseClient, actor: Actor, packId: string, raw: unknown, now = new Date()): Promise<{ ok: true; wasNewer: boolean } | Fail> {
  return runSave(async () => {
    if (actor.role !== "admin") return fail(ADMINS);
    const s = (await packStates(db, actor.orgId, now))?.states.find((x) => x.pack.id === packId);
    if (!s) return fail(GONE);
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const today = sydneyDay(now);
    const next = o.next === undefined ? addMonths(today, RECHECK_MONTHS) : o.next === null || o.next === "" ? null : o.next;
    if (next !== null && !(isDate(next) && next > today)) return fail("The next recheck date has to be after today.");
    const note = typeof o.note === "string" ? stripContacts(o.note, 300) : "";
    if (s.search?.status === "running") return fail("The search is still running.");
    const clear = !!s.search?.updates && !newerIn(s.search.updates).length && !s.check?.newer.length;
    if (!clear && note.length < 3) return fail(s.check?.newer.length ? "Say why the newer document doesn't change these rules." : "Say how you checked, or run Check for updates first.");
    const searchId = s.search ? await db.from("council_searches").select("id").eq("draft_id", s.search.draftId).order("created_at", { ascending: false }).limit(1) : null;
    const entry = { checkedOn: today, by: actor.userId, next: next as string | null, newer: [], note: note || null, search: (searchId?.data?.[0]?.id as string | undefined) ?? s.check?.search ?? null };
    if (!(await changeDefaults(db, actor.orgId, (d) => withPackCheck(d, packId, s.pack.version, entry)))) return fail(AGAIN);
    if (s.search) {
      const d = await db.from("council_drafts").select("decisions, decided, council_documents(id), council_reads(id)").eq("id", s.search.draftId).maybeSingle();
      const x = d.data as unknown as { decisions: object; decided: object; council_documents: unknown[]; council_reads: unknown[] } | null;
      if (x && !x.council_documents.length && !x.council_reads.length && !Object.keys(x.decisions ?? {}).length && !Object.keys(x.decided ?? {}).length) await deleteDraft(db, actor, s.search.draftId, now);
    }
    return { ok: true as const, wasNewer: !!s.check?.newer.length };
  });
}

/** Changes or clears the recheck date, and nothing else. */
export function setNextCheck(db: SupabaseClient, actor: Actor, packId: string, raw: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    if (actor.role !== "admin") return fail(ADMINS);
    const s = (await packStates(db, actor.orgId, now))?.states.find((x) => x.pack.id === packId);
    if (!s) return fail(GONE);
    const next = raw === null || raw === "" ? null : raw;
    if (next !== null && !(isDate(next) && next > sydneyDay(now))) return fail("The next recheck date has to be after today.");
    const was = s.check;
    const entry = was ? { ...was, next: next as string | null } : { checkedOn: s.pack.checked, by: null, next: next as string | null, newer: [], note: null, search: null };
    return (await changeDefaults(db, actor.orgId, (d) => withPackCheck(d, packId, s.pack.version, entry))) ? { ok: true as const } : fail(AGAIN);
  });
}
