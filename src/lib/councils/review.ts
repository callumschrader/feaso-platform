/**
 * What a person is shown before a council's rules are published (owner, 27
 * Dec 2026): only the exceptions. A rule that passes every free check is
 * published as Confirmed, sourced to its document, clause and page; one with
 * any other flag, and anything expected but not found, waits for a person. Pure,
 * tested.
 */
import { SLOTS, slotOf, USE_LABELS, type DocType, type Use } from "./slots.ts";
import type { Candidate, combine } from "./validate.ts";

export type Found = ReturnType<typeof combine>;
/** A site is never tested on it: it's shown in words. */
export const informationOnly = (r: Pick<Candidate, "slot" | "value">): boolean => {
  const s = slotOf(r.slot)!;
  return r.value.type === "text" || !(s.control || s.measure || s.envelope);
};
/** The one test for publishing without a person. An information-only rule may carry its condition, which is shown with it (owner, 27 Dec 2026). */
export const passes = (r: { flags: readonly string[]; slot?: string; value?: Candidate["value"] | string }): boolean =>
  r.flags.length === 0 || (r.slot !== undefined && typeof r.value === "object" && informationOnly({ slot: r.slot, value: r.value }) && r.flags.every((f) => f.startsWith("Only where: ")));

export type Why = "condition" | "scanned" | "mismatch" | "gap";
export type Exception = { why: Why; what: string; clause: string; page: number | null; flags: string[]; /** A site could be tested on it once cleared; otherwise it's information only. */ tested: boolean };
export type Review = { confirmed: number; exceptions: Exception[] };

/** Scanned first, as nothing on such a page was checked; a condition only when it's the whole story. */
export const whyOf = (flags: readonly string[]): Why => (flags.some((f) => f.includes("scanned page")) ? "scanned" : flags.every((f) => f.startsWith("Only where: ")) ? "condition" : "mismatch");

export type Gap = { /** Null: permissibility, or contributions. */ slot: string | null; uses: Use[]; what: string };

/** Expected, but not found. `read`: the kinds of document read: a rule usually in an LEP isn't missing when no LEP was read. */
export function gapsOf(found: Found, read: readonly DocType[]): Gap[] {
  const has = (slot: string, u: Use) => [...found.rules, ...found.none].some((r) => r.slot === slot && r.uses.includes(u));
  return [
    ...(read.includes("lep") ? (["dual_attached", "semi"] as const).filter((u) => !found.permissions.some((p) => p.use === u)).map((u) => ({ slot: null, uses: [u], what: `Permissibility, ${USE_LABELS[u]}` })) : []),
    ...SLOTS.filter((s) => s.docs.every((d) => read.includes(d))).flatMap((s) => {
      const uses = (s.expect ?? []).filter((u) => !has(s.key, u));
      return uses.length ? [{ slot: s.key, uses, what: `${s.label}, ${uses.map((u) => USE_LABELS[u]).join(" and ")}` }] : [];
    }),
    ...(read.includes("contributions") && !found.levies.length ? [{ slot: null, uses: [], what: "Contributions" }] : []),
  ];
}

/** `read`: the kinds of document read. A rule usually in an LEP isn't missing when no LEP was read. */
export function reviewOf(found: Found, read: readonly DocType[]): Review {
  const all: { flags: string[]; clause: string; quotes: { page: number }[]; what: string; tested?: boolean; ok?: boolean }[] = [
    ...found.permissions.map((p) => ({ ...p, what: `Permissibility, ${USE_LABELS[p.use]}` })),
    ...found.rules.map((r) => ({ ...r, what: slotOf(r.slot)!.label, tested: !informationOnly(r), ok: passes(r) })),
    ...found.none.map((n) => ({ ...n, what: `${slotOf(n.slot)!.label}: the document says none` })),
    ...found.levies.map((l) => ({ ...l, what: "Contribution" })),
    ...(found.majorRoads ? [{ ...found.majorRoads, what: "Major roads" }] : []),
  ];
  const ok = (r: (typeof all)[number]) => r.ok ?? passes({ flags: r.flags });
  const gap = (what: string): Exception => ({ why: "gap", what, clause: "", page: null, flags: ["Expected, but not found in the pages read"], tested: true });
  return {
    confirmed: all.filter(ok).length,
    exceptions: [
      ...all.filter((r) => !ok(r)).map((r) => ({ why: whyOf(r.flags), what: r.what, clause: r.clause, page: r.quotes[0]?.page ?? null, flags: r.flags, tested: r.tested ?? true })),
      ...gapsOf(found, read).map((g) => gap(g.what)),
    ],
  };
}

export const WHY_LABELS: Record<Why, string> = { condition: "Has a condition to edit", scanned: "Scanned page", mismatch: "Quote or figure to check", gap: "Expected, not found" };

export function reviewText(r: Review): string {
  const rows = (["scanned", "mismatch", "condition", "gap"] as const).flatMap((w) => r.exceptions.filter((e) => e.why === w).map((e) => `| ${WHY_LABELS[w]} | ${e.what}${e.tested ? "" : " (information)"} | ${e.page ?? ""} | ${e.clause} | ${e.flags.join(". ").replace(/\|/g, "/")} |`));
  return [`- ${r.confirmed} would publish as Confirmed; ${r.exceptions.length} are shown as exceptions: ${r.exceptions.filter((e) => e.tested).length} a site could be tested on or charged by, ${r.exceptions.filter((e) => !e.tested).length} information only.`, "", "| Why | What | Page | Clause | Detail |", "|---|---|---|---|---|", ...rows, ""].join("\n");
}
