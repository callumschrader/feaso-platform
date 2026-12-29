/**
 * How a pack value is labelled on a site, and when it goes out of date.
 * Pure, tested.
 *
 * A control filled from a pack carries the source
 *   "From rule pack CB-Area2: Canterbury-Bankstown LEP 2023 cl 4.1A(5), checked 12 Dec 2026"
 * so its pack can be found again. Values read as Unconfirmed, until the pack
 * is updated or someone ticks the value again:
 *   state packs    from the recheck-by date (a known amendment starts then)
 *   council packs  once "Check for updates" has found a newer LEP or DCP; the
 *                  recheck date alone only reminds an Admin (owner, 29 Dec 2026)
 */
import type { Rule, RulePack } from "./types.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-12" → "12 Dec 2026". */
export function dayText(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** The day in Sydney, YYYY-MM-DD. */
export const sydneyDay = (at: Date): string => at.toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });

export function packSource(pack: RulePack, rule: Rule): string {
  return `From rule pack ${pack.id}: ${rule.instrument} ${rule.clause}, checked ${dayText(rule.checked)}`;
}

const PACK_SOURCE = /^From rule pack ([A-Za-z0-9-]+):/;

export const isPackSource = (source: string | null | undefined): boolean => PACK_SOURCE.test(source ?? "");

/** The pack a control's source names, or null when it didn't come from one. */
export function packOfSource(source: string | null | undefined, packs: readonly RulePack[]): RulePack | null {
  const id = PACK_SOURCE.exec(source ?? "")?.[1];
  return id ? (packs.find((p) => p.id === id) ?? null) : null;
}

export const packExpired = (pack: RulePack, today: string): boolean => (pack.kind === "council" ? !!pack.newer?.some((n) => n.kind !== "contributions") : pack.recheckBy !== null && today >= pack.recheckBy);
/** A newer contributions plan was found: only what the pack charges is in doubt. */
export const leviesExpired = (pack: RulePack): boolean => !!pack.newer?.some((n) => n.kind === "contributions");

/** Confirmed only while the pack is in date; VERIFY never is. */
export const ruleConfirmed = (pack: RulePack, rule: Rule, today: string): boolean => rule.status === "Confirmed" && !packExpired(pack, today);

/** The latest "checked 12 Dec 2026" (or "rechecked …") in a source, as YYYY-MM-DD. */
function lastChecked(source: string): string | null {
  const m = [...source.matchAll(/checked (\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/g)].at(-1);
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

/**
 * True when a control came from an out-of-date pack, and the value hasn't been
 * checked since. Without `today` the clock is read only for state packs, so
 * nothing else depends on it.
 */
export function sourceExpired(source: string | null | undefined, packs: readonly RulePack[], today?: string): boolean {
  const pack = packOfSource(source, packs);
  if (!source || !pack) return false;
  // Ticked again since the newer document was found: the tick stands. The pack's own "checked" date never does.
  if (pack.kind === "council") return packExpired(pack, "") && !/, rechecked \d/.test(source);
  if (!pack.recheckBy) return false;
  if (!packExpired(pack, today ?? sydneyDay(new Date()))) return false;
  const last = lastChecked(source);
  return last === null || last < pack.recheckBy;
}

/** The source after someone ticks an out-of-date pack value again. */
export function recheckedSource(source: string, day: string): string {
  return `${source.replace(/, rechecked \d{1,2} [A-Z][a-z]{2} \d{4}$/, "")}, rechecked ${dayText(day)}`;
}
