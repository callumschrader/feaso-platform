/**
 * One row per value (A2b): which To resolve items belong to a row, and the one
 * status word the row shows. The word comes only from the To resolve items
 * (the same list as the rail, the close-out lists and the gate), so every place
 * agrees; "Confirmed" shows only on a row with a Confirmed box that is ticked.
 */
import type { ResolveItem, StatusWord } from "./to-resolve.ts";

export type RowWord = StatusWord | "Confirmed" | "Complies" | "Fails" | "Check" | "Fails: variation sought";
export type RowTone = "good" | "warn" | "bad";

/** Most pressing first. */
export const ROW_STATUS_ORDER: readonly StatusWord[] = ["Flag", "Differs", "Couldn't check", "Gap", "Duplicate?", "Unconfirmed"];

/** The items for a row: those naming one of its fields. */
export function rowItems<T extends Pick<ResolveItem, "field">>(items: readonly T[], fields: readonly string[]): T[] {
  return fields.length ? items.filter((i) => fields.includes(i.field)) : [];
}

/**
 * The row's word: the most pressing item's status; else "Confirmed" when the
 * row has a Confirmed box and it is ticked (`confirmed` true); else none.
 */
export function rowStatus({ items, confirmed }: { items: readonly Pick<ResolveItem, "status">[]; confirmed?: boolean }): RowWord | null {
  for (const w of ROW_STATUS_ORDER) if (items.some((i) => i.status === w)) return w;
  return confirmed === true ? "Confirmed" : null;
}

/** Colour family for a word (always shown with the word itself, never colour alone). */
export function rowTone(word: RowWord): RowTone {
  if (word === "Confirmed" || word === "Complies") return "good";
  if (word === "Flag" || word === "Fails" || word === "Duplicate?") return "bad";
  return "warn";
}

/** A standards test's word, as the old pill read: variation sought, then unconfirmed, then the result. */
export function testWord(t: { status: "pass" | "fail" | "unresolved"; unconfirmed?: readonly unknown[] | null; variation?: "sought" | "not-needed" }): RowWord {
  if (t.variation === "sought") return "Fails: variation sought";
  if (t.unconfirmed?.length) return "Unconfirmed";
  return t.status === "pass" ? "Complies" : t.status === "fail" ? "Fails" : "Check";
}

/** A value typed into a row, as its collapsed line shows it: "—" when empty, else with its unit (":1" joins without a space). */
export function draftValue(v: string, unit = ""): string {
  const t = v.trim();
  if (!t) return "—";
  if (!unit) return t;
  return unit === ":1" ? `${t}:1` : `${t} ${unit}`;
}
