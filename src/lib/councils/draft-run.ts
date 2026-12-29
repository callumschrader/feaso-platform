/**
 * Council drafts (Package D5c): start one, find and upload its documents,
 * read them, and record a person's decisions. Database-taking, tested against
 * staging with a replayed Claude. Admins only, by RLS: every row and file uses
 * the caller's own client; only the spend ledger uses the secret key.
 *
 * Nothing here publishes a pack or touches a site. Contents are public
 * planning rules, but quotes and answers still never reach the log.
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CountFn } from "../documents/call.ts";
import { councilUploadProblem, OPEN_SECONDS, pagesText, parsePages, sniff } from "../documents/files.ts";
import { keepPages, pageCutter, pdfPages } from "../documents/pdf.ts";
import type { FetchFn } from "../planning/arcgis.ts";
import { interpret } from "../planning/interpret.ts";
import { lookUpPlanning } from "../planning/lookup.ts";
import { CallError, type ClaudeFn } from "../research/call.ts";
import { councilSuburbs, suburbAt } from "../research/suburbs.ts";
import { sydneyDay } from "../rules/label.ts";
import { PACKS } from "../rules/packs.ts";
import type { RulePack } from "../rules/types.ts";
import { PACK_VERSION_COLUMNS, packsOf, storedPacks, type PackVersionRow } from "../rules/versions.ts";
import { guardedUpdate, runSave, type Actor } from "../sites/save.ts";
import { refusalMessage, STALE_RESERVATION_MINUTES } from "../spend/budget.ts";
import { releaseSpend, reserveSpend, settleSpend } from "../spend/ledger.ts";
import { MODEL_PRICES_USD_PER_MTOK, NO_USAGE, toAud, type CallUsage } from "../spend/pricing.ts";
import { apiProblem } from "./api-problem.ts";
import { AREA_METHODS, contributionsAreas, ruleAreas, type Area, type AreaMethod } from "./areas.ts";
import { areaProblems, decideAreas, type AreaDecisions, type Decided } from "./decided.ts";
import { inForce, parseDecision, retitled, STALE_ITEM, workOut, type Decisions, type DraftDocument, type DraftInput, type DraftRead, type TestAddress, type Worked } from "./draft.ts";
import { FINDER_MODEL, FINDER_PROMPT_VERSION, FINDER_RESERVE_AUD, findDocuments, holdsOf, readFinder, validateFinder, type FinderResult } from "./finder.ts";
import { identify, tidyName, type DocumentFound } from "./identify.ts";
import { parseSettled, readSettled } from "./other-plans.ts";
import { suggestPages, toReads } from "./parts.ts";
import { COUNCIL_PROMPT_VERSION, type CouncilRead } from "./prompt.ts";
import { COUNCIL_MODEL, councilRequest, councilWorstAud, MAX_COUNCIL_PAGES, readCouncil } from "./read.ts";
import { batchesOf, cents, laneOf, LANES, MAX_BATCH_BYTES, MAX_BATCHES, progressOf, readPlanOf, type Batch, type Mode, type Progress, type ReadPlan } from "./read-plan.ts";
import { DOC_TYPES, type DocType } from "./slots.ts";
import { factsStale, planFacts } from "./plans.ts";
import { pageTexts } from "./text.ts";
import { validateCouncil, type CouncilOutput } from "./validate.ts";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const AGAIN = "Something went wrong. Try again.";
export const COUNCIL_BUCKET = "council-documents";
export const MAX_DRAFT_FILES = 30;
export const NO_DRAFT = "This draft is no longer here.";
export const NO_COUNCIL_FILE = "That file is no longer here.";
export const DRAFT_CONFLICT = "Someone else changed this draft. Reload to see their changes.";
export const BUSY = "Claude is already working on this draft. Wait for it to finish.";
export const PUBLISHED = "This draft has been published, so it can't be changed. Start an update instead.";
const ADMINS = "Only Admins can work on council rules.";
/** A one-time upload link works for 2 hours; past 3, the file can't arrive any more. */
const ABANDONED_MS = 3 * 60 * 60_000;

const DRAFT = "id, org_id, created_at, updated_at, council, lep, zone, base_pack_id, base_version, area_method, areas, test_addresses, decisions, decided, read_plan, status, published_version";
const DOCUMENT = "id, draft_id, type, title, version_label, url, size_bytes, page_count, parts, scanned_pages, found, storage_path, status, created_at, updated_at";

export type DraftRow = {
  id: string; org_id: string; created_at: string; updated_at: string; council: string; lep: string | null; zone: string; base_pack_id: string | null; base_version: number | null;
  area_method: AreaMethod; areas: Area[]; test_addresses: TestAddress[]; decisions: Decisions; decided: Decided; read_plan: ReadPlan | null; status: string; published_version: number | null;
};
export type CouncilDocumentRow = {
  id: string; draft_id: string; type: DocType; title: string; version_label: string | null; url: string | null; size_bytes: number; page_count: number | null; parts: DraftDocument["parts"][] | [];
  scanned_pages: number[]; found: DocumentFound; storage_path: string; status: "uploading" | "stored" | "deleted"; created_at: string; updated_at: string;
};
export type CouncilReadRow = { id: string; document_id: string; pages: number[]; status: "running" | "ok" | "partial" | "failed"; error: string | null; created_at: string; updated_at: string; output: CouncilOutput | null; issues: string[] };
export type SearchRow = { id: string; status: "running" | "ok" | "partial" | "failed"; error: string | null; created_at: string; updated_at: string; result: FinderResult | null; issues: string[] };

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

async function draftOf(db: SupabaseClient, actor: Actor, id: unknown): Promise<DraftRow | Fail> {
  if (actor.role !== "admin") return fail(ADMINS);
  if (!isUuid(id)) return fail(NO_DRAFT);
  const r = await db.from("council_drafts").select(DRAFT).eq("id", id).eq("org_id", actor.orgId).maybeSingle();
  return r.error || !r.data ? fail(NO_DRAFT) : (r.data as unknown as DraftRow);
}
const failed = (v: object): v is Fail => (v as Fail).ok === false;
/** For anything that writes: a published draft is the record of its version. The database refuses too. */
async function openDraft(db: SupabaseClient, actor: Actor, id: unknown): Promise<DraftRow | Fail> {
  const d = await draftOf(db, actor, id);
  return !failed(d) && d.status !== "open" ? fail(PUBLISHED) : d;
}

async function documentOf(db: SupabaseClient, draftId: string, id: unknown): Promise<CouncilDocumentRow | null> {
  if (!isUuid(id)) return null;
  const r = await db.from("council_documents").select(DOCUMENT).eq("id", id).eq("draft_id", draftId).maybeSingle();
  return (r.data as unknown as CouncilDocumentRow | null) ?? null;
}

/** The organisation's packs: the built-in ones and its published versions. */
export async function orgPacks(db: SupabaseClient, orgId: string): Promise<readonly RulePack[] | null> {
  const r = await db.from("current_rule_packs").select(PACK_VERSION_COLUMNS).eq("org_id", orgId);
  return r.error ? null : packsOf({ rulePacks: storedPacks((r.data ?? []) as unknown as PackVersionRow[]).packs });
}

/* ------------------------------------------------------------------ */
/* Drafts                                                               */
/* ------------------------------------------------------------------ */

const covers = (p: RulePack, lep: string | null, area: string | null) => p.kind === "council" && !!lep && p.applies?.lep === lep && (!p.applies.localProvisions || !area || p.applies.localProvisions === area);
const covered = (p: RulePack) => `${p.name} already has a rule pack. Use "Update an existing council" instead.`;

/** `raw`: `{ council, areaMethod, area }` for a new council, or `{ packId }` to update one. */
export function createDraft(db: SupabaseClient, actor: Actor, raw: unknown): Promise<{ ok: true; id: string } | Fail> {
  return runSave(async () => {
    if (actor.role !== "admin") return fail(ADMINS);
    const o = (raw ?? {}) as Record<string, unknown>;
    let row: Record<string, unknown>;
    if (o.packId) {
      const base = (await orgPacks(db, actor.orgId))?.find((p) => p.id === o.packId && p.kind === "council");
      if (!base) return fail("Choose a council from the list.");
      const area = base.applies!.localProvisions;
      const maps = base.rules.some((r) => r.when?.fsrMapArea || r.when?.lotSizeMapArea);
      row = { council: base.name.slice(0, 80), lep: base.applies!.lep, zone: base.applies!.zones[0], base_pack_id: base.id, base_version: base.version, area_method: area ? "clause_map" : maps ? "lep_maps" : "none", areas: area ? [{ name: area }] : [] };
    } else {
      const council = str(o.council, 80);
      if (council.length < 2) return fail("Enter the council's name.");
      const setup = areasOf(o);
      if ("error" in setup) return fail(setup.error);
      row = { council, area_method: setup.method, areas: setup.areas };
    }
    const r = await db.from("council_drafts").insert({ org_id: actor.orgId, created_by: actor.userId, ...row }).select("id").single();
    if (r.error) {
      console.error("council draft create failed:", r.error.code);
      return fail(AGAIN);
    }
    return { ok: true as const, id: r.data.id as string };
  });
}

/** `area`: the one Clause Application Map area, or for suburb lists one line an area ("Former X: Suburb A, Suburb B"). */
function areasOf(o: Record<string, unknown>): { method: AreaMethod; areas: Area[] } | { error: string } {
  const method = AREA_METHODS.find((m) => m === o.areaMethod) ?? "none";
  const typed = typeof o.area === "string" ? o.area.slice(0, 4000) : "";
  if (method === "clause_map") {
    const name = str(typed, 60);
    return name ? { method, areas: [{ name }] } : { error: 'Name the area as the map does, e.g. "Area 2".' };
  }
  if (method !== "suburbs") return { method, areas: [] };
  const areas = typed.split("\n").flatMap((l) => {
    const [name, rest] = l.split(":");
    return str(name, 60) ? [{ name: str(name, 60), suburbs: (rest ?? "").split(",").map((s) => str(s, 60)).filter(Boolean) }] : [];
  });
  return areas.length && areas.every((a) => a.suburbs.length) ? { method, areas: areas.slice(0, 20) } : { error: "One line for each area: its name, a colon, then its suburbs with commas between them." };
}

const patchDraft = async (db: SupabaseClient, d: DraftRow, patch: Record<string, unknown>) => ((await guardedUpdate(db, "council_drafts", d.id, d.updated_at, patch)) ? { ok: true as const } : fail(DRAFT_CONFLICT));

export function saveAreas(db: SupabaseClient, actor: Actor, id: string, raw: unknown): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    if (d.base_pack_id) return fail("The areas come from the pack being updated.");
    const setup = areasOf((raw ?? {}) as Record<string, unknown>);
    return "error" in setup ? fail(setup.error) : patchDraft(db, d, { area_method: setup.method, areas: [...setup.areas, ...contributionsAreas(d.areas)], decided: { ...d.decided, rules: "person" } });
  });
}

const MAX_CONTRIBUTIONS_AREAS = 12;
/**
 * Which contributions plan applies where, for a council with several (Bayside
 * keeps one for each former council). No map layer gives these areas, so each
 * is its suburbs. `raw`: `[{ name, suburbs, documents, part }]`; none for one
 * plan across the council.
 */
export function saveContributionsAreas(db: SupabaseClient, actor: Actor, id: string, raw: unknown): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    if (!Array.isArray(raw) || raw.length > MAX_CONTRIBUTIONS_AREAS) return fail(`Up to ${MAX_CONTRIBUTIONS_AREAS} contributions areas.`);
    const docs = await db.from("council_documents").select("id").eq("draft_id", d.id).eq("type", "contributions").eq("status", "stored");
    if (docs.error) return fail(AGAIN);
    const known = new Set(docs.data.map((x) => x.id as string));
    const areas: Area[] = [];
    for (const r of raw as Record<string, unknown>[]) {
      const name = str(r?.name, 60);
      const suburbs = [...new Set((typeof r?.suburbs === "string" ? r.suburbs.slice(0, 4000) : "").split(/[,\n]/).map((s) => str(s, 60)).filter(Boolean))];
      if (!name) return fail("Name each contributions area.");
      if (!suburbs.length) return fail(`List the suburbs in ${name}, with commas between them.`);
      if (areas.some((a) => a.name.toLowerCase() === name.toLowerCase())) return fail(`Two areas are called ${name}.`);
      areas.push({ name, suburbs, contributions: (Array.isArray(r.documents) ? r.documents : []).filter((x): x is string => known.has(x as string)), ...(r.part === true ? { part: true } : {}) });
    }
    return patchDraft(db, d, { areas: [...ruleAreas(d.areas), ...areas], decided: { ...d.decided, contributions: "person" } });
  });
}

const which = (v: unknown): "rules" | "contributions" | null => (v === "rules" || v === "contributions" ? v : null);

/** "This is right": the app's answer, as it stands now, becomes the person's. */
export function confirmAreas(db: SupabaseClient, actor: Actor, id: string, part: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const [p, l] = [which(part), await loadDraft(db, actor, id, now)];
    if (!l || !p) return fail(NO_DRAFT);
    if (l.draft.status !== "open") return fail(PUBLISHED);
    const { draft: d, decided } = l;
    if (decided[p].by !== "app" || decided[p].waiting) return fail(STALE_ITEM);
    if (p === "rules") {
      if (decided.method === "clause_map" && !ruleAreas(decided.areas).length) return fail("Choose which area this draft is for.");
      return patchDraft(db, d, { area_method: decided.method, areas: [...ruleAreas(decided.areas), ...contributionsAreas(d.areas)], decided: { ...d.decided, rules: "person" } });
    }
    const areas = contributionsAreas(decided.areas);
    const empty = areas.find((a) => !a.suburbs.length);
    if (empty) return fail(`List the suburbs in ${empty.name} first.`);
    return patchDraft(db, d, { areas: [...ruleAreas(d.areas), ...areas], decided: { ...d.decided, contributions: "person" } });
  });
}

/** What a person says about a contributions plan, uploaded (`documentId`) or not (D5d); `raw` null goes back to the app's own answer. */
export function settlePlan(db: SupabaseClient, actor: Actor, id: string, title: unknown, raw: unknown, now = new Date(), fetchFn?: FetchFn, documentId: string | null = null): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    // What the suburbs typed are checked against (free). If it can't be read, they're taken as typed.
    if (fetchFn && raw !== null) await keepSuburbs(db, actor, id, fetchFn);
    const l = await loadDraft(db, actor, id, now);
    if (!l) return fail(NO_DRAFT);
    if (l.draft.status !== "open") return fail(PUBLISHED);
    const had = readSettled(l.draft.decided?.otherPlans);
    const rest = had.filter((p) => (documentId ? p.documentId !== documentId : p.title !== title || !!p.documentId));
    const document = documentId ? l.documents.find((d) => d.id === documentId && d.status === "stored" && d.type === "contributions" && d.title === title) : null;
    if (documentId && !document) return fail(STALE_ITEM);
    if (!documentId && (raw as { use?: unknown } | null)?.use) return fail("Upload it first: these rules can only use a plan that has been read.");
    if (raw === null) return patchDraft(db, l.draft, { decided: { ...l.draft.decided, otherPlans: rest } });
    const titles = [...new Set([...(document ? [document.title] : l.decided.contributions.missing.map((m) => m.title)), ...had.map((p) => p.title), ...(l.base?.otherPlans ?? []).map((p) => p.title)])];
    const p = parseSettled({ ...(raw as object), title }, titles, { by: actor.userId, at: now.toISOString() }, l.draft.decided?.suburbs ?? null);
    return p.ok ? patchDraft(db, l.draft, { decided: { ...l.draft.decided, otherPlans: [...rest, { ...p.plan, ...(document ? { documentId: document.id } : {}) }] } }) : p;
  });
}

/** "Answered now": a gap of the current pack isn't carried into the new version (D5d). */
export function closeGap(db: SupabaseClient, actor: Actor, id: string, text: unknown, closed: boolean, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const l = await loadDraft(db, actor, id, now);
    if (!l) return fail(NO_DRAFT);
    if (l.draft.status !== "open") return fail(PUBLISHED);
    if (typeof text !== "string" || !l.worked.baseGaps.some((g) => g.text === text)) return fail(STALE_ITEM);
    const rest = l.worked.baseGaps.filter((g) => g.closed && g.text !== text).map((g) => g.text);
    return patchDraft(db, l.draft, { decided: { ...l.draft.decided, gapsClosed: closed ? [...rest, text] : rest } });
  });
}

/** Back to the app's own answer. */
export function resetAreas(db: SupabaseClient, actor: Actor, id: string, part: unknown): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const [p, d] = [which(part), await openDraft(db, actor, id)];
    if (failed(d)) return d;
    if (!p) return fail(AGAIN);
    if (p === "rules" && d.base_pack_id) return fail("The areas come from the pack being updated.");
    const decided = { ...d.decided };
    delete decided[p];
    return patchDraft(db, d, { decided, ...(p === "rules" ? { area_method: "none", areas: contributionsAreas(d.areas) } : { areas: ruleAreas(d.areas) }) });
  });
}

/** The free planning lookup at one address: gives the LEP's exact name and the area labels the maps really return. */
export function addAddress(db: SupabaseClient, actor: Actor, fetchFn: FetchFn, id: string, typed: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    const address = str(typed, 200);
    if (address.length < 5) return fail("Enter a street address in the council.");
    if (d.test_addresses.length >= 30) return fail("This draft already has 30 test addresses. Remove one first.");
    const look = await lookUpPlanning(fetchFn, address, { now });
    if (!look.address.point) return fail(look.address.status === "failed" ? "The address search didn't answer. Try again." : "That address wasn't found. Start with the house number, and include the suburb.");
    const found = interpret(look.layers, sydneyDay(now), look.lmr?.screen ?? null);
    const lep = found.council?.value ?? null;
    if (!lep) return fail("The Planning Portal didn't give this address's LEP. Try again, or try another address.");
    if (d.lep && d.lep !== lep) return fail(`That address is under ${lep}. This draft is for ${d.lep}.`);
    const packs = await orgPacks(db, actor.orgId);
    if (!packs) return fail(AGAIN);
    const area = d.area_method === "clause_map" ? (ruleAreas(d.areas)[0]?.name ?? null) : null;
    const had = d.base_pack_id ? undefined : packs.find((p) => covers(p, lep, area));
    if (had) return fail(covered(had));
    const names = (l: { label: string | null; clause: string }[] | null) => [...new Set((l ?? []).map((a) => a.label ?? `No label: ${a.clause}`))];
    const row: TestAddress = { address: look.address.matched ?? address, lep, zone: found.zone?.value ?? null, localProvisions: found.localProvisions?.value ?? null, fsr: names(found.areas.fsr), lotSize: names(found.areas.lotSize), suburb: look.suburb ?? await suburbAt(fetchFn, look.address.point), at: now.toISOString() };
    return patchDraft(db, d, { ...(d.lep ? {} : { lep }), test_addresses: [...d.test_addresses.filter((a) => a.address !== row.address), row] });
  });
}

export function removeAddress(db: SupabaseClient, actor: Actor, id: string, address: unknown): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    const left = d.test_addresses.filter((a) => a.address !== address);
    // With none left, the next address sets the LEP again.
    return patchDraft(db, d, { test_addresses: left, ...(!left.length && !d.base_pack_id ? { lep: null } : {}) });
  });
}

/** The draft, its files, reads and decisions, for good. The files go first: if one can't be deleted, the draft stays. */
export function deleteDraft(db: SupabaseClient, actor: Actor, id: string, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await draftOf(db, actor, id);
    if (failed(d)) return d;
    if (d.status !== "open") return fail("A published draft is kept as the record of its version.");
    if (await working(db, d.id, now)) return fail(BUSY);
    const folder = `${d.org_id}/${d.id}`;
    const bucket = db.storage.from(COUNCIL_BUCKET);
    const files = await bucket.list(folder, { limit: 1000 });
    if (files.error) return fail("Couldn't delete the files. Try again.");
    if (files.data.length && (await bucket.remove(files.data.map((f) => `${folder}/${f.name}`))).error) return fail("Couldn't delete the files. Try again.");
    const left = await bucket.list(folder, { limit: 1 });
    if (left.error || left.data.length) return fail("Couldn't delete the files. Try again.");
    const r = await db.from("council_drafts").delete().eq("id", d.id).select("id");
    return r.error || !r.data.length ? fail(AGAIN) : { ok: true as const };
  });
}

/* ------------------------------------------------------------------ */
/* Documents                                                            */
/* ------------------------------------------------------------------ */

export const councilPath = (orgId: string, draftId: string, id: string) => `${orgId}/${draftId}/${id}.pdf`;

async function discard(db: SupabaseClient, doc: Pick<CouncilDocumentRow, "id" | "storage_path">): Promise<boolean> {
  if ((await db.storage.from(COUNCIL_BUCKET).remove([doc.storage_path])).error) return false;
  return !(await db.from("council_documents").delete().eq("id", doc.id).select("id")).error;
}

const download = async (db: SupabaseClient, path: string): Promise<Uint8Array | null> => {
  const f = await db.storage.from(COUNCIL_BUCKET).download(path);
  return f.data ? new Uint8Array(await f.data.arrayBuffer()) : null;
};

/** The link the search gave for a file with this name, so its source is known without typing it. */
async function foundUrl(db: SupabaseClient, draftId: string, name: string): Promise<string> {
  const r = await db.from("council_searches").select("result").eq("draft_id", draftId).not("result", "is", null).order("created_at", { ascending: false }).limit(1);
  const last = (u: string) => {
    try {
      return tidyName(decodeURIComponent(new URL(u).pathname.split("/").at(-1) ?? "")).toLowerCase();
    } catch {
      return "";
    }
  };
  const mine = tidyName(name).toLowerCase();
  return readFinder(r.data?.[0]?.result)?.documents.find((x) => x.url && /\.pdf$/i.test(x.url) && last(x.url) === mine)?.url ?? "";
}

export async function startCouncilUpload(db: SupabaseClient, actor: Actor, id: string, file: { /** The file's name: the app then works out the type, title and version itself. */ name?: unknown; type?: unknown; title?: unknown; version?: unknown; url?: unknown; mime: unknown; size: unknown }, now = new Date()): Promise<{ ok: true; documentId: string; url: string } | Fail> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  const name = typeof file.name === "string" ? file.name.slice(0, 200) : null;
  // A first guess, from the name alone, until the file is here to be read.
  const type = name !== null ? identify({}, name).type : DOC_TYPES.find((t) => t === file.type);
  if (!type) return fail("Choose what the document is.");
  const docId = randomUUID();
  const title = name !== null ? `${tidyName(name).slice(0, 140) || "Document"} (${docId.slice(0, 8)})` : str(file.title, 160);
  if (title.length < 2) return fail("Give the document's name: it's shown as the source of every rule read from it.");
  const problem = councilUploadProblem(file.mime, file.size);
  if (problem) return fail(problem);
  const url = str(file.url, 500) || (name !== null ? await foundUrl(db, d.id, name) : "");
  if (url && !/^https?:\/\//i.test(url)) return fail("The web link should start with https://");
  const old = await db.from("council_documents").select(DOCUMENT).eq("draft_id", d.id).eq("status", "uploading");
  for (const x of (old.data ?? []) as unknown as CouncilDocumentRow[]) if (now.getTime() - Date.parse(x.created_at) > ABANDONED_MS) await discard(db, x);
  const path = councilPath(d.org_id, d.id, docId);
  const row = await db.from("council_documents").insert({ id: docId, org_id: d.org_id, draft_id: d.id, uploaded_by: actor.userId, type, title, version_label: str(file.version, 100) || null, url: url || null, size_bytes: file.size, storage_path: path }).select("id");
  if (row.error) {
    if (row.error.code === "23505") return fail(`This draft already has a document called "${title}". Give this one its own name, such as the chapter.`);
    if (row.error.code === "P0001") return fail(`A draft can have ${MAX_DRAFT_FILES} documents.`);
    console.error("council document row failed:", row.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(COUNCIL_BUCKET).createSignedUploadUrl(path);
  if (link.error) {
    await discard(db, { id: docId, storage_path: path });
    return fail(AGAIN);
  }
  return { ok: true, documentId: docId, url: link.data.signedUrl };
}

/** Checks what arrived, then reads its own text (free) to say what it is and suggest which pages to read. `name`: as given when the upload started. */
export async function finishCouncilUpload(db: SupabaseClient, actor: Actor, id: string, documentId: string, name?: string | null, fetchFn?: FetchFn): Promise<{ ok: true; pages: number; title: string; type: DocType } | Fail> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  const doc = await documentOf(db, d.id, documentId);
  if (!doc || doc.status === "deleted") return fail(NO_COUNCIL_FILE);
  if (doc.status === "stored") return { ok: true, pages: doc.page_count ?? 1, title: doc.title, type: doc.type };
  const refuse = async (error: string) => (await discard(db, doc), fail(error));
  const bytes = await download(db, doc.storage_path);
  if (!bytes) return refuse("The file didn't arrive. Upload it again.");
  if (sniff(bytes) !== "application/pdf") return refuse("That isn't a PDF, whatever its name says.");
  const size = councilUploadProblem("application/pdf", bytes.length);
  if (size) return refuse(size);
  const opened = await pdfPages(bytes);
  if (!opened.ok) return refuse(opened.error);
  if (opened.pages > 5000) return refuse("This file has too many pages. Split it first.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const same = await db.from("council_documents").select("title").eq("draft_id", d.id).eq("sha256", sha256).eq("status", "stored").limit(1);
  if (same.data?.length) return refuse(`This file is already here as "${same.data[0].title}".`);
  let suggested: ReturnType<typeof suggestPages> = { topics: [], parts: [], scanned: [] };
  let [type, title, version, found]: [DocType, string, string | null, DocumentFound] = [doc.type, doc.title, doc.version_label, {}];
  try {
    const texts = await pageTexts(bytes);
    const { type: t, title: n, version: v, ...rest } = identify(texts, name ?? doc.title);
    found = rest;
    if (name) [type, title, version] = [t, n, v];
    suggested = suggestPages(type, texts, d.zone);
  } catch (e) {
    // The pages can still be typed in; reading checks the quotes against the text again.
    console.error("council page text failed:", e instanceof Error ? e.name : "unknown");
    if (name) [type, title, found] = [identify({}, name).type, tidyName(name) || "Document", { from: "name" }];
  }
  const row = { status: "stored", type, version_label: version, found, size_bytes: bytes.length, page_count: opened.pages, sha256, parts: [{ topics: suggested.topics, parts: suggested.parts }], scanned_pages: suggested.scanned };
  // Two chapters can call themselves the same: the second keeps its own name.
  for (let n = 1; n <= MAX_DRAFT_FILES; n++) {
    const own = n === 1 ? title : `${title.slice(0, 150)} (${n})`;
    const r = await db.from("council_documents").update({ ...row, title: own }).eq("id", doc.id).eq("status", "uploading").select("id");
    if (r.error?.code === "23505" && name) continue;
    if (r.error || !r.data.length) return fail(AGAIN);
    if (type === "contributions" && fetchFn) await keepSuburbs(db, actor, d.id, fetchFn);
    return { ok: true, pages: opened.pages, title: own, type };
  }
  return fail(AGAIN);
}

/** The council's own suburbs, looked up once (free): what a contributions plan's suburbs are checked against. Never stops an upload. */
async function keepSuburbs(db: SupabaseClient, actor: Actor, id: string, fetchFn: FetchFn): Promise<void> {
  const d = await openDraft(db, actor, id);
  if (failed(d) || d.decided.suburbs) return;
  const suburbs = await councilSuburbs(fetchFn, d.council);
  if (suburbs) await patchDraft(db, d, { decided: { ...d.decided, suburbs } });
}

/**
 * What each contributions plan says about itself, read once from its own text
 * when the draft is opened (free). It's kept with the document, so a plan
 * uploaded before this was asked is read too. Never stops the page: a plan
 * that can't be opened is decided from its title and its reading.
 */
export async function keepPlanFacts(db: SupabaseClient, actor: Actor, id: string, fetchFn: FetchFn): Promise<void> {
  try {
    const plans = async () => ((await db.from("council_documents").select(DOCUMENT).eq("draft_id", id).eq("type", "contributions").eq("status", "stored").order("created_at")).data ?? []) as unknown as CouncilDocumentRow[];
    if (failed(await openDraft(db, actor, id)) || !(await plans()).length) return;
    await keepSuburbs(db, actor, id, fetchFn);
    const d = await openDraft(db, actor, id);
    if (failed(d)) return;
    const names = d.decided.suburbs ? [...d.decided.suburbs.inside, ...d.decided.suburbs.near] : [];
    for (const doc of (await plans()).filter((x) => factsStale(x.found?.plan, names.length))) {
      const bytes = await download(db, doc.storage_path);
      if (bytes) await guardedUpdate(db, "council_documents", doc.id, doc.updated_at, { found: { ...doc.found, plan: planFacts(await pageTexts(bytes), names) } });
    }
  } catch (e) {
    console.error("contributions plan text failed:", e instanceof Error ? e.name : "unknown");
  }
}

/** An agreed total was for the documents as they were. */
const dropPlan = (db: SupabaseClient, draftId: string) => db.from("council_drafts").update({ read_plan: null }).eq("id", draftId).not("read_plan", "is", null);

/** Corrects what the app took a document to be. A new title carries over to every rule read from it, and to the decisions on them. */
export function correctDocument(db: SupabaseClient, actor: Actor, id: string, documentId: string, raw: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const l = await loadDraft(db, actor, id, now);
    const doc = l?.documents.find((x) => x.id === documentId && x.status === "stored");
    if (!l || !doc) return fail(NO_COUNCIL_FILE);
    if (await working(db, l.draft.id, now)) return fail(BUSY);
    const o = (raw ?? {}) as Record<string, unknown>;
    const type = DOC_TYPES.find((t) => t === o.type);
    const title = str(o.title, 160);
    if (!type) return fail("Choose what the document is.");
    if (title.length < 2) return fail("Give the document's name: it's shown as the source of every rule read from it.");
    const clash = l.documents.some((x) => x.id !== doc.id && x.title.toLowerCase() === title.toLowerCase());
    if (clash) return fail(`This draft already has a document called "${title}".`);
    const patch: Record<string, unknown> = { type, title, version_label: str(o.version, 100) || null };
    if (type !== doc.type) {
      // It was read as the other kind, so the answers are to the wrong questions.
      if (l.reads.some((r) => r.document_id === doc.id && r.output)) return fail("It has been read as this type. Remove it and upload it again to change the type.");
      const bytes = await download(db, doc.storage_path);
      if (!bytes) return fail(NO_COUNCIL_FILE);
      const s = suggestPages(type, await pageTexts(bytes), l.draft.zone);
      const found = { ...doc.found };
      delete found.chosen;
      Object.assign(patch, { parts: [{ topics: s.topics, parts: s.parts }], scanned_pages: s.scanned, found });
      await dropPlan(db, l.draft.id);
    }
    if (title !== doc.title && Object.keys(l.draft.decisions).length) {
      // A decision is kept under its finding, which includes the title. Both are kept until the title is saved, so neither can be lost.
      const fresh = await openDraft(db, actor, id);
      if (failed(fresh)) return fresh;
      const keys = (t: string) => workOut({ ...l.input, decisions: {}, documents: l.input.documents.map((x) => (x.id === doc.id ? { ...x, title: t } : x)), reads: l.input.reads.map((r) => (r.document_id === doc.id ? retitled(r, t) : r)) }).items.map((x) => x.key);
      const [was, is] = [keys(doc.title), keys(title)];
      const decisions = { ...fresh.decisions };
      was.forEach((k, n) => {
        if (decisions[k] && is[n]) decisions[is[n]] = decisions[k];
      });
      const moved = await patchDraft(db, fresh, { decisions });
      if (!moved.ok) return moved;
    }
    return (await guardedUpdate(db, "council_documents", doc.id, doc.updated_at, patch)) ? { ok: true as const } : fail(DRAFT_CONFLICT);
  });
}

/** The pages to read instead of the suggested ones; blank goes back to the suggestion. */
export function choosePages(db: SupabaseClient, actor: Actor, id: string, documentId: string, typed: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    const doc = await documentOf(db, d.id, documentId);
    if (doc?.status !== "stored") return fail(NO_COUNCIL_FILE);
    if (await working(db, d.id, now)) return fail(BUSY);
    const found = { ...doc.found };
    if (typeof typed === "string" && typed.trim()) {
      const p = parsePages(typed, doc.page_count ?? 1);
      if (!p.ok) return p;
      found.chosen = p.pages;
    } else delete found.chosen;
    await dropPlan(db, d.id);
    return (await guardedUpdate(db, "council_documents", doc.id, doc.updated_at, { found })) ? { ok: true as const } : fail(DRAFT_CONFLICT);
  });
}

/** A link that works for 60 seconds. Recorded first: no record, no link. */
export async function openCouncilDocument(db: SupabaseClient, actor: Actor, id: string, documentId: string): Promise<{ ok: true; url: string } | Fail> {
  const d = await draftOf(db, actor, id);
  if (failed(d)) return d;
  const doc = await documentOf(db, d.id, documentId);
  if (doc?.status !== "stored") return fail(NO_COUNCIL_FILE);
  const audit = await db.rpc("log_event", { p_org_id: d.org_id, p_action: "export", p_entity: "council_documents", p_entity_id: doc.id, p_detail: { event: "open_file", draft_id: d.id, type: doc.type } });
  if (audit.error) {
    console.error("council document open audit failed:", audit.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(COUNCIL_BUCKET).createSignedUrl(doc.storage_path, OPEN_SECONDS);
  return link.error ? fail(NO_COUNCIL_FILE) : { ok: true, url: link.data.signedUrl };
}

/** Takes a document out of the draft: its file, its reads and every rule read from it. */
export async function removeCouncilDocument(db: SupabaseClient, actor: Actor, id: string, documentId: string, now = new Date()): Promise<{ ok: true } | Fail> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  const doc = await documentOf(db, d.id, documentId);
  if (!doc) return { ok: true };
  if (await working(db, d.id, now)) return fail(BUSY);
  await dropPlan(db, d.id);
  return (await discard(db, doc)) ? { ok: true } : fail("Couldn't delete the file. Try again.");
}

/* ------------------------------------------------------------------ */
/* Paid calls                                                           */
/* ------------------------------------------------------------------ */

export const stale = (updated: string, now: Date) => now.getTime() - Date.parse(updated) > STALE_RESERVATION_MINUTES * 60_000;

/** Whether a read or search is under way. One that stopped without finishing (the server went away) is closed first. */
export async function working(db: SupabaseClient, draftId: string, now: Date): Promise<boolean> {
  let busy = false;
  for (const table of ["council_reads", "council_searches"] as const) {
    const r = await db.from(table).select("id, updated_at").eq("draft_id", draftId).eq("status", "running");
    if (r.error) return true;
    for (const x of r.data as { id: string; updated_at: string }[]) {
      if (!stale(x.updated_at, now)) busy = true;
      else await db.from(table).update({ status: "failed", error: "It stopped before finishing. Try again.", finished_at: now.toISOString() }).eq("id", x.id).eq("status", "running");
    }
  }
  return busy;
}

const orgRate = async (secret: SupabaseClient, orgId: string): Promise<number | null> => {
  const r = await secret.from("organisations").select("usd_aud_rate").eq("id", orgId).maybeSingle();
  const n = Number(r.data?.usd_aud_rate);
  return r.error || !(n > 0) ? null : n;
};

type Table = "council_reads" | "council_searches";
export type PaidStart = { ok: true; id: string; usageId: string } | Fail;

/** Records the run, then reserves its worst case. A refusal takes the row away again and says why. */
async function begin(db: SupabaseClient, secret: SupabaseClient, actor: Actor, d: DraftRow, table: Table, row: Record<string, unknown>, amount: number): Promise<PaidStart> {
  const run = await db.from(table).insert({ org_id: d.org_id, draft_id: d.id, created_by: actor.userId, ...row }).select("id").single();
  if (run.error) {
    if (run.error.code === "23505") return fail(BUSY);
    console.error(`${table} create failed:`, run.error.code);
    return fail(AGAIN);
  }
  const id = run.data.id as string;
  const r = await reserveSpend(secret, { orgId: d.org_id, siteId: null, runId: null, userId: actor.userId, kind: "council", amountAud: amount });
  if (!r.ok) {
    await db.from(table).delete().eq("id", id);
    return fail(r.refused ? refusalMessage(true, r.spentAud, r.capAud, amount) : r.error);
  }
  await db.from(table).update({ usage_id: r.usageId }).eq("id", id);
  return { ok: true, id, usageId: r.usageId };
}

type End = { status: "ok" | "partial" | "failed"; error: string | null; patch: Record<string, unknown> };

/** Runs the paid call, then settles its actual cost, or releases the hold when no call was made. Never throws. */
async function finish(db: SupabaseClient, secret: SupabaseClient, orgId: string, table: Table, id: string, usageId: string, model: string, work: (spent: (u: CallUsage, m: string) => void) => Promise<End>): Promise<End["status"]> {
  let usage: CallUsage = NO_USAGE;
  let used = model;
  let end: End = { status: "failed", error: AGAIN, patch: {} };
  try {
    end = await work((u, m) => ((usage = u), (used = m)));
  } catch (e) {
    if (e instanceof CallError) [usage, used] = [e.usage, e.model];
    end = { status: "failed", error: usage.byModel.length ? "Claude didn't answer. Try again." : apiProblem(e), patch: {} };
    console.error(`${table} failed:`, e instanceof Error ? e.name : "unknown");
  }
  try {
    if (usage.byModel.length) {
      if (!(await settleSpend(secret, usageId, used, usage, (await orgRate(secret, orgId)) ?? 1.55)).ok) console.error(`${table} settle failed`);
    } else await releaseSpend(secret, usageId);
    // One closed meanwhile as stopped still gets its answer: it was paid for.
    const w = await db.from(table).update({ status: end.status, error: end.error?.slice(0, 500) ?? null, finished_at: new Date().toISOString(), model: used, ...end.patch }).eq("id", id).select("id");
    if (w.error) console.error(`${table} update failed:`, w.error.code);
  } catch (e) {
    console.error(`${table} finish failed:`, e instanceof Error ? e.name : "unknown");
  }
  return end.status;
}

/* "Find the documents" */

export async function startSearch(db: SupabaseClient, secret: SupabaseClient, actor: Actor, id: string, now = new Date()): Promise<PaidStart> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  if (await working(db, d.id, now)) return fail(BUSY);
  return begin(db, secret, actor, d, "council_searches", { prompt_version: FINDER_PROMPT_VERSION, model: FINDER_MODEL }, FINDER_RESERVE_AUD);
}

export async function executeSearch(db: SupabaseClient, secret: SupabaseClient, send: ClaudeFn, actor: Actor, id: string, searchId: string, usageId: string, now = new Date()): Promise<End["status"]> {
  return finish(db, secret, actor.orgId, "council_searches", searchId, usageId, FINDER_MODEL, async (spent) => {
    const d = await draftOf(db, actor, id);
    if (failed(d)) return { status: "failed", error: d.error, patch: {} };
    // An update's search also asks whether anything is newer than the pack (D5d).
    const base = d.base_pack_id ? (await orgPacks(db, d.org_id))?.find((p) => p.id === d.base_pack_id) : undefined;
    const holds = base ? holdsOf(base) : null;
    const r = await findDocuments(send, d.council, sydneyDay(now), holds);
    spent(r.usage, r.model);
    if (!r.answer) return { status: "failed", error: r.error, patch: {} };
    const { result, issues } = validateFinder(r.answer, r.messages, holds && { holds, today: sydneyDay(now) });
    return { status: result.missing.length || issues.length ? "partial" : "ok", error: null, patch: { result, issues } };
  });
}

/* Reading */

/** What a read usually costs: the pages once, and an answer of about 10,000 tokens. */
const usualAud = (inputTokens: number, rate: number): number => {
  const p = MODEL_PRICES_USD_PER_MTOK[COUNCIL_MODEL];
  return Math.ceil(toAud((inputTokens * p.input + 10_000 * p.output) / 1e6, rate) * 10) / 10;
};

export type Estimate = { ok: true; pages: string; count: number; usualAud: number; mostAud: number };

async function prepare(db: SupabaseClient, secret: SupabaseClient, count: CountFn, d: DraftRow, documentId: string, pageText: unknown): Promise<{ ok: true; doc: CouncilDocumentRow; pages: number[]; usualAud: number; mostAud: number } | Fail> {
  const doc = await documentOf(db, d.id, documentId);
  if (doc?.status !== "stored") return fail(NO_COUNCIL_FILE);
  if (typeof pageText !== "string" || !pageText.trim()) return fail("Enter the pages to read.");
  const chosen = parsePages(pageText, doc.page_count ?? 1);
  if (!chosen.ok) return chosen;
  if (chosen.pages.length > MAX_COUNCIL_PAGES) return fail(`Choose up to ${MAX_COUNCIL_PAGES} pages for one read: you have ${chosen.pages.length}. Read the rest separately.`);
  const [bytes, rate] = await Promise.all([download(db, doc.storage_path), orgRate(secret, d.org_id)]);
  if (!bytes) return fail(NO_COUNCIL_FILE);
  if (!rate) return fail(AGAIN);
  try {
    const tokens = await count(councilRequest(readOf(d, doc, chosen.pages), Buffer.from(await keepPages(bytes, chosen.pages)).toString("base64")));
    return { ok: true, doc, pages: chosen.pages, usualAud: usualAud(tokens, rate), mostAud: councilWorstAud(tokens, rate) };
  } catch (e) {
    console.error("council count failed:", e instanceof Error ? e.name : "unknown");
    return fail(apiProblem(e));
  }
}

const readOf = (d: DraftRow, doc: CouncilDocumentRow, pages: readonly number[]): CouncilRead => ({ type: doc.type, title: doc.title, zone: d.zone, pages: pages.length });

/** Free: Claude counts the pages' tokens, and nothing is reserved. */
export async function estimateRead(db: SupabaseClient, secret: SupabaseClient, count: CountFn, actor: Actor, id: string, documentId: string, pageText: unknown): Promise<Estimate | Fail> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  const p = await prepare(db, secret, count, d, documentId, pageText);
  return p.ok ? { ok: true, pages: pagesText(p.pages), count: p.pages.length, usualAud: p.usualAud, mostAud: p.mostAud } : p;
}

/** `shownAud`: the most the person was told it could cost. A read that could now cost more isn't started. */
export async function startCouncilRead(db: SupabaseClient, secret: SupabaseClient, count: CountFn, actor: Actor, id: string, documentId: string, pageText: unknown, shownAud: unknown, now = new Date()): Promise<PaidStart> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  if (await working(db, d.id, now)) return fail(BUSY);
  const p = await prepare(db, secret, count, d, documentId, pageText);
  if (!p.ok) return p;
  if (typeof shownAud !== "number" || p.mostAud > shownAud) return fail(`These pages could cost up to A$${p.mostAud.toFixed(2)}. Check the cost again first.`);
  return begin(db, secret, actor, d, "council_reads", { document_id: p.doc.id, pages: p.pages, prompt_version: COUNCIL_PROMPT_VERSION, model: COUNCIL_MODEL }, p.mostAud);
}

export async function executeCouncilRead(db: SupabaseClient, secret: SupabaseClient, send: ClaudeFn, actor: Actor, id: string, readId: string, usageId: string): Promise<End["status"]> {
  return finish(db, secret, actor.orgId, "council_reads", readId, usageId, COUNCIL_MODEL, async (spent) => {
    const none = { status: "failed" as const, error: NO_COUNCIL_FILE, patch: {} };
    const d = await draftOf(db, actor, id);
    if (failed(d)) return { ...none, error: d.error };
    const row = await db.from("council_reads").select("document_id, pages").eq("id", readId).eq("draft_id", d.id).maybeSingle();
    const doc = row.data ? await documentOf(db, d.id, row.data.document_id) : null;
    const bytes = doc?.status === "stored" ? await download(db, doc.storage_path) : null;
    if (!doc || !bytes) return none;
    const pages = row.data!.pages as number[];
    const read = readOf(d, doc, pages);
    const [r, texts] = await Promise.all([
      readCouncil(send, councilRequest(read, Buffer.from(await keepPages(bytes, pages)).toString("base64"))),
      // Without its text every quote reads as "couldn't check", so nothing is confirmed by itself.
      pageTexts(bytes).catch((e) => (console.error("council page text failed:", e instanceof Error ? e.name : "unknown"), {})),
    ]);
    spent(r.usage, r.model);
    if (!r.answer) return { status: "failed", error: r.error, patch: {} };
    const { output, issues } = validateCouncil(r.answer, { read, pages, texts });
    return { status: issues.length || output.unreadable.length ? "partial" : "ok", error: null, patch: { output, issues } };
  });
}

/* ------------------------------------------------------------------ */
/* Read all                                                             */
/* ------------------------------------------------------------------ */

export type AllEstimate = { ok: true; mode: Mode; batches: number; pages: number; documents: number; usualAud: number; mostAud: number };

/** Free: every document's pages still to read, counted by Claude and kept as one plan. Nothing is held until it's agreed. */
export async function estimateAll(db: SupabaseClient, secret: SupabaseClient, count: CountFn, actor: Actor, id: string, mode: unknown, now = new Date()): Promise<AllEstimate | Fail> {
  const l = await loadDraft(db, actor, id, now);
  if (!l) return fail(NO_DRAFT);
  const d = l.draft;
  if (await working(db, d.id, now)) return fail(BUSY);
  const how: Mode = mode === "every" ? "every" : "chosen";
  const stored = l.documents.filter((x) => x.status === "stored");
  const wanted = batchesOf(stored.map(draftDocument), l.reads as DraftRead[], how);
  if (!wanted.length) return fail(how === "every" ? "Every page has been read." : "Every page the app chose has been read.");
  if (wanted.length > MAX_BATCHES) return fail(`That's ${wanted.length} batches; the most at once is ${MAX_BATCHES}. Choose fewer pages.`);
  const rate = await orgRate(secret, d.org_id);
  if (!rate) return fail(AGAIN);
  const batches: Batch[] = [];
  try {
    for (const doc of stored.filter((x) => wanted.some((b) => b.document === x.id))) {
      const bytes = await download(db, doc.storage_path);
      if (!bytes) return fail(NO_COUNCIL_FILE);
      const cut = await pageCutter(bytes);
      const queue = wanted.filter((b) => b.document === doc.id).map((b) => b.pages);
      const sized: { pages: number[]; pdf: Uint8Array }[] = [];
      while (queue.length) {
        const pages = queue.shift()!;
        const pdf = await cut(pages);
        // Too big to send: two halves, in order.
        if (pdf.length > MAX_BATCH_BYTES && pages.length > 1) queue.unshift(pages.slice(0, Math.ceil(pages.length / 2)), pages.slice(Math.ceil(pages.length / 2)));
        else sized.push({ pages, pdf });
      }
      for (let n = 0; n < sized.length; n += 4) {
        const tokens = await Promise.all(sized.slice(n, n + 4).map((b) => count(councilRequest(readOf(d, doc, b.pages), Buffer.from(b.pdf).toString("base64")))));
        tokens.forEach((t, k) => batches.push({ document: doc.id, pages: sized[n + k].pages, usualAud: usualAud(t, rate), mostAud: councilWorstAud(t, rate) }));
      }
    }
  } catch (e) {
    console.error("council estimate failed:", e instanceof Error ? e.name : "unknown");
    return fail(apiProblem(e));
  }
  if (batches.length > MAX_BATCHES) return fail(`That's ${batches.length} batches; the most at once is ${MAX_BATCHES}. Choose fewer pages.`);
  const plan: ReadPlan = { mode: how, by: actor.userId, at: now.toISOString(), agreedAt: null, usualAud: cents(batches.reduce((t, b) => t + b.usualAud, 0)), mostAud: cents(batches.reduce((t, b) => t + b.mostAud, 0)), batches };
  const saved = await patchDraft(db, d, { read_plan: plan });
  return saved.ok ? { ok: true, mode: how, batches: batches.length, pages: batches.reduce((t, b) => t + b.pages.length, 0), documents: new Set(batches.map((b) => b.document)).size, usualAud: plan.usualAud, mostAud: plan.mostAud } : saved;
}

/** The person agrees to the most it could cost, exactly as shown. */
export function agreeToRead(db: SupabaseClient, actor: Actor, id: string, shownAud: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const d = await openDraft(db, actor, id);
    if (failed(d)) return d;
    const plan = readPlanOf(d.read_plan);
    if (!plan || plan.agreedAt || typeof shownAud !== "number" || plan.mostAud !== shownAud) return fail("Something has changed. Check the cost again.");
    if (await working(db, d.id, now)) return fail(BUSY);
    return patchDraft(db, d, { read_plan: { ...plan, by: actor.userId, agreedAt: now.toISOString() } });
  });
}

export type Continued = { ok: true; started: { id: string; usageId: string }[]; left: number } | Fail;

/**
 * Starts the agreed batches that can run now, one to a free lane; each holds
 * its own worst case first. `again`: a person asked, so batches the service
 * refused are tried once more.
 */
export async function continueReading(db: SupabaseClient, secret: SupabaseClient, actor: Actor, id: string, again: boolean, now = new Date()): Promise<Continued> {
  const d = await openDraft(db, actor, id);
  if (failed(d)) return d;
  const plan = readPlanOf(d.read_plan);
  if (!plan?.agreedAt) return fail("Check the cost first.");
  // Closes any batch whose server went away.
  await working(db, d.id, now);
  const rows = await db.from("council_reads").select("document_id, pages, status, error, created_at").eq("draft_id", d.id);
  if (rows.error) return fail(AGAIN);
  const p = progressOf(plan, rows.data as unknown as DraftRead[])!;
  if (p.stopped && !again) return fail(p.stopped);
  const started: { id: string; usageId: string }[] = [];
  let refused: Fail | null = null;
  for (const n of p.next.slice(0, LANES)) {
    const b = plan.batches[n];
    const r = await begin(db, secret, actor, d, "council_reads", { document_id: b.document, pages: b.pages, lane: laneOf(n), prompt_version: COUNCIL_PROMPT_VERSION, model: COUNCIL_MODEL }, b.mostAud);
    if (r.ok) started.push({ id: r.id, usageId: r.usageId });
    // Another page got there first: that's the batch running, not a problem.
    else if (r.error !== BUSY) {
      refused = r;
      break;
    }
  }
  if (refused && !started.length && !p.running) return refused;
  return { ok: true, started, left: p.left - started.length };
}

/* ------------------------------------------------------------------ */
/* Review                                                               */
/* ------------------------------------------------------------------ */

export type LoadedDraft = { draft: DraftRow; documents: CouncilDocumentRow[]; reads: CouncilReadRow[]; searches: SearchRow[]; base: RulePack | null; /** The pack has moved on since this draft was started. */ baseMoved: number | null; worked: Worked; names: Map<string, string>; /** What the app decided about areas. */ decided: AreaDecisions; progress: Progress | null; input: DraftInput };

export async function loadDraft(db: SupabaseClient, actor: Actor, id: string, now = new Date()): Promise<LoadedDraft | null> {
  const draft = await draftOf(db, actor, id);
  if (failed(draft)) return null;
  const [documents, reads, searches, packs, members] = await Promise.all([
    db.from("council_documents").select(DOCUMENT).eq("draft_id", draft.id).neq("status", "uploading").order("created_at"),
    db.from("council_reads").select("id, document_id, pages, status, error, created_at, updated_at, output, issues").eq("draft_id", draft.id).order("created_at"),
    db.from("council_searches").select("id, status, error, created_at, updated_at, result, issues").eq("draft_id", draft.id).order("created_at", { ascending: false }).limit(5),
    orgPacks(db, draft.org_id),
    db.from("memberships").select("user_id, display_name").eq("org_id", draft.org_id),
  ]);
  if (documents.error || reads.error || searches.error || !packs) {
    console.error("council draft load failed:", documents.error?.code ?? reads.error?.code ?? searches.error?.code ?? "packs");
    return null;
  }
  const docs = documents.data as unknown as CouncilDocumentRow[];
  const rows = (reads.data as unknown as CouncilReadRow[]).map((r) => (r.status === "running" && stale(r.updated_at, now) ? { ...r, status: "failed" as const, error: "It stopped before finishing. Read it again." } : r)).map((r) => {
    const title = docs.find((x) => x.id === r.document_id)?.title;
    return title ? (retitled(r as DraftRead, title) as CouncilReadRow) : r;
  });
  const base = draft.base_pack_id ? (packs.find((p) => p.id === draft.base_pack_id) ?? null) : null;
  const names = new Map((members.data ?? []).flatMap((m) => (m.display_name ? [[m.user_id as string, m.display_name as string] as const] : [])));
  const latest = (searches.data as unknown as SearchRow[]).map((s) => readFinder(s.result)).find((r) => r);
  const list = docs.map(draftDocument);
  const decided = decideAreas({ council: draft.council, isUpdate: !!draft.base_pack_id, method: draft.area_method, areas: draft.areas, decided: draft.decided, addresses: draft.test_addresses, documents: docs.flatMap((x, n) => (x.status === "stored" ? [{ ...list[n], url: x.url, found: x.found }] : [])), reads: inForce(rows as DraftRead[]), finder: latest ?? null });
  const input: DraftInput = {
    areaNotes: areaProblems(decided),
    planNotes: [
      ...decided.contributions.doubts,
      // Read when the page is opened: still missing here, its file or text couldn't be read, so its cap and what it replaces aren't known.
      ...docs.filter((d) => d.type === "contributions" && d.status === "stored" && !d.found?.plan).map((d) => `${d.title}: its text couldn't be checked, so what it charges is unconfirmed. Reload the page to try again.`),
    ],
    plans: decided.contributions.plans,
    planFacts: Object.fromEntries(docs.map((d) => [d.id, d.found?.plan])),
    gapsClosed: Array.isArray(draft.decided?.gapsClosed) ? draft.decided.gapsClosed : [],
    replacing: (latest?.replacing ?? []).map((r) => [r.what, r.status, r.date].filter(Boolean).join(". ")),
    council: draft.council, lep: draft.lep, zone: draft.zone, areaMethod: decided.method, areas: decided.areas, addresses: draft.test_addresses, decisions: draft.decisions,
    documents: list,
    reads: rows as DraftRead[],
    base, names,
    hpc: PACKS.flatMap((p) => p.contributions).find((c) => c.id === "hpc") ?? null,
    packIds: packs.map((p) => p.id),
    today: sydneyDay(now),
  };
  return {
    draft, documents: docs, reads: rows, base, names, decided, input,
    worked: workOut(input),
    progress: progressOf(readPlanOf(draft.read_plan), rows as DraftRead[]),
    searches: (searches.data as unknown as SearchRow[]).map((s) => ({ ...s, result: readFinder(s.result), ...(s.status === "running" && stale(s.updated_at, now) ? { status: "failed" as const, error: "It stopped before finishing. Search again." } : {}) })),
    baseMoved: base && base.version !== draft.base_version ? base.version : null,
  };
}

export const draftDocument = (d: CouncilDocumentRow): DraftDocument => ({ id: d.id, type: d.type, title: d.title, page_count: d.page_count, parts: d.found?.chosen ? { topics: [{ label: "Pages you chose", pages: d.found.chosen }], parts: toReads([{ label: "Pages you chose", pages: d.found.chosen }]) } : (d.parts[0] ?? null), scanned: d.scanned_pages });

/** Records what a person decided about one item, against the draft as it stands now. `raw` null takes the decision back. */
export function decide(db: SupabaseClient, actor: Actor, id: string, key: unknown, raw: unknown, now = new Date()): Promise<{ ok: true } | Fail> {
  return runSave(async () => {
    const l = await loadDraft(db, actor, id, now);
    if (!l) return fail(NO_DRAFT);
    if (l.draft.status !== "open") return fail(PUBLISHED);
    const item = l.worked.items.find((x) => x.key === key);
    if (!item || typeof key !== "string") return fail(STALE_ITEM);
    const decisions = { ...l.draft.decisions };
    if (raw === null) delete decisions[key];
    else {
      const p = parseDecision(raw, item, l.documents.map(draftDocument), { by: actor.userId, at: now.toISOString() });
      if (!p.ok) return p;
      decisions[key] = p.decision;
    }
    return patchDraft(db, l.draft, { decisions });
  });
}

export type DraftSummary = { id: string; council: string; lep: string | null; updates: string | null; updatedAt: string; documents: number; reads: number };

/** Every open draft, latest first. */
type Contents = { decisions: object | null; decided: object | null; test_addresses?: unknown[] | null; council_documents: unknown[]; council_reads: unknown[] };
/** Nobody has added anything: what "Check for updates" makes to hold its search. */
export const untouched = (d: Contents): boolean => !d.council_documents.length && !d.council_reads.length && !d.test_addresses?.length && !Object.keys(d.decisions ?? {}).length && !Object.keys(d.decided ?? {}).length;

/** Open drafts. One that only holds a check for updates is left out: its council's own page shows it. */
export async function listDrafts(db: SupabaseClient, orgId: string): Promise<DraftSummary[] | null> {
  const r = await db.from("council_drafts").select("id, council, lep, base_pack_id, updated_at, decisions, decided, test_addresses, council_documents(status), council_reads(status), council_searches(id)").eq("org_id", orgId).eq("status", "open").order("updated_at", { ascending: false });
  if (r.error) {
    console.error("council drafts list failed:", r.error.code);
    return null;
  }
  return (r.data as unknown as ({ id: string; council: string; lep: string | null; base_pack_id: string | null; updated_at: string; council_documents: { status: string }[]; council_reads: { status: string }[]; council_searches: unknown[] } & Contents)[]).filter((d) => !(d.base_pack_id && d.council_searches.length && untouched(d))).map((d) => ({
    id: d.id, council: d.council, lep: d.lep, updates: d.base_pack_id, updatedAt: d.updated_at,
    documents: d.council_documents.filter((x) => x.status === "stored").length,
    reads: d.council_reads.filter((x) => x.status === "ok" || x.status === "partial").length,
  }));
}
