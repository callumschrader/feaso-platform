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
import type { Band, BandBasis, HeightBand, LevyBand, RuleValue } from "../rules/types.ts";
import { MAX_QUOTE, MAX_QUOTES, type CouncilRead } from "./prompt.ts";
import { slotOf, USES, type DocType, type Use } from "./slots.ts";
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
};
export type NoneSaid = Found & { slot: string; uses: Use[] };
export type PermissionRead = Found & { use: Use; value: "Permitted" | "Prohibited" | "Check"; term: string };
export type Levy = Found & { bands: LevyBand[] | null; amount: number | null; applies: string };
export type RoadList = Found & { setback: number; roads: { name: string; section?: string }[] };

export type CouncilOutput = {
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

export function numberFlags(v: RuleValue, quoteText: string): string[] {
  const { exact, edges } = numbersOf(v);
  const missing = [...missingNumbers(exact, quoteText), ...edges.filter((e) => missingNumbers([e], quoteText).length && missingNumbers([e + 1], quoteText).length)];
  const share = (x: number) => missingNumbers([x], quoteText).length > 0 && missingNumbers([x * 100], quoteText).length > 0;
  if (v.type === "depth_share" && share(v.share)) missing.push(v.share);
  if (v.type === "linear" && share(v.perM2)) missing.push(v.perM2);
  const out = missing.length ? [`Not in the quote: ${[...new Set(missing)].map(fmt).join(", ")}`] : [];
  if (v.type === "from" && !/\bmaps?\b/i.test(quoteText)) out.push("The quote doesn't mention the map");
  return out;
}

const QUOTE_FLAGS: Record<QuoteCheck["state"], string | null> = {
  found: null,
  other_page: null,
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
    if (!slot || !slot.docs.includes(c.read.type)) {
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
    flags.push(...numberFlags(value, quotes.map((q) => q.quote).join(" ")));
    if (r.figure === true) flags.push("Read from a figure");
    const [lo, hi] = slot.range ?? [-Infinity, Infinity];
    const odd = extremes(value).filter((n) => n < lo || n > hi);
    if (odd.length) flags.push(`Unusual figure: ${odd.map(fmt).join(", ")}${slot.unit ? ` ${slot.unit}` : ""}`);
    const areas = isObj(r.areas) ? { map: (["fsr", "lot_size", "clause"] as const).find((m) => m === (r.areas as Obj).map) ?? ("other" as const), names: list(r.areas.names).map((n) => text(n, 60)).filter(Boolean) } : null;
    const condition = text(r.condition, 160) || null;
    if (condition) flags.push(`Only where: ${condition}`);
    const clause = text(r.clause, 100);
    if (!clause) flags.push("No clause given");
    const noVariation = r.noVariation === true && c.read.type === "lep";
    rules.push({ ...base, slot: slot.key, uses, value, clause: clause || "Clause not given", quotes, flags, areas: areas?.names.length ? areas : null, condition, noVariation, note: text(r.note, 300) || null });
  }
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
  return {
    output: {
      document: { title: text(doc.title, 160), version: text(doc.version, 100) || null },
      rules,
      none,
      permissions: c.read.type === "lep" ? permissionsOf(a.permissions, c) : [],
      levies,
      majorRoads,
      elsewhere: list(a.elsewhere).map((e) => text(e, 200)).filter(Boolean).slice(0, 40),
      unreadable: list(a.unreadable).flatMap((p) => (typeof p === "number" && c.pages[p - 1] !== undefined ? [c.pages[p - 1]] : [])),
    },
    issues,
  };
}

const overlap = <T,>(a: readonly T[], b: readonly T[]) => a.some((x) => b.includes(x));
const where = (c: Candidate) => JSON.stringify([c.areas, c.condition]);

/**
 * Every read of one council, put together: a rule given twice is kept once,
 * and two different answers for the same thing are both kept and flagged,
 * never settled here.
 */
export function combine(outputs: readonly CouncilOutput[]): { rules: Candidate[]; none: NoneSaid[]; permissions: PermissionRead[]; levies: Levy[]; majorRoads: RoadList | null } {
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
  const clashes = (a: Candidate, b: Candidate) =>
    a !== b && a.slot === b.slot && where(a) === where(b) && overlap(a.uses, b.uses) && a.value.type !== "text" && b.value.type !== "text" && (a.value.type === "from") === (b.value.type === "from") && JSON.stringify(a.value) !== JSON.stringify(b.value);
  for (const r of rules) {
    const other = rules.find((x) => clashes(r, x));
    if (other) r.flags.push(`Another answer was found for the same thing (${other.instrument} ${other.clause}): choose one`);
  }
  return {
    rules,
    none: outputs.flatMap((o) => o.none),
    permissions: USES.flatMap((u) => outputs.flatMap((o) => o.permissions).filter((p) => p.use === u).slice(0, 1)),
    levies: outputs.flatMap((o) => o.levies),
    majorRoads: outputs.find((o) => o.majorRoads)?.majorRoads ?? null,
  };
}
