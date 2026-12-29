/**
 * Publishing a rule pack version (Package D5d): which version is in force on
 * a day, the exact pack to store, its evidence, and every reason to refuse.
 * Pure, tested. Versions are only ever added: going back, withdrawing and
 * cancelling each add one.
 */
import { createHash } from "node:crypto";
import { stripContacts } from "../documents/money.ts";
import { canonicalJson } from "../sites/results.ts";
import { isDate } from "../rules/pack-checks.ts";
import { PACKS } from "../rules/packs.ts";
import type { RulePack } from "../rules/types.ts";
import { storedPacks } from "../rules/versions.ts";
import { packIssues } from "../rules/validate.ts";
import type { Worked } from "./draft.ts";

export type VersionRow = { id: string; org_id: string; pack_id: string; version: number; starts_on: string; pack: RulePack | null; note: string | null; restored_from: number | null; published_by: string | null; created_at: string };

const builtIn = (id: string) => PACKS.find((p) => p.id === id && p.kind === "council") ?? null;

/** The row in force for each pack on a day: the highest version that has started. */
export function inForceOn(rows: readonly VersionRow[], day: string): VersionRow[] {
  const best = new Map<string, VersionRow>();
  for (const r of rows) if (r.starts_on <= day && r.version > (best.get(r.pack_id)?.version ?? 0)) best.set(r.pack_id, r);
  return [...best.values()].sort((a, b) => a.pack_id.localeCompare(b.pack_id));
}

/** Numbers carry on from the highest there has been, the built-in file's included. */
export const nextVersion = (rows: readonly VersionRow[], packId: string): number => Math.max(builtIn(packId)?.version ?? 0, ...rows.filter((r) => r.pack_id === packId).map((r) => r.version)) + 1;

/** Versions that would come into force after `day`, which a new one starting that day would overtake. One already overtaken is left out. */
export const overtaken = (rows: readonly VersionRow[], packId: string, day: string): VersionRow[] => rows.filter((r) => r.pack_id === packId && r.starts_on > day && inForceOn(rows, r.starts_on).includes(r));

export type Target = {
  packId: string;
  version: number;
  startsOn: string;
  /** Null: withdrawn, so the built-in pack is used again, or none. */
  pack: RulePack | null;
  restoredFrom: number | null;
};

/** The pack exactly as it will be stored. JSON drops undefined values, so it's checked after the same trip. */
export const storedCopy = (pack: RulePack, version: number, recheckBy: string | null): RulePack => {
  return JSON.parse(JSON.stringify({ ...pack, newer: undefined, version, recheckBy })) as RulePack;
};

/** Why it can't be published: the same checks as a built-in pack, and the same as when a site reads it. */
export function refusals(t: Target, rows: readonly VersionRow[], today: string): string[] {
  const out: string[] = [];
  if (!isDate(t.startsOn)) out.push("Give the day it starts.");
  else if (t.startsOn < today) out.push("The start date has passed. Choose today or later.");
  else if (t.startsOn > `${Number(today.slice(0, 4)) + 3}${today.slice(4)}`) out.push("The start date is more than three years away.");
  if (t.version !== nextVersion(rows, t.packId)) out.push("Another version was added meanwhile. Look at the before and after again.");
  if (!t.pack) return out;
  if (t.restoredFrom === null && t.pack.recheckBy !== null && !(isDate(t.pack.recheckBy) && t.pack.recheckBy > t.startsOn)) out.push("The recheck date has to be after the start date.");
  out.push(...packIssues(t.pack, [...new Set([...PACKS.map((p) => p.id), t.packId])]).map((m) => m.replace(`${t.packId}: `, "")));
  // Against what will be in force that day, and what's still to come.
  const others = rows.filter((r) => r.pack_id !== t.packId && (r.starts_on > t.startsOn || inForceOn(rows, t.startsOn).includes(r)));
  const row = { org_id: "", pack_id: t.packId, version: t.version, pack: t.pack };
  if (!out.length) {
    const mine = `${t.packId} v${t.version} isn't used: `;
    const problems = [[], ...others.map((x) => [x])].flatMap((o) => storedPacks([...o, row]).problems).filter((p) => p.startsWith(mine));
    out.push(...new Set(problems.map((p) => p.slice(mine.length))));
  }
  if (new TextEncoder().encode(JSON.stringify(t.pack)).length > 500_000) out.push("The rules are too large to store.");
  return out;
}

/** What the person was shown. If anything in it has moved since, publishing refuses. */
export const fingerprint = (t: Target, rows: readonly VersionRow[], draftUpdatedAt: string | null): string =>
  createHash("sha256").update(canonicalJson({ t, draftUpdatedAt, rows: rows.map((r) => [r.pack_id, r.version]).sort() })).digest("hex");

export const noteOf = (raw: unknown): string | null => (typeof raw === "string" ? stripContacts(raw, 400) || null : null);

type Evidence = { draft: string; items: { what: string; value: string; document: string; clause: string; page: number | null; quotes: { page: number; quote: string }[]; how: string }[]; plans: { title: string; none: string }[]; trimmed?: true };
const MAX_EVIDENCE = 900_000;

/** Kept with the version: where each rule came from and how it was settled. */
export function evidenceOf(draftId: string, w: Pick<Worked, "items" | "others">): Evidence {
  const items = w.items.map((i) => ({
    what: i.what, value: i.value, document: i.document, clause: i.clause, page: i.page,
    quotes: i.quotes.map((q) => ({ page: q.page, quote: q.quote })),
    how: i.decision ? [i.decision.text, i.decision.reason].filter(Boolean).join(": ") : i.state === "open" ? "Not reviewed: published as unconfirmed" : "Confirmed by the checks",
  }));
  const all: Evidence = { draft: draftId, items, plans: w.others.dropped.map((p) => ({ title: p.title, none: p.why })) };
  if (JSON.stringify(all).length <= MAX_EVIDENCE) return all;
  // The page stays, so the words can still be found in the document.
  return { ...all, items: items.map((i) => ({ ...i, quotes: [] })), trimmed: true };
}
