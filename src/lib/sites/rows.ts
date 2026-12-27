/**
 * One row per value (A2b): which To resolve items belong to a row, and the one
 * status word the row shows. The word comes only from the To resolve items
 * (the same list as the rail, the close-out lists and the gate), so every place
 * agrees; "Confirmed" shows only on a row with a Confirmed box that is ticked.
 */
import { money } from "./format.ts";
import type { ResolveItem, StatusWord } from "./to-resolve.ts";

export type RowWord = StatusWord | "Check later" | "Confirmed" | "Complies" | "Fails" | "Check" | "Fails: variation sought" | "Used" | "Not used";
export type RowTone = "good" | "warn" | "bad" | "plain";

/** Most pressing first. */
export const ROW_STATUS_ORDER: readonly StatusWord[] = ["Flag", "Differs", "Couldn't check", "Gap", "Duplicate?", "Unconfirmed"];

/** The items for a row: those naming one of its fields, or (a sale's row, where every item's field is "sales") one of its item ids. */
export function rowItems<T extends Pick<ResolveItem, "field" | "id">>(items: readonly T[], fields: readonly string[], ids: readonly string[] = []): T[] {
  if (!fields.length && !ids.length) return [];
  return items.filter((i) => fields.includes(i.field) || ids.includes(i.id));
}

/** A sale's To resolve item ids (to-resolve.ts): unconfirmed, and possible duplicate. */
export function saleItemIds(saleId: string): string[] {
  return [`unconfirmed:sale:${saleId}`, `duplicates:${saleId}`];
}

/**
 * The row's word: the most pressing item's status; else "Check later" when it
 * was accepted for now (`later`, D1); else "Confirmed" when the
 * row has a Confirmed box and it is ticked (`confirmed` true); else none.
 */
export function rowStatus({ items, later = 0, confirmed }: { items: readonly Pick<ResolveItem, "status">[]; later?: number; confirmed?: boolean }): RowWord | null {
  for (const w of ROW_STATUS_ORDER) if (items.some((i) => i.status === w)) return w;
  if (later > 0) return "Check later";
  return confirmed === true ? "Confirmed" : null;
}

/** Colour family for a word (always shown with the word itself, never colour alone). */
export function rowTone(word: RowWord): RowTone {
  if (word === "Confirmed" || word === "Complies" || word === "Used") return "good";
  if (word === "Not used") return "plain";
  if (word === "Flag" || word === "Fails" || word === "Duplicate?") return "bad";
  return "warn";
}

/** A standards test's word, as the old pill read: variation sought, then unconfirmed, then the result. */
export function testWord(t: { status: "pass" | "fail" | "unresolved"; unconfirmed?: readonly unknown[] | null; variation?: "sought" | "not-needed" }): RowWord {
  if (t.variation === "sought") return "Fails: variation sought";
  if (t.unconfirmed?.length) return "Unconfirmed";
  return t.status === "pass" ? "Complies" : t.status === "fail" ? "Fails" : "Check";
}

/**
 * A value typed into a row, as its collapsed line shows it: "—" when empty;
 * "$" and "$/m²" as money; "%", "% p.a." and ":1" joined without a space;
 * any other unit after a space. Text that isn't a number shows as typed.
 */
export function draftValue(v: string, unit = ""): string {
  const t = v.trim();
  if (!t) return "—";
  if (!unit) return t;
  const n = Number(t.replace(/[\s,$]/g, ""));
  if (unit === "$" || unit === "$/m²") return Number.isFinite(n) ? `${money(n)}${unit === "$/m²" ? "/m²" : ""}` : t;
  return unit === ":1" || unit.startsWith("%") ? `${t}${unit}` : `${t} ${unit}`;
}
