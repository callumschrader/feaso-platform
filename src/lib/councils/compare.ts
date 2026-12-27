/**
 * Marks what was read against a hand-built pack, rule by rule (Package D5a).
 * Pure, tested; used by scripts/live-council.mts only. A difference isn't
 * settled here: either side may be wrong, so both go to a person with the
 * page.
 */
import { roadKey } from "../planning/boundaries.ts";
import { bandValue, levyText, ruleText, setbackAt } from "../rules/value.ts";
import type { Rule, RulePack, RuleValue } from "../rules/types.ts";
import type { Use } from "./slots.ts";
import { numbersIn } from "./text.ts";
import type { Candidate, combine, PermissionRead } from "./validate.ts";

/** Where a hand-built rule should turn up. `not`: uses the text leaves out, so claiming one is wrong. */
export type Known = { slot: string; uses: Use[]; not?: Use[] } | { skip: string };
export type KnownPack = { rules: Record<string, Known>; permissions: boolean; levy: string | null; majorRoads: boolean };

/** match: the same figures. conditional: the same figures, but read as applying only in some cases, so the draft wouldn't test it until a person edits it. words: found, a person compares the wording. wrong: different. missed: not found. */
export type Mark = "match" | "conditional" | "words" | "wrong" | "missed";
export type Line = { id: string; label: string; area: "LEP" | "DCP" | "Contributions" | "Permissibility"; hand: string; read: string; mark: Mark; /** Raised by the free checks. */ flags: string[]; page: number | null; clause: string; clauseDiffers: boolean; remark: string | null };

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const eq = (a: number | null, b: number | null) => (a === null || b === null ? a === b : near(a, b));
type Steps = Extract<RuleValue, { type: "bands" }>;

const edgesOf = (v: RuleValue): number[] => (v.type === "bands" ? [v.from, ...v.bands.flatMap((b) => [b.upTo, b.under])].filter((n): n is number => n !== undefined) : []);
const at = (v: RuleValue, x: number): number | null => (v.type === "number" ? v.value : v.type === "bands" ? (x < (v.from ?? 0) ? null : bandValue(v.bands, x)) : null);

/** `strict` (an LEP standard): where a table starts is part of the rule. */
export function compareValues(hand: RuleValue, read: RuleValue, readWords: string, strict: boolean): { mark: Exclude<Mark, "missed" | "conditional"> | null; remark: string | null } {
  if (hand.type === "text" || read.type === "text") {
    const wanted = hand.type === "text" ? numbersIn(hand.text) : hand.type === "number" ? [hand.value] : hand.type === "bands" ? hand.bands.map((b) => b.value) : [];
    const have = numbersIn(readWords);
    const missing = wanted.filter((n) => !have.some((h) => near(h, n)));
    return { mark: "words", remark: missing.length ? `Numbers not in it: ${missing.join(", ")}` : wanted.length ? "Same numbers" : null };
  }
  // A map and a table answer different questions: not a wrong reading of each other.
  if ((hand.type === "from") !== (read.type === "from")) return { mark: null, remark: null };
  if (hand.type === "from" && read.type === "from") return { mark: hand.from === read.from ? "match" : "wrong", remark: null };
  if (hand.type === "by_height" && read.type === "by_height") {
    for (const f of [5, 6, 8, 9, 11, 12, 15]) for (const h of [3, 4.5, 6, 7, 8, 9]) if (!eq(setbackAt(hand.bands, f, h), setbackAt(read.bands, f, h))) return { mark: "wrong", remark: `At ${f} m of frontage and ${h} m high` };
    return { mark: "match", remark: null };
  }
  const flat = (v: RuleValue): v is Steps | Extract<RuleValue, { type: "number" }> => v.type === "number" || v.type === "bands";
  if (flat(hand) && flat(read)) {
    const xs = [...new Set([1, 1e6, ...[...edgesOf(hand), ...edgesOf(read)].flatMap((e) => [e - 1, e, e + 1])])].filter((x) => x > 0);
    let gap: number | null = null;
    for (const x of xs) {
      const [a, b] = [at(hand, x), at(read, x)];
      if (a !== null && b !== null && !near(a, b)) return { mark: "wrong", remark: `At ${x}: ${a} by hand, ${b} read` };
      if ((a === null) !== (b === null)) gap ??= x;
    }
    // "451 to 600" may be held as from 450 or 451.
    const [f1, f2] = [hand, read].map((v) => (v.type === "bands" ? (v.from ?? 0) : 0));
    const starts = gap !== null && Math.abs(f1 - f2) > 1;
    const basis = hand.type === "bands" && read.type === "bands" && hand.basis !== read.basis ? `Read by ${read.basis.replace("_", " ")}, by hand ${hand.basis.replace("_", " ")}` : null;
    if (starts && strict) return { mark: "wrong", remark: `The table starts at ${f1 || "nothing"} by hand, ${f2 || "nothing"} read` };
    if (basis) return { mark: strict ? "wrong" : "match", remark: basis };
    return { mark: "match", remark: starts ? `The table starts at ${f1 || "nothing"} by hand, ${f2 || "nothing"} read` : null };
  }
  return { mark: JSON.stringify(hand) === JSON.stringify(read) ? "match" : "wrong", remark: null };
}

const asRule = (value: RuleValue, unit: string) => ({ value, unit }) as Rule;
const wordsOf = (c: Candidate) => [c.value.type === "text" ? c.value.text : ruleText(asRule(c.value, "")), c.note, c.condition, ...c.quotes.map((q) => q.quote)].filter(Boolean).join(" ");
/** "cl 4.4A(3)" → "4.4a": sub-clauses are often cited or left off. */
const clauseKey = (s: string): string | null => /(\d+(?:\.\d+)+[a-z]*)/i.exec(s.replace(/^ch(apter)?\s*[\d.]+/i, ""))?.[1].toLowerCase() ?? null;

const RANK: Record<Mark, number> = { match: 0, conditional: 1, words: 2, wrong: 3, missed: 4 };

export type Report = { lines: Line[]; skipped: { id: string; label: string; why: string }[]; /** Read, but not in the hand-built pack for that use. `differs`: another figure for something the pack has. */ extras: { candidate: Candidate; differs: string | null }[]; score: Score };
export type Score = {
  lepWrong: number;
  permissionWrong: number;
  dcpFound: number;
  /** Of those, the ones carrying a condition a person must clear or keep. */
  dcpConditional: number;
  dcpTotal: number;
  wrongUnflagged: number;
  /** The owner's pass mark (27 Dec 2026), before the "words" lines are read by a person. */
  passes: boolean;
};

export function compareWithPack(hand: RulePack, known: KnownPack, found: ReturnType<typeof combine>): Report {
  const lines: Line[] = [];
  const skipped: Report["skipped"] = [];
  const matched = new Set<Candidate>();
  const differs = new Map<Candidate, string>();
  for (const r of hand.rules) {
    const k = known.rules[r.id];
    if (!k || "skip" in k) {
      skipped.push({ id: r.id, label: r.label, why: k ? k.skip : "Not mapped to anything asked for" });
      continue;
    }
    const strict = r.kind === "standard";
    const tries = found.rules
      .filter((c) => c.slot === k.slot && c.uses.some((u) => k.uses.includes(u)))
      .flatMap((c) => {
        const v = compareValues(r.value, c.value, wordsOf(c), strict);
        if (!v.mark) return [];
        const over = (k.not ?? []).filter((u) => c.uses.includes(u));
        const short = k.uses.filter((u) => !c.uses.includes(u));
        // A rule given only for some land isn't the general one.
        const partial = c.condition || c.areas ? "Read as applying only to some land" : null;
        const mark: Mark = over.length ? "wrong" : partial && v.mark === "match" ? "conditional" : v.mark;
        return [{ c, mark, remark: [over.length ? `Also given to ${over.join(", ")}` : null, partial, short.length ? `Not given to ${short.join(", ")}` : null, v.remark].filter(Boolean).join(". ") || null }];
      })
      .sort((a, b) => RANK[a.mark] - RANK[b.mark] || Number(!!a.remark?.includes("Numbers not in it")) - Number(!!b.remark?.includes("Numbers not in it")) || Number(!!a.c.condition) - Number(!!b.c.condition));
    // Only conditional rules turned up: the general one was missed.
    const best = tries.find((t) => t.mark !== "wrong" || !(t.c.condition || t.c.areas));
    for (const t of tries) if (t !== best && t.mark === "wrong" && !t.c.condition && !t.c.areas) differs.set(t.c, r.id);
    if (best) matched.add(best.c);
    const hk = clauseKey(r.clause);
    lines.push({
      id: r.id,
      label: r.label,
      area: strict ? "LEP" : "DCP",
      hand: ruleText(r),
      read: best ? ruleText(asRule(best.c.value, r.unit)) : "",
      mark: best?.mark ?? "missed",
      flags: best?.c.flags ?? [],
      page: best?.c.quotes[0]?.page ?? null,
      clause: best?.c.clause ?? "",
      clauseDiffers: !!best && ((hk !== null && clauseKey(best.c.clause) !== hk) || (best.c.doc === "lep") !== strict),
      remark: best?.remark ?? null,
    });
  }
  if (known.permissions) {
    const of = (use: Use, id: string, label: string, value: string | undefined): void => {
      const p: PermissionRead | undefined = found.permissions.find((x) => x.use === use);
      lines.push({ id, label, area: "Permissibility", hand: value ?? "", read: p?.value ?? "", mark: !p ? "missed" : p.value === value ? "match" : "wrong", flags: p?.flags ?? [], page: p?.quotes[0]?.page ?? null, clause: p?.clause ?? "", clauseDiffers: false, remark: p ? `By "${p.term}"` : null });
    };
    const d = hand.pathways.dual_occ;
    of("house", "permission:house", "Dwelling house", hand.pathways.kdr?.permission?.value);
    of("dual_attached", "permission:dual_attached", "Dual occupancy (attached)", d?.permission?.value);
    of("dual_detached", "permission:dual_detached", "Dual occupancy (detached)", (d?.detachedPermission ?? d?.permission)?.value);
    of("semi", "permission:semi", "Semi-detached", hand.pathways.semi_torrens?.permission?.value);
  }
  if (known.levy) {
    const h = hand.contributions.find((c) => c.id === known.levy)!;
    const same = (l: { bands: unknown }) => JSON.stringify(l.bands) === JSON.stringify(h.percentOfCost);
    const l = found.levies.find(same) ?? found.levies.find((x) => x.bands);
    lines.push({ id: h.id, label: h.label, area: "Contributions", hand: levyText(h.percentOfCost!), read: l?.bands ? levyText(l.bands) : "", mark: !l ? "missed" : same(l) ? "match" : "wrong", flags: l?.flags ?? [], page: l?.quotes[0]?.page ?? null, clause: l?.clause ?? "", clauseDiffers: false, remark: null });
  }
  if (known.majorRoads && hand.majorRoads) {
    const [h, m] = [hand.majorRoads, found.majorRoads];
    const key = roadKey;
    const mine = new Set(m?.roads.map((r) => key(r.name)));
    const theirs = new Set(h.roads.map((r) => key(r.name)));
    const absent = h.roads.filter((r) => !mine.has(key(r.name))).map((r) => r.name);
    const more = (m?.roads ?? []).filter((r) => !theirs.has(key(r.name))).map((r) => r.name);
    lines.push({ id: "majorRoads", label: "Front setback on major roads", area: "DCP", hand: `${h.setback} m, ${h.roads.length} roads`, read: m ? `${m.setback} m, ${m.roads.length} roads` : "", mark: !m ? "missed" : near(m.setback, h.setback) && !absent.length && !more.length ? "match" : "wrong", flags: m?.flags ?? [], page: m?.quotes[0]?.page ?? null, clause: m?.clause ?? "", clauseDiffers: false, remark: [absent.length ? `Not read: ${absent.join(", ")}` : null, more.length ? `Not in the pack: ${more.join(", ")}` : null].filter(Boolean).join(". ") || null });
  }
  const wrong = lines.filter((l) => l.mark === "wrong");
  const dcp = lines.filter((l) => l.area === "DCP" || l.area === "Contributions");
  const score = {
    lepWrong: wrong.filter((l) => l.area === "LEP").length,
    permissionWrong: wrong.filter((l) => l.area === "Permissibility").length,
    dcpFound: dcp.filter((l) => l.mark === "match" || l.mark === "conditional" || l.mark === "words").length,
    dcpConditional: dcp.filter((l) => l.mark === "conditional").length,
    dcpTotal: dcp.length,
    wrongUnflagged: wrong.filter((l) => !l.flags.length).length + [...differs.keys()].filter((c) => !matched.has(c) && !c.flags.length).length,
  };
  return {
    lines,
    skipped,
    extras: found.rules.filter((c) => !matched.has(c)).map((candidate) => ({ candidate, differs: differs.get(candidate) ?? null })),
    score: { ...score, passes: !score.lepWrong && !score.permissionWrong && !score.wrongUnflagged && score.dcpFound >= 0.9 * score.dcpTotal },
  };
}

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ");
const MARKS: Record<Mark, string> = { match: "✓ match", conditional: "✓ figures, with a condition", words: "≈ compare the words", wrong: "✖ differs", missed: "– missed" };

/** The comparison as Markdown, for the owner. */
export function reportText(title: string, r: Report): string {
  const s = r.score;
  const out = [`# ${title}`, ""];
  out.push(`- LEP standards that differ: ${s.lepWrong}. Permissibility answers that differ: ${s.permissionWrong}.`);
  out.push(`- DCP and contribution rules found: ${s.dcpFound} of ${s.dcpTotal}${s.dcpTotal ? ` (${Math.round((100 * s.dcpFound) / s.dcpTotal)}%)` : ""}. Leaving out the ${s.dcpConditional} read with a condition: ${s.dcpFound - s.dcpConditional}${s.dcpTotal ? ` (${Math.round((100 * (s.dcpFound - s.dcpConditional)) / s.dcpTotal)}%)` : ""}.`);
  out.push(`- Differences with no flag: ${s.wrongUnflagged}.`);
  out.push(`- Pass mark, before anyone reads the wording: ${s.passes ? "met" : "not met"}.`);
  for (const area of ["Permissibility", "LEP", "DCP", "Contributions"] as const) {
    const ls = r.lines.filter((l) => l.area === area);
    if (!ls.length) continue;
    out.push("", `## ${area}`, "", "| Rule | Hand-built | Read | Result | Page | Clause read | Flags and remarks |", "|---|---|---|---|---|---|---|");
    for (const l of ls) out.push(`| ${cell(l.label)} | ${cell(l.hand)} | ${cell(l.read)} | ${MARKS[l.mark]} | ${l.page ?? ""} | ${cell(l.clause)}${l.clauseDiffers ? " (differs)" : ""} | ${cell([l.remark, ...l.flags].filter(Boolean).join(". "))} |`);
  }
  if (r.extras.length) {
    out.push("", "## Read, but not in the hand-built pack", "", "| Slot | Uses | Read | Page | Clause | Flags |", "|---|---|---|---|---|---|");
    for (const { candidate: c, differs } of r.extras) out.push(`| ${c.slot} | ${c.uses.join(", ")} | ${cell(ruleText(asRule(c.value, "")))} | ${c.quotes[0]?.page ?? ""} | ${cell(`${c.instrument} ${c.clause}`)} | ${cell([differs ? `Another figure for ${differs}` : null, ...c.flags].filter(Boolean).join(". "))} |`);
  }
  if (r.skipped.length) {
    out.push("", "## Not scored", "");
    for (const k of r.skipped) out.push(`- ${k.label} (${k.id}): ${k.why}`);
  }
  return `${out.join("\n")}\n`;
}
