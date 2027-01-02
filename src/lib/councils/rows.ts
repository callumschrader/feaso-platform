/**
 * Is each figure in its own table row? (Package D5a). Pure, tested.
 *
 * A quote keeps a table's cells apart with "|". A row starts at a printed
 * range ("301 to 450 sqm") and runs to the next one; a sentence holding both
 * a range and a figure is a row by itself. A band passes only when its row
 * prints the same edges and the band's own value. Anything that can't be
 * placed is flagged, never assumed: a false alarm costs a look, a wrong
 * figure costs a site.
 */
import type { BandBasis, LevyBand, RuleValue } from "../rules/types.ts";
import { squash, tidy, type PageTexts } from "./text.ts";

export type Unit = "area" | "length" | "%" | "ratio" | "storeys" | "spaces" | "bedrooms" | "money" | null;
type Figure = { n: number; unit: Unit; at: number };
/** `loIn` and `hiIn`: whether the edge itself is in the range. */
export type Range = { lo: number | null; loIn: boolean; hi: number | null; hiIn: boolean; unit: Unit; at: number; end: number };
type Row = { range: Range; cells: Figure[][] };

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const DIGITS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6" };

const plain = (s: string): string =>
  tidy(s)
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/≥|>=/g, " ge ")
    .replace(/≤|<=/g, " le ")
    .replace(/>/g, " gt ")
    .replace(/</g, " lt ")
    .replace(/\s+/g, " ")
    // "Up to and including $100,000" is "up to $100,000".
    .replace(/\bup to and including\b/g, "up to")
    .replace(/\b(one|two|three|four|five|six)(?=[\s-]+(?:storeys?|bedrooms?|(?:car )?spaces?)\b)/g, (w) => DIGITS[w]);

const FIG = String.raw`(\$?)(\d+(?:\.\d+)?|(?<!\d)\.\d+)\s*-?\s*(%|per ?cent\b|mm\b|m\s?2(?!\d)|m²|sqm\b|sq\.? ?m\b|square met(?:re|er)s?|met(?:re|er)s?\b|m(?![a-z0-9])|storeys?\b|(?:car )?spaces?\b|bedrooms?\b|:\s?1(?!\d))?`;
const UNIT = (money: string, u: string | undefined): Unit =>
  money ? "money" : !u ? null : /^(%|per)/.test(u) ? "%" : /^(m\s?2|m²|sq)/.test(u) ? "area" : /^m/.test(u) ? "length" : u.startsWith(":") ? "ratio" : u.startsWith("storey") ? "storeys" : u.startsWith("bed") ? "bedrooms" : "spaces";
const figure = (money: string, n: string, u: string | undefined, at: number): Figure => ({ n: u === "mm" ? Number(n) / 1000 : Number(n), unit: UNIT(money, u), at });

/** Not "no less than 6m" or "must not be less than 275m²": those are the rule's figure, not a range. */
const NOT = String.raw`(?<!\b(?:no|not|not be|be no)\s)`;
const PATTERNS: [RegExp, (m: RegExpExecArray, f: Figure[]) => Omit<Range, "at" | "end" | "unit">][] = [
  [new RegExp(String.raw`\b(ge|gt) ${FIG} (?:and|to) (?:up to )?(le|lt|less than) ${FIG}`, "g"), (m, f) => ({ lo: f[0].n, loIn: m[1] === "ge", hi: f[1].n, hiIn: m[5] === "le" })],
  // "More than $100,000 and up to $200,000": from just above the first, to the second.
  [new RegExp(String.raw`${NOT}\b(more than|greater than|over|above|at least) ${FIG},? (?:and|but|to) (up to|not more than|no more than|less than|under|below) ${FIG}`, "g"), (m, f) => ({ lo: f[0].n, loIn: m[1] === "at least", hi: f[1].n, hiIn: /^(up to|not? more)/.test(m[5]) })],
  // "1 or 2 bedrooms": two sizes next to each other, never "2 or 4".
  [/(?<![\d.,$])(\d) or (\d)\s*-?\s*bedrooms?\b/g, (m, f) => ({ lo: Number(m[2]) === Number(m[1]) + 1 ? f[0].n : NaN, loIn: true, hi: f[1].n, hiIn: true })],
  [new RegExp(String.raw`${FIG} (?:to|and|-) (?:less than|under|lt) ${FIG}`, "g"), (_, f) => ({ lo: f[0].n, loIn: true, hi: f[1].n, hiIn: false })],
  [new RegExp(String.raw`(?:\bbetween )?${FIG} ?(?:to|and|-) ${FIG}`, "g"), (_, f) => ({ lo: f[0].n, loIn: true, hi: f[1].n, hiIn: true })],
  [new RegExp(String.raw`${FIG} (?:or|and) (?:more|greater|above|over|larger|wider)\b`, "g"), (_, f) => ({ lo: f[0].n, loIn: true, hi: null, hiIn: false })],
  [new RegExp(String.raw`${NOT}\b(up to|le) ${FIG}`, "g"), (_, f) => ({ lo: null, loIn: false, hi: f[0].n, hiIn: true })],
  [new RegExp(String.raw`${NOT}\b(less than|under|below|lt) ${FIG}`, "g"), (_, f) => ({ lo: null, loIn: false, hi: f[0].n, hiIn: false })],
  [new RegExp(String.raw`${NOT}\bge ${FIG}`, "g"), (_, f) => ({ lo: f[0].n, loIn: true, hi: null, hiIn: false })],
  [new RegExp(String.raw`${NOT}\b(?:more than|greater than|over|above|gt) ${FIG}`, "g"), (_, f) => ({ lo: f[0].n, loIn: false, hi: null, hiIn: false })],
];

const figuresIn = (t: string): Figure[] => [...t.matchAll(new RegExp(FIG, "g"))].map((m) => figure(m[1], m[2], m[3], m.index + m[1].length));

/** The figures in some words, by unit, leaving out ranges ("3 m or more in height") and figures with no unit. */
export function figuresByUnit(text: string): Map<Unit, number[]> {
  const t = plain(text);
  const ranges = rangesOf(t);
  const out = new Map<Unit, number[]>();
  for (const x of figuresIn(t)) if (x.unit !== null && !ranges.some((r) => x.at >= r.at && x.at < r.end)) out.set(x.unit, [...(out.get(x.unit) ?? []), x.n]);
  return out;
}

/** The ranges printed in a cell, longest forms first, none counted twice. Text must be `plain`. */
function rangesOf(t: string): Range[] {
  const out: Range[] = [];
  for (const [re, make] of PATTERNS)
    for (const m of t.matchAll(re)) {
      const [at, end] = [m.index, m.index + m[0].length];
      if (out.some((r) => at < r.end && end > r.at)) continue;
      const f = figuresIn(m[0]);
      const units = [...new Set(f.map((x) => x.unit).filter((u) => u !== null))];
      // "1m to 3 storeys" isn't a range of one thing.
      // Nor is "up to 1.3:1" or "up to 50%": that's a limit, the rule's own figure.
      if (!f.length || units.length > 1 || units[0] === "ratio" || units[0] === "%") continue;
      const r = make(m as unknown as RegExpExecArray, f);
      if (r.lo !== null && r.hi !== null && !(r.lo < r.hi)) continue;
      out.push({ ...r, unit: units[0] ?? null, at, end });
    }
  return out.sort((a, b) => a.at - b.at);
}
export const rangesIn = (text: string): Range[] => rangesOf(plain(text));

const BASIS_UNIT: Record<BandBasis, Unit> = { whole_site: "area", per_lot: "area", bedrooms: "bedrooms", lot_width: "length", height_map: "length" };
const VALUE_UNIT: Record<string, Unit> = { "m²": "area", m: "length", "%": "%", ":1": "ratio", storeys: "storeys", spaces: "spaces" };
const fits = (have: Unit, want: Unit) => want === null || have === null || have === want;

/** The rows of a table by `by`: each with the figures of `value`'s unit in its cells. Null: a cell can't be told apart. */
function rowsOf(quotes: readonly string[], by: Unit, value: Unit): Row[] | null {
  const rows: Row[] = [];
  for (const q of quotes) {
    let open: Row | null = null;
    // Several rows run together in one cell are split where each range starts.
    const cells = q.split("|").flatMap((c) => {
      const t = plain(c);
      const r = rangesOf(t).filter((x) => fits(x.unit, by));
      if (r.length < 2) return [t];
      if (t.slice(0, r[0].at).trim()) return [t];
      return r.map((x, i) => t.slice(x.at, r[i + 1]?.at));
    });
    for (const t of cells) {
      const ranges = rangesOf(t).filter((r) => fits(r.unit, by));
      if (ranges.length > 1) return null;
      const inRange = (f: Figure) => ranges.some((r) => f.at >= r.at && f.at < r.end);
      const left = figuresIn(t).filter((f) => !inRange(f) && fits(f.unit, value));
      const rest = !ranges.length && /\ball (?:other|others)\b|\bany other\b|\botherwise\b/.test(t);
      if (ranges.length || rest) {
        const row: Row = { range: ranges[0] ?? { lo: NaN, loIn: false, hi: null, hiIn: false, unit: by, at: 0, end: 0 }, cells: left.length ? [left] : [] };
        rows.push(row);
        // A sentence with its own figure is complete; the next cell is something else.
        open = left.length ? null : row;
      } else if (open) open.cells.push(left);
    }
  }
  return rows;
}

type Edge = { upTo?: number; under?: number };
/** The printed row starts where the last band ended: "301" or "above 300" after "up to 300". */
function startsAt(r: Range, before: Edge | null, from: number | undefined, step: (n: number) => number): boolean {
  if (r.lo !== null && Number.isNaN(r.lo)) return before !== null;
  // Nothing is smaller than one bedroom, so a table that starts at 1 has no gap below it.
  if (!before) return from === undefined ? r.lo === null || r.lo === 0 || (r.unit === "bedrooms" && r.lo === 1 && r.loIn) : r.lo !== null && near(r.lo, from);
  if (r.lo === null) return false;
  if (before.under !== undefined) return near(r.lo, before.under) && r.loIn;
  return r.loIn ? r.lo > before.upTo! && r.lo <= before.upTo! + step(before.upTo!) + 1e-6 : near(r.lo, before.upTo!);
}
const endsAt = (r: Range, b: Edge) => (b.upTo !== undefined ? r.hi !== null && near(r.hi, b.upTo) && r.hiIn : b.under !== undefined ? r.hi !== null && near(r.hi, b.under) && !r.hiIn : r.hi === null);

const f = (n: number) => String(Math.round(n * 1000) / 1000);
const say = (b: Edge) => (b.upTo !== undefined ? `up to ${f(b.upTo)}` : b.under !== undefined ? `under ${f(b.under)}` : "the last row");

/** Each band against its own row, or rows where two printed rows give the same figure. */
function checkBands<B extends Edge>(bands: readonly B[], from: number | undefined, rows: readonly Row[] | null, holds: (r: Row, b: B) => boolean, step: (n: number) => number = () => 1): string[] {
  if (!rows?.length) return ["Couldn't match the figures to the table's rows"];
  const out: string[] = [];
  let i = 0;
  bands.forEach((b, k) => {
    const before = k ? bands[k - 1] : null;
    const first = rows[i];
    if (!first || !startsAt(first.range, before, from, step)) {
      out.push(`No row of the quoted table starts where "${say(b)}" does`);
      return;
    }
    let ok = holds(first, b);
    let last = first;
    i += 1;
    while (!endsAt(last.range, b) && rows[i] && last.range.hi !== null && startsAt(rows[i].range, last.range.hiIn ? { upTo: last.range.hi } : { under: last.range.hi }, undefined, step)) {
      last = rows[i];
      ok &&= holds(last, b);
      i += 1;
    }
    if (!endsAt(last.range, b)) out.push(`No row of the quoted table ends where "${say(b)}" does`);
    else if (!ok) out.push(`Not the figure in its own row: ${say(b)}`);
  });
  if (!out.length && i < rows.length) out.push("The quoted table has rows the rule leaves out");
  return out;
}

/** The row holds this figure and no other of its unit. */
const only = (r: Row, n: number) => {
  const all = r.cells.flat();
  return all.length > 0 && all.every((x) => near(x.n, n));
};

const EACH = /\b(?:per|each|every) (?:\w+ )?(?:dwelling|lot|allotment|house)\b/;
export type Figures = { unit: string; /** The figure is for each dwelling, not the whole site. */ each?: boolean; whole?: boolean };

/** One figure: it must be the only one of its unit in the quote, apart from ranges; "15m | 7.5m per dwelling" is told apart by its words. */
function checkNumber(n: number, quotes: readonly string[], s: Figures): string[] {
  const want = VALUE_UNIT[s.unit] ?? null;
  const cells = quotes.flatMap((q) => q.split("|")).map((c) => {
    const t = plain(c);
    const ranges = rangesOf(t);
    return { t, figs: figuresIn(t).filter((x) => !ranges.some((r) => x.at >= r.at && x.at < r.end) && (want === null || x.unit === want)) };
  });
  const usable = s.each ? cells.filter((c) => EACH.test(c.t)) : s.whole ? cells.filter((c) => !EACH.test(c.t)) : cells;
  const figs = usable.flatMap((c) => c.figs);
  if (!figs.some((x) => near(x.n, n))) return [`The quote doesn't give ${f(n)}${s.unit ? ` ${s.unit}` : ""} for this`];
  const others = [...new Set(figs.filter((x) => !near(x.n, n)).map((x) => f(x.n)))];
  return others.length ? [`The quote also gives ${others.join(", ")}: check which one applies`] : [];
}

/** Every figure of a value against the row or words it was quoted from. Call only when all its numbers are in the quote. */
export function rowFlags(v: RuleValue, quotes: readonly string[], s: Figures): string[] {
  const value = VALUE_UNIT[s.unit] ?? null;
  switch (v.type) {
    // State packs only: never read from a council's documents.
    case "dwelling_width":
      return ["this kind of figure can't be checked against a document"];
    case "number":
      return checkNumber(v.value, quotes, s);
    case "bands":
      return checkBands(v.bands, v.from, rowsOf(quotes, BASIS_UNIT[v.basis], value), (r, b) => only(r, b.value));
    case "by_height":
      return checkBands(v.bands, undefined, rowsOf(quotes, "length", null), (r, b) => {
        const steps = b.steps ?? [];
        // Decided on merit: the row prints no figure.
        if (!steps.length) return r.cells.flat().length === 0;
        const cells = r.cells.filter((c) => c.length);
        // Columns that repeat a figure belong to one step, so the last columns are matched to the last steps.
        return steps.every((st, i) => {
          const c = cells[cells.length - steps.length + i];
          if (!c || !near(c[0].n, st.value)) return false;
          const rest = c.slice(1).map((x) => x.n);
          const per = st.per ?? 0;
          const needs = [...(st.above !== undefined ? [st.above] : []), ...(per && !near(per, 1) ? [per >= 1 ? per : 1 / per] : [])];
          const edge = steps[i - 1]?.upTo;
          return rest.length === needs.length && needs.every((n) => rest.some((x) => near(x, n))) && (st.above === undefined || (edge !== undefined && near(edge, st.above)));
        }) && cells.slice(0, cells.length - steps.length).every((c) => c.length === 1 && near(c[0].n, steps[0].value));
      });
    case "depth_share": {
      const all = quotes.map(plain).flatMap(figuresIn);
      const [share, max] = [all.filter((x) => x.unit === "%"), all.filter((x) => x.unit === "length")];
      return [
        ...(share.length && share.every((x) => near(x.n, v.share * 100)) ? [] : [`The quote doesn't give ${f(v.share * 100)}% alone`]),
        ...(max.length && max.every((x) => near(x.n, v.max)) ? [] : [`The quote doesn't give ${f(v.max)} m alone`]),
      ];
    }
    case "from": {
      const named = { fsr_map: /floor space ratio map/, lot_size_map: /lot size map/, height_map: /height of buildings? map/ }[v.from];
      return named && !quotes.some((q) => named.test(plain(q))) ? ["The quote doesn't name this map"] : [];
    }
    case "linear":
      return ["A formula: check it against the page"];
    case "text":
      return [];
  }
}

/** A levy's bands; "Nil" is 0. A band printed from $101,000 follows one up to $100,000. */
export const levyRowFlags = (bands: readonly LevyBand[], quotes: readonly string[]): string[] =>
  checkBands(bands, undefined, rowsOf(quotes.map((q) => q.replace(/\bnil\b/gi, "0%")), "money", "%"), (r, b) => only(r, b.percent), (n) => Math.max(1, n / 100));

/** The one range of a condition, and what's left of it without the range, its table and the uses it names. */
export function stepOf(condition: string): { range: Range; rest: string } | null {
  const t = plain(condition);
  const r = rangesOf(t);
  if (r.length !== 1 || (r[0].unit !== "length" && r[0].unit !== "bedrooms")) return null;
  const rest = `${t.slice(0, r[0].at)} ${t.slice(r[0].end)}`
    .replace(/\btables? \d+[a-z]?\b/g, " ")
    .replace(/\b(?:semi-?detached|attached|detached|dual occupanc(?:y|ies)|dwellings?|houses?|lots?|sites?|allotments?|frontages?|widths?|wide|with|having|where|an?|the|is|of|and|for|on|in)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return { range: r[0], rest };
}

export const sameRange = (a: Range, b: Range): boolean => a.lo === b.lo && a.hi === b.hi && (a.lo === null || a.loIn === b.loIn) && (a.hi === null || a.hiIn === b.hiIn);

/** Where a quote sits on its page: every place its first piece starts. */
export function placesOf(quote: string, page: number, texts: PageTexts): number[] {
  const all = squash(texts[page] ?? "");
  // The words, not the bullets and labels before them: the longest piece finds the row.
  const piece = quote.split(/…|\.\.\.|\|/).map(squash).sort((a, b) => b.length - a.length)[0] ?? "";
  const out: number[] = [];
  for (let at = piece ? all.indexOf(piece) : -1; at >= 0; at = all.indexOf(piece, at + 1)) out.push(at);
  return out;
}
