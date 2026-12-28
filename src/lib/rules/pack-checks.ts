/**
 * When a council's rule pack was last checked for newer documents (Package
 * D5d; owner, 29 Dec 2026). Pure, tested. Kept in
 * `organisations.defaults.packChecks`, by pack and version, so it says nothing
 * about another version and the engine request never reads it.
 *
 * Reaching the recheck date changes no value: it only asks an Admin to run
 * "Check for updates". Values turn Unconfirmed once a newer document is found.
 * Built-in council packs have their checks here too. State packs don't: the
 * search can't read SEPPs, and their date is a known amendment's start.
 */
import { PACKS } from "./packs.ts";
import type { NewerDocument, RulePack } from "./types.ts";

export type PackCheck = {
  version: number;
  checkedOn: string;
  by: string | null;
  /** The next recheck date (YYYY-MM-DD); null: none set. */
  next: string | null;
  /** In force and newer than the pack's own; empty when none was found. */
  newer: NewerDocument[];
  /** Why a newer document found doesn't change these rules. */
  note: string | null;
  /** The search it rests on (council_searches), so its result isn't asked about twice. */
  search?: string | null;
};
export type PackChecks = Record<string, PackCheck[]>;

const KEEP = 12;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v;

/** "2026-12-29" + 12 → "2027-12-29"; a day the month doesn't have becomes its last. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate()))).toISOString().slice(0, 10);
}
export const RECHECK_MONTHS = 12;

export function readPackChecks(defaults: unknown): PackChecks {
  const all = isObj(defaults) && isObj(defaults.packChecks) ? defaults.packChecks : {};
  return Object.fromEntries(
    Object.entries(all).map(([id, list]) => [
      id,
      (Array.isArray(list) ? list : []).flatMap((c): PackCheck[] => {
        if (!isObj(c) || !Number.isInteger(c.version) || !isDate(c.checkedOn)) return [];
        const newer = (Array.isArray(c.newer) ? c.newer : []).flatMap((n): NewerDocument[] =>
          isObj(n) && (n.kind === "lep" || n.kind === "dcp" || n.kind === "contributions") && text(n.title) ? [{ kind: n.kind, title: n.title as string, date: text(n.date), url: text(n.url), note: text(n.note) }] : [],
        );
        return [{ version: c.version as number, checkedOn: c.checkedOn, by: text(c.by), next: isDate(c.next) ? c.next : null, newer, note: text(c.note), ...(text(c.search) ? { search: text(c.search) } : {}) }];
      }),
    ]),
  );
}

export const checkOf = (checks: PackChecks, id: string, version: number): PackCheck | null => checks[id]?.find((c) => c.version === version) ?? null;

/** The defaults with one version's check replaced, or taken out (null). Every other default is kept. */
export function withPackCheck(defaults: unknown, id: string, version: number, check: Omit<PackCheck, "version"> | null): Record<string, unknown> {
  const checks = readPackChecks(defaults);
  const rest = (checks[id] ?? []).filter((c) => c.version !== version);
  const list = check ? [{ ...check, version }, ...rest].sort((a, b) => b.version - a.version).slice(0, KEEP) : rest;
  const next = { ...checks, [id]: list };
  if (!list.length) delete next[id];
  return { ...(isObj(defaults) ? defaults : {}), packChecks: next };
}

/** The day an Admin is asked to check a council pack for newer documents; null when no date is set. */
export const nextCheck = (pack: RulePack, checks: PackChecks): string | null => {
  const c = checkOf(checks, pack.id, pack.version);
  return c ? c.next : pack.recheckBy;
};

/** An organisation's stored packs with what the checks found, and any built-in council pack a check has put in doubt. */
export function withNewer(stored: readonly RulePack[], defaults: unknown): RulePack[] {
  const checks = readPackChecks(defaults);
  const mark = (p: RulePack): RulePack => {
    const newer = checkOf(checks, p.id, p.version)?.newer ?? [];
    return newer.length ? { ...p, newer } : p;
  };
  const builtIn = PACKS.filter((p) => p.kind === "council" && !stored.some((s) => s.id === p.id)).map(mark).filter((p) => p.newer);
  return [...stored.map(mark), ...builtIn];
}
