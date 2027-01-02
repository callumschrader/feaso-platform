/**
 * Checks on what Claude read in a council document (Package D5a). Pure,
 * tested. Nothing is trusted: a rule keeps its place in the draft only with a
 * value the rule packs can hold, and everything doubtful about it is written
 * in `flags` for the person reviewing. Code, not Claude, decides the rule's
 * kind (from the document type) and works out permissibility a second time
 * from the Land Use Table's own text.
 */
import { stripContacts } from "../documents/money.ts";
import { valueIssues } from "../rules/validate.ts";
import type { Band, BandBasis, ContributionArea, HeightBand, LevyBand, RuleValue } from "../rules/types.ts";
import { MAX_QUOTE, MAX_QUOTES, type CouncilRead } from "./prompt.ts";
import { ruleText } from "../rules/value.ts";
import { figuresByUnit, levyRowFlags, placesOf, rangesIn, rowFlags, sameRange, stepOf } from "./rows.ts";
import { askedOf, slotOf, USES, type DocType, type Slot, type Use, USE_LABELS } from "./slots.ts";
import { checkQuote, listOf, missingNumbers, numbersIn, zoneTable, type PageTexts, type QuoteCheck, type ZoneTable } from "./text.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number): string => (typeof v === "string" ? stripContacts(v, max) : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** Leaves out keys with no value, so a pack file never carries them. */
const clean = <T extends Obj>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export type Quote = { page: number; quote: string; state: QuoteCheck["state"] };
export type Areas = { map: "fsr" | "lot_size" | "clause" | "other"; names: string[] };

type Found = {
  /** The document's title, and the read it came from. */
  instrument: string;
  doc: DocType;
  clause: string;
  quotes: Quote[];
  /** Why a person must look closely, in words. Empty: every free check passed. */
  flags: string[];
};
export type Candidate = Found & {
  slot: string;
  uses: Use[];
  value: RuleValue;
  areas: Areas | null;
  condition: string | null;
  noVariation: boolean;
  note: string | null;
  /** Checked by a person (D5c): "reviewed by Sam, 28 Dec 2026". */
  reviewed?: string;
};
export type NoneSaid = Found & { slot: string; uses: Use[] };
export type PermissionRead = Found & { use: Use; value: "Permitted" | "Prohibited" | "Check"; term: string; reviewed?: string };
export type Levy = Found & { bands: LevyBand[] | null; amount: number | null; applies: string; reviewed?: string; /** The land its plan covers, where the council has several plans. */ area?: ContributionArea };
export type RoadList = Found & { setback: number; roads: { name: string; section?: string }[] };

/** The land a contributions plan is for. `unread`: suburbs the pages' own text doesn't show, so they came from a map or a picture. */
export type PlanLand = Found & { whole: boolean; name: string | null; suburbs: string[]; partly: string[]; unread: string[]; otherPlans: { title: string; land: string | null }[] };

export type CouncilOutput = {
  /** Not in readings made before this was asked (D5c). */
  land?: PlanLand | null;
  document: { title: string; version: string | null };
  rules: Candidate[];
  none: NoneSaid[];
  permissions: PermissionRead[];
  levies: Levy[];
  majorRoads: RoadList | null;
  elsewhere: string[];
  unreadable: number[];
};

/** For the repair request: only what makes the answer unusable. */
export function councilShapeProblems(a: unknown): string[] {
  if (!isObj(a)) return ["it must be one JSON object"];
  const out = ["rules", "none", "permissions", "levies", "elsewhere", "unreadable"].filter((k) => !Array.isArray(a[k])).map((k) => `"${k}" must be a list`);
  const bad = list(a.rules).filter((r) => !isObj(r) || typeof r.slot !== "string" || !isObj(r.value) || !Array.isArray(r.uses) || !Array.isArray(r.quotes)).length;
  if (bad) out.push(`${bad} of the "rules" lack a slot, uses, value or quotes`);
  return out;
}

const BASES: readonly BandBasis[] = ["whole_site", "per_lot", "bedrooms", "lot_width", "height_map"];
const MAPS = ["lot_size_map", "fsr_map", "height_map"];

/** Claude's value as a rule pack value, built field by field; null when it can't be one. */
export function readValue(raw: unknown): RuleValue | null {
  if (!isObj(raw)) return null;
  const v = ((): RuleValue | null => {
    switch (raw.type) {
      case "number":
        return num(raw.value) === undefined ? null : { type: "number", value: raw.value as number };
      case "bands": {
        if (!BASES.includes(raw.basis as BandBasis)) return null;
        const bands = list(raw.bands).map((b) => (isObj(b) ? clean({ upTo: num(b.upTo), under: num(b.under), value: num(b.value) }) : {}));
        if (bands.length === 1 && num((bands[0] as Obj).value) !== undefined && Object.keys(bands[0]).length === 1 && !num(raw.from)) return { type: "number", value: (bands[0] as Band).value };
        return clean({ type: "bands" as const, basis: raw.basis as BandBasis, from: num(raw.from) || undefined, bands: bands as Band[] });
      }
      case "by_height":
        return {
          type: "by_height",
          // The wall height the packs work a side setback out for (two storeys).
          height: 7,
          text: text(raw.text, 400),
          bands: list(raw.bands).map((b) => (isObj(b) ? clean({ under: num(b.under), steps: list(b.steps).map((s) => (isObj(s) ? clean({ upTo: num(s.upTo), value: num(s.value), per: num(s.per) || undefined, above: num(s.above) || undefined }) : {})) }) : { steps: [] })) as HeightBand[],
        };
      case "depth_share":
        return { type: "depth_share", share: num(raw.share) ?? 0, max: num(raw.max) ?? 0 };
      case "from":
        return MAPS.includes(raw.from as string) ? { type: "from", from: raw.from as string } : null;
      case "linear":
        return num(raw.perM2) === undefined || num(raw.plus) === undefined ? null : clean({ type: "linear" as const, perM2: raw.perM2 as number, plus: raw.plus as number, minLot: num(raw.minLot), maxLot: num(raw.maxLot), above: num(raw.above) });
      case "text":
        return { type: "text", text: text(raw.text, 300) };
      default:
        return null;
    }
  })();
  return v && !valueIssues({ value: v }).length ? v : null;
}

/** The numbers a person should see in the quote. `edges` may be printed one higher ("301 to 450" for up to 300). */
function numbersOf(v: RuleValue): { exact: number[]; edges: number[] } {
  const of = (...n: (number | undefined)[]) => n.filter((x): x is number => x !== undefined);
  switch (v.type) {
    case "dwelling_width":
      return { exact: of(v.frontParking, v.other, v.lotFrom), edges: [] };
    case "number":
      return { exact: [v.value], edges: [] };
    case "bands":
      return { exact: v.bands.map((b) => b.value), edges: of(v.from, ...v.bands.flatMap((b) => [b.upTo, b.under])) };
    case "by_height":
      return { exact: v.bands.flatMap((b) => of(b.under, ...b.steps.flatMap((s) => [s.value, s.upTo, s.above]))), edges: [] };
    case "depth_share":
      return { exact: [v.max], edges: [] };
    case "from":
      return { exact: [], edges: [] };
    case "linear":
      return { exact: of(Math.abs(v.plus) || undefined, v.minLot, v.maxLot, v.above), edges: [] };
    case "text":
      return { exact: numbersIn(v.text), edges: [] };
  }
}

/** The largest and smallest numbers a value gives, for the range check. */
const extremes = (v: RuleValue): number[] => (v.type === "number" ? [v.value] : v.type === "bands" ? v.bands.map((b) => b.value) : v.type === "by_height" ? v.bands.flatMap((b) => b.steps.map((s) => s.value)) : v.type === "depth_share" ? [v.max] : []);

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

export function numberFlags(v: RuleValue, quotes: readonly string[], slot: Pick<Slot, "unit" | "each" | "whole">): string[] {
  const quoteText = quotes.join(" ");
  const { exact, edges } = numbersOf(v);
  const missing = [...missingNumbers(exact, quoteText), ...edges.filter((e) => missingNumbers([e], quoteText).length && missingNumbers([e + 1], quoteText).length)];
  const share = (x: number) => missingNumbers([x], quoteText).length > 0 && missingNumbers([x * 100], quoteText).length > 0;
  if (v.type === "depth_share" && share(v.share)) missing.push(v.share);
  if (v.type === "linear" && share(v.perM2)) missing.push(v.perM2);
  const out = missing.length ? [`Not in the quote: ${[...new Set(missing)].map(fmt).join(", ")}`] : [];
  // In the quote isn't enough: another row's figure is in it too.
  return out.length ? out : rowFlags(v, quotes, slot);
}

const QUOTE_FLAGS: Record<QuoteCheck["state"], string | null> = {
  found: null,
  other_page: "Found on another page than the one given: check it's the right place",
  scattered: "The words are on the page but not in this order (often a table): check the row and column",
  missing: "The quote isn't on the page",
  scanned: "Couldn't check the quote: scanned page",
};

type Ctx = { read: CouncilRead; /** The PDF's own page number for each page sent, in order. */ pages: readonly number[]; texts: PageTexts };

function readQuotes(raw: unknown, c: Ctx): { quotes: Quote[]; flags: string[] } {
  const flags = new Set<string>();
  const quotes: Quote[] = [];
  const given = list(raw).slice(0, MAX_QUOTES);
  for (const q of given) {
    if (!isObj(q)) continue;
    const words = text(q.quote, MAX_QUOTE + 60);
    const sent = num(q.page);
    const page = sent !== undefined ? c.pages[sent - 1] : undefined;
    if (!words) continue;
    if (page === undefined) {
      flags.add("Its page wasn't one of those read");
      continue;
    }
    const r = checkQuote(words, page, c.texts, c.pages);
    quotes.push({ page: r.state === "other_page" ? r.page : page, quote: words, state: r.state });
    const f = QUOTE_FLAGS[r.state];
    if (f) flags.add(f);
  }
  if (!quotes.length) flags.add("No quote");
  return { quotes, flags: [...flags] };
}

const usesOf = (v: unknown): Use[] => USES.filter((u) => list(v).includes(u));

/** What the table's own text says for a use: its name, then its group terms, then the entry for the rest. */
export function tableAnswer(t: ZoneTable, use: Use): "Permitted" | "Prohibited" | null {
  const GROUP = "Residential accommodation";
  const terms: Record<Use, string[]> = {
    dual_attached: ["Dual occupancies (attached)", "Dual occupancies", GROUP],
    dual_detached: ["Dual occupancies (detached)", "Dual occupancies", GROUP],
    semi: ["Semi-detached dwellings", GROUP],
    house: ["Dwelling houses", GROUP],
  };
  for (const term of terms[use]) {
    const l = listOf(t, term);
    if (l !== "not listed") return l === "prohibited" ? "Prohibited" : "Permitted";
  }
  return t.rest === null ? null : t.rest === "prohibited" ? "Prohibited" : "Permitted";
}

function permissionsOf(raw: unknown, c: Ctx): PermissionRead[] {
  const table = zoneTable(c.read.zone, c.texts, c.pages);
  const out: PermissionRead[] = [];
  for (const p of list(raw)) {
    if (!isObj(p) || !USES.includes(p.use as Use) || out.some((x) => x.use === p.use)) continue;
    const { quotes, flags } = readQuotes(p.quotes, c);
    const said = p.answer === "prohibited" ? "Prohibited" : p.answer === "with consent" || p.answer === "without consent" ? "Permitted" : null;
    const own = table && tableAnswer(table, p.use as Use);
    if (!said) flags.push("No usable answer");
    if (!own) flags.push("Couldn't check it against the Land Use Table's own text");
    else if (said && own !== said) flags.push(`Claude read it as ${said.toLowerCase()}, but the Land Use Table's own text gives ${own.toLowerCase()}`);
    // A disagreement is never settled by either side.
    const value = said && (!own || own === said) ? said : "Check";
    out.push({ use: p.use as Use, value, term: text(p.term, 120), instrument: c.read.title, doc: c.read.type, clause: `Land Use Table, Zone ${c.read.zone}`, quotes, flags });
  }
  return out;
}

const NAMES: Record<Use, RegExp> = {
  dual_attached: /dual\s+occupanc(?:y|ies)(?!\s*\(detached\))/i,
  dual_detached: /dual\s+occupanc(?:y|ies)(?!\s*\(attached\))|detached dual\s+occupanc/i,
  semi: /semi-?\s?detached/i,
  house: /dwelling\s+houses?/i,
};
/** The quote names some of the uses but not one the rule claims. A quote that names none (most sections cover several) says nothing either way. */
function namedFlags(uses: readonly Use[], quotes: readonly string[]): string[] {
  const all = quotes.join(" ");
  const named = USES.filter((u) => NAMES[u].test(all));
  const not = named.length ? uses.filter((u) => !named.includes(u)) : [];
  return not.length ? [`The quote doesn't name ${not.map((u) => USE_LABELS[u]).join(", ")}`] : [];
}

/** Words in the figure's own sentence that limit it, left unsaid by the rule: it would be tested on sites it isn't for. "Must not … unless at least 550m²" is the rule itself. */
function unsaid(v: RuleValue, quotes: readonly string[]): boolean {
  if (quotes.some((q) => /\bdo(?:es)? not apply\b/i.test(q))) return true;
  const mine = v.type === "by_height" ? [] : numbersOf(v).exact;
  return quotes
    .flatMap((q) => q.split(/[.;](?:\s|$)|\|/))
    .filter((s) => mine.some((n) => !missingNumbers([n], s).length))
    .some((s) => /\b(?:where there (?:is|are)|except|only (?:if|where)|corner (?:lots?|sites?|allotments?)|merit)\b/i.test(s) || (/\bunless\b/i.test(s) && !/\bmust not\b.*\bunless\b/i.test(s)));
}

/**
 * A table split in two by width or bedrooms ("less than 12.5m", "12.5m or
 * greater") is one rule with a step. Joined for the uses both halves cover;
 * a use in only one half keeps its condition for a person. The halves' order
 * on the page must match their titles' order, whichever side titles are on.
 */
function joinSteps(rules: readonly Candidate[], texts: PageTexts): Candidate[] {
  const out = [...rules];
  const half = (r: Candidate) => {
    const s = r.condition && r.value.type === "number" ? stepOf(r.condition) : null;
    const title = s && r.quotes.find((q) => rangesIn(q.quote).some((x) => sameRange(x, s.range)));
    return s && title ? { r, ...s, title, value: r.value as { type: "number"; value: number } } : null;
  };
  for (const low of rules.map(half)) {
    if (!low || low.range.lo !== null || low.range.hi === null) continue;
    const highs = rules.map(half).filter((h) => h && h.r.slot === low.r.slot && h.rest === low.rest && h.range.unit === low.range.unit && h.range.hi === null && h.range.lo === low.range.hi && h.range.loIn !== low.range.hiIn && JSON.stringify(h.r.areas) === JSON.stringify(low.r.areas));
    const high = highs.length === 1 ? highs[0]! : null;
    const uses = high ? low.r.uses.filter((u) => high.r.uses.includes(u)) : [];
    if (!high || !uses.length || !out.includes(low.r) || !out.includes(high.r)) continue;
    const width = low.range.unit === "length";
    const edge = low.range.hiIn ? { upTo: low.range.hi } : { under: low.range.hi };
    const quotes = [...low.r.quotes, ...high.r.quotes.filter((q) => !low.r.quotes.some((x) => x.page === q.page && x.quote === q.quote))];
    const flags = [...new Set([...low.r.flags, ...high.r.flags])].filter((x) => !x.startsWith("Only where: "));
    if (low.rest) flags.push(`Only where: ${low.rest}`);
    const said = [low, high].map((h) => h.title.quote).join(" ");
    if (width && !/\b(?:width|wide|frontage)\b/i.test(said)) flags.push(`The table doesn't say what ${low.range.hi} m is measured on: read as each dwelling's lot`);
    const place = (h: typeof low) => ({ row: h.r.quotes.filter((q) => q !== h.title).flatMap((q) => placesOf(q.quote, q.page, texts)), title: placesOf(h.title.quote, h.title.page, texts) });
    const [a, b] = [place(low), place(high)];
    const samePage = new Set(quotes.map((q) => q.page)).size === 1;
    if (low.title !== high.title && samePage && !(a.row.length && b.row.length && a.title.length && b.title.length && Math.min(...a.row) < Math.min(...b.row) === Math.min(...a.title) < Math.min(...b.title))) flags.push("Check which of the two tables each figure is in");
    const rule: Candidate = {
      ...low.r,
      uses,
      value: { type: "bands", basis: width ? "lot_width" : "bedrooms", bands: [{ ...edge, value: low.value.value }, { value: high.value.value }] },
      quotes,
      flags,
      condition: low.rest || null,
      clause: low.r.clause === high.r.clause ? low.r.clause : `${low.r.clause}; ${high.r.clause}`.slice(0, 160),
      note: [low.r.note, high.r.note].filter(Boolean).join(" ") || null,
    };
    out[out.indexOf(low.r)] = rule;
    for (const h of [low, high]) {
      const left = h.r.uses.filter((u) => !uses.includes(u));
      const at = out.indexOf(h.r);
      if (at >= 0) out.splice(at, 1);
      if (left.length) out.push({ ...h.r, uses: left });
    }
  }
  return out;
}

const KEEP_OUT = "left out";

export function validateCouncil(answer: unknown, c: Ctx): { output: CouncilOutput; issues: string[] } {
  const a = isObj(answer) ? answer : {};
  const issues: string[] = [];
  const base = { instrument: c.read.title, doc: c.read.type };
  const rules: Candidate[] = [];
  for (const r of list(a.rules)) {
    if (!isObj(r)) continue;
    const slot = typeof r.slot === "string" ? slotOf(r.slot) : null;
    const name = typeof r.slot === "string" ? r.slot.slice(0, 40) : "?";
    if (!slot || !askedOf(slot, c.read.type)) {
      issues.push(`${name}: not something asked for in this document, ${KEEP_OUT}`);
      continue;
    }
    const uses = usesOf(r.uses);
    if (!uses.length) {
      issues.push(`${name}: no use it applies to, ${KEEP_OUT}`);
      continue;
    }
    const zones = list(r.zones).filter((z): z is string => typeof z === "string");
    if (zones.length && !zones.some((z) => z.toUpperCase().includes(c.read.zone.toUpperCase()))) {
      issues.push(`${name}: only for zones ${zones.join(", ").slice(0, 60)}, ${KEEP_OUT}`);
      continue;
    }
    const value = readValue(r.value);
    if (!value) {
      issues.push(`${name}: its value couldn't be used, ${KEEP_OUT}. Look for it on page ${c.pages[(num(isObj(list(r.quotes)[0]) ? (list(r.quotes)[0] as Obj).page : null) ?? 0) - 1] ?? "?"}`);
      continue;
    }
    const { quotes, flags } = readQuotes(r.quotes, c);
    const worked = text(r.worked, 120);
    if (worked) flags.push(`Worked out, not printed: ${worked}`);
    flags.push(...numberFlags(value, quotes.map((q) => q.quote), slot));
    flags.push(...namedFlags(uses, quotes.map((q) => q.quote)));
    if (r.figure === true) flags.push("Read from a figure");
    const [lo, hi] = slot.range ?? [-Infinity, Infinity];
    const odd = extremes(value).filter((n) => n < lo || n > hi);
    if (odd.length) flags.push(`Unusual figure: ${odd.map(fmt).join(", ")}${slot.unit ? ` ${slot.unit}` : ""}`);
    const areas = isObj(r.areas) ? { map: (["fsr", "lot_size", "clause"] as const).find((m) => m === (r.areas as Obj).map) ?? ("other" as const), names: list(r.areas.names).map((n) => text(n, 60)).filter(Boolean) } : null;
    const condition = text(r.condition, 160) || null;
    if (condition) flags.push(`Only where: ${condition}`);
    else if (value.type !== "text" && unsaid(value, quotes.map((q) => q.quote))) flags.push("The quote has a condition the rule doesn't mention");
    const clause = text(r.clause, 100);
    if (!clause) flags.push("No clause given");
    const noVariation = r.noVariation === true && c.read.type === "lep";
    rules.push({ ...base, slot: slot.key, uses, value, clause: clause || "Clause not given", quotes, flags, areas: areas?.names.length ? areas : null, condition, noVariation, note: text(r.note, 300) || null });
  }
  const joined = joinSteps(rules, c.texts);
  const none: NoneSaid[] = list(a.none).flatMap((n) => {
    const uses = isObj(n) ? usesOf(n.uses) : [];
    if (!isObj(n) || typeof n.slot !== "string" || !slotOf(n.slot) || !uses.length) return [];
    return [{ ...base, slot: n.slot, uses, clause: text(n.clause, 100), ...readQuotes(n.quotes, c) }];
  });
  const levies: Levy[] = (c.read.type === "contributions" ? list(a.levies) : []).flatMap((l) => {
    if (!isObj(l)) return [];
    const bands = list(l.bands).map((b) => (isObj(b) ? clean({ upTo: num(b.upTo), percent: num(b.percent) }) : {})) as LevyBand[];
    const usable = bands.length > 0 && bands.every((b, i) => b.percent >= 0 && b.percent <= 100 && (b.upTo === undefined) === (i === bands.length - 1) && (i === 0 || b.upTo === undefined || b.upTo > bands[i - 1].upTo!));
    const amount = num(l.amount) ?? null;
    if (!usable && amount === null) {
      issues.push(`Levy: its rates couldn't be used, ${KEEP_OUT}`);
      return [];
    }
    const { quotes, flags } = readQuotes(l.quotes, c);
    const wanted = usable ? bands.flatMap((b) => [b.percent, ...(b.upTo ? [b.upTo] : [])]) : [amount!];
    // "Nil" is printed for no levy.
    const missing = missingNumbers(wanted.filter((n) => n !== 0), quotes.map((q) => q.quote).join(" ")).filter((n) => missingNumbers([n + 1], quotes.map((q) => q.quote).join(" ")).length);
    if (missing.length) flags.push(`Not in the quote: ${missing.map(fmt).join(", ")}`);
    else if (usable) flags.push(...levyRowFlags(bands, quotes.map((q) => q.quote)));
    return [{ ...base, clause: text(l.clause, 100), quotes, flags, bands: usable ? bands : null, amount: usable ? null : amount, applies: text(l.applies, 200) }];
  });
  const m = c.read.type === "dcp" && isObj(a.majorRoads) ? a.majorRoads : null;
  const setback = num(m?.setback);
  const roads = list(m?.roads).flatMap((r) => (isObj(r) && text(r.name, 60) ? [clean({ name: text(r.name, 60), section: text(r.section, 160) || undefined })] : []));
  let majorRoads: RoadList | null = null;
  if (m && setback && roads.length) {
    const { quotes, flags } = readQuotes(m.quotes, c);
    const page = c.pages.map((p) => c.texts[p] ?? "").join(" ").replace(/\s+/g, " ").toLowerCase();
    const absent = roads.filter((r) => !page.includes(r.name.toLowerCase()));
    if (absent.length) flags.push(`Not found in the pages' text: ${absent.map((r) => r.name).join(", ").slice(0, 200)}`);
    if (missingNumbers([setback], quotes.map((q) => q.quote).join(" ")).length) flags.push(`Not in the quote: ${fmt(setback)}`);
    majorRoads = { ...base, clause: text(m.clause, 100), quotes, flags, setback, roads };
  }
  const doc = isObj(a.document) ? a.document : {};
  let land: PlanLand | null = null;
  if (c.read.type === "contributions" && isObj(a.land)) {
    const l = a.land;
    const names = (v: unknown) => [...new Set(list(v).map((n) => text(n, 60)).filter(Boolean))].slice(0, 80);
    const { quotes, flags } = readQuotes(l.quotes, c);
    const page = c.pages.map((p) => c.texts[p] ?? "").join(" ").replace(/\s+/g, " ").toLowerCase();
    const whole = l.whole === true;
    const name = whole ? null : text(l.name, 60) || null;
    const suburbs = whole ? [] : [...new Set([...names(l.suburbs), ...names(l.partly)])];
    if (!whole && !name) flags.push("The land it's for isn't named");
    if (name && !quotes.some((q) => q.quote.toLowerCase().includes(name.toLowerCase().replace(/^(?:the )?(?:former )?(?:city of )?/, "")))) flags.push(`"${name}" isn't in the quote`);
    land = { ...base, clause: "", quotes, flags, whole, name, suburbs, partly: names(l.partly).filter((s) => suburbs.includes(s)), unread: suburbs.filter((s) => !page.includes(s.toLowerCase())), otherPlans: list(l.otherPlans).slice(0, 12).flatMap((o) => (isObj(o) && text(o.title, 160) ? [{ title: text(o.title, 160), land: text(o.land, 160) || null }] : [])) };
  }
  return {
    output: {
      document: { title: text(doc.title, 160), version: text(doc.version, 100) || null },
      rules: joined,
      none,
      permissions: c.read.type === "lep" ? permissionsOf(a.permissions, c) : [],
      levies,
      majorRoads,
      land,
      elsewhere: list(a.elsewhere).map((e) => text(e, 200)).filter(Boolean).slice(0, 40),
      unreadable: list(a.unreadable).flatMap((p) => (typeof p === "number" && c.pages[p - 1] !== undefined ? [c.pages[p - 1]] : [])),
    },
    issues,
  };
}

const overlap = <T,>(a: readonly T[], b: readonly T[]) => a.some((x) => b.includes(x));
const TWO = "Another document gives a different figure";
const wordsOf = (c: Candidate) => ruleText({ value: c.value, unit: slotOf(c.slot)!.unit });
/** Two documents on the same control with figures of one kind and none in common (2.5 m and 3.5 m): a person sees both, information only or not. */
function differ(a: Candidate, b: Candidate): boolean {
  if (a === b || a.slot !== b.slot || a.instrument === b.instrument || !overlap(a.uses, b.uses)) return false;
  const [x, y] = [figuresByUnit(wordsOf(a)), figuresByUnit(wordsOf(b))];
  return [...x].some(([unit, ns]) => y.has(unit) && !overlap(ns, y.get(unit)!));
}
const where = (c: Candidate) => JSON.stringify([c.areas, c.condition]);

/**
 * Every read of one council, put together: a rule given twice is kept once,
 * and two different answers for the same thing are both kept and flagged,
 * never settled here.
 */
export const combine = (outputs: readonly CouncilOutput[]): Combined => withConflicts(merge(outputs));

export type Combined = { rules: Candidate[]; none: NoneSaid[]; permissions: PermissionRead[]; levies: Levy[]; majorRoads: RoadList | null };

/** The reads put together, before two answers for one thing are compared. */
export function merge(outputs: readonly CouncilOutput[]): Combined {
  const rules: Candidate[] = [];
  for (const r of outputs.flatMap((o) => o.rules)) {
    const same = rules.find((x) => x.slot === r.slot && x.instrument === r.instrument && x.value.type !== "text" && where(x) === where(r) && JSON.stringify(x.value) === JSON.stringify(r.value));
    if (!same) rules.push({ ...r, uses: [...r.uses], quotes: [...r.quotes], flags: [...r.flags] });
    else {
      same.uses = USES.filter((u) => same.uses.includes(u) || r.uses.includes(u));
      // The better-supported reading speaks for both.
      if (r.flags.length < same.flags.length) Object.assign(same, { flags: [...r.flags], quotes: r.quotes, clause: r.clause });
    }
  }
  return {
    rules,
    none: outputs.flatMap((o) => o.none),
    permissions: USES.flatMap((u) => outputs.flatMap((o) => o.permissions).filter((p) => p.use === u).slice(0, 1)),
    levies: outputs.flatMap((o) => o.levies),
    majorRoads: outputs.find((o) => o.majorRoads)?.majorRoads ?? null,
  };
}

/** Two different answers for one thing, for the same uses and land. */
export const clashes = (a: Candidate, b: Candidate): boolean =>
  a !== b && a.slot === b.slot && where(a) === where(b) && overlap(a.uses, b.uses) && a.value.type !== "text" && b.value.type !== "text" && (a.value.type === "from") === (b.value.type === "from") && JSON.stringify(a.value) !== JSON.stringify(b.value);

/** Flags every pair that disagrees, on a copy. */
export function withConflicts(found: Combined): Combined {
  const rules = found.rules.map((r) => ({ ...r, flags: [...r.flags] }));
  for (const r of rules) {
    const other = rules.find((x) => clashes(r, x));
    if (other) r.flags.push(`Another answer was found for the same thing (${other.instrument} ${other.clause}): choose one`);
  }
  for (const [r, other] of rules.flatMap((a) => rules.filter((b) => differ(a, b)).map((b) => [a, b] as const))) {
    if (!r.flags.some((f) => f.startsWith(TWO))) r.flags.push(`${TWO}: ${other.instrument} ${other.clause} says "${wordsOf(other).slice(0, 160)}"`);
  }
  return { ...found, rules };
}
