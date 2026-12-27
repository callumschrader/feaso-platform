/**
 * Checks on what Claude read from a document (Package C1). Pure, tested.
 * Anything that fails is dropped and listed, never guessed at.
 *
 * - A value or finding must sit on a page of a part it may come from: an
 *   s10.7 fact from s10.7 pages, an area from a deposited plan or survey.
 *   The part, not the upload, sets its authority.
 * - A figure must appear in its own quote.
 * - Emails, phone numbers, ABNs and titled names are taken out of all text.
 */
import type { Asset } from "./services.ts";
import { PART_TYPES, TOPIC_PARTS, UNITS, VALUE_PARTS, type PartType, type Topic, type Unit, type ValueKey } from "./prompt.ts";
import { areaM2, converted, lengthM, type Measure } from "./units.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

export type DocPart = { type: PartType; from: number; to: number; date: string | null };
export type DocValue = { key: ValueKey; value: number | string; display: string; part: PartType; page: number; quote: string };
export type DocFinding = { topic: Topic; status: "affected" | "not affected"; class: string | null; detail: string; part: PartType; page: number; quote: string; /** A service on a BYDA plan (D4). */ asset?: Asset };
export type DocProperty = { lotDp: string | null; address: string | null; page: number };
export type DocumentOutput = { parts: DocPart[]; property: DocProperty[]; values: DocValue[]; findings: DocFinding[]; unreadable: number[]; /** The asset owner whose BYDA response it is (D4). */ owner?: string | null };

const QUOTE_MAX = 240;
const DETAIL_MAX = 160;

/** Text with contact details and titled names taken out. */
export function stripPersonal(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[removed]")
    .replace(/\b(?:ABN|ACN)\b[\s:]*(?:\d[\s]?){9,11}/gi, "[removed]")
    .replace(/(?:\+61[\s-]?|\(0\d\)[\s-]?|\b0)\d(?:[\s-]?\d){7,8}\b/g, "[removed]")
    .replace(/\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*){0,3}/g, "[removed]")
    .replace(/\$\s?\d[\d,]*(?:\.\d+)?/g, "[removed]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Why an answer can't be used at all ([] if it can). */
export function documentShapeProblems(a: unknown): string[] {
  if (!isObj(a)) return ["it wasn't a JSON object"];
  return ["parts", "property", "values", "findings", "unreadable"].filter((k) => !Array.isArray(a[k])).map((k) => `"${k}" must be a list`);
}

const digits = (s: string) => s.replace(/(\d)[,\s](?=\d{3}(?!\d))/g, "$1");
/** The figure as written appears in the quote ("607", "607.0", "1,208"; ¼, ½ and ¾ count). */
export function quoted(value: number, quote: string): boolean {
  const q = digits(quote.replace(/¼/g, ".25").replace(/½/g, ".5").replace(/¾/g, ".75").replace(/(\d)\s+(\.\d)/g, "$1$2"));
  return (q.match(/\d*\.?\d+/g) ?? []).some((n) => Math.abs(Number(n) - value) < 1e-6);
}

const VALUE_NAMES: Record<ValueKey, string> = {
  zone: "Zoning", lep: "Council / LEP", dualOccupancy: "Dual occupancy permitted", multiDwelling: "Multi dwelling housing permitted", maxFSR: "Max FSR", maxHeight: "Max height", minLotSize: "Min subdivision lot", siteArea: "Site area", frontage: "Frontage",
  floodPlanningLevel: "Flood planning level", aep1Level: "1% AEP flood level",
};
/** Levels in metres AHD (C2b): a datum, so not a length to range-check as one. */
const LEVELS: readonly ValueKey[] = ["floodPlanningLevel", "aep1Level"];
export const valueName = (k: ValueKey): string => VALUE_NAMES[k];

const RANGE: Partial<Record<ValueKey, [number, number]>> = { maxFSR: [0.1, 10], maxHeight: [3, 100], minLotSize: [50, 1_000_000], siteArea: [50, 1_000_000], frontage: [2, 1000], floodPlanningLevel: [-10, 500], aep1Level: [-10, 500] };
const num = (v: number) => v.toLocaleString("en-AU", { maximumFractionDigits: 2 });

function readValue(key: ValueKey, v: Obj, quote: string): { value: number | string; display: string } | string {
  if (key === "zone" || key === "lep") {
    const text = stripPersonal(v.text, 120);
    if (!text) return "no text";
    if (key === "zone" && !/^[A-Z]{1,3}\d{0,2}\b/.test(text)) return "not a zone code";
    return { value: text, display: text };
  }
  if (key === "dualOccupancy" || key === "multiDwelling") {
    const t = typeof v.text === "string" ? v.text.trim().toLowerCase() : "";
    return t === "permitted" || t === "prohibited" ? { value: t === "permitted" ? "Permitted" : "Prohibited", display: t === "permitted" ? "Permitted" : "Prohibited" } : "neither permitted nor prohibited";
  }
  const raw = list(v.measures);
  if (LEVELS.includes(key)) {
    const m = raw.length === 1 ? raw[0] : null;
    if (!m || typeof m.value !== "number" || !Number.isFinite(m.value) || m.unit !== "m") return "no level in metres";
    if (!quoted(Math.abs(m.value), quote)) return "the figure isn't in the quoted text";
    const [lo, hi] = RANGE[key]!;
    if (m.value < lo || m.value > hi) return `${num(m.value)} is out of range`;
    return { value: m.value, display: `${num(m.value)} m AHD` };
  }
  const ms: Measure[] = raw.flatMap((m) => (typeof m.value === "number" && Number.isFinite(m.value) && m.value >= 0 && (UNITS as readonly unknown[]).includes(m.unit) ? [{ value: m.value, unit: m.unit as Unit }] : []));
  if (!ms.length || ms.length !== raw.length) return "no usable figure";
  if (!ms.every((m) => quoted(m.value, quote))) return "the figure isn't in the quoted text";
  const value = key === "maxFSR" ? (ms.length === 1 && ms[0].unit === "ratio" ? ms[0].value : null) : key === "siteArea" || key === "minLotSize" ? areaM2(ms) : lengthM(ms);
  if (value === null) return "the wrong kind of unit";
  const [lo, hi] = RANGE[key]!;
  if (value < lo || value > hi) return `${num(value)} is out of range`;
  const was = converted(ms) ? ` (from ${ms.map((m) => `${num(m.value)} ${m.unit}`).join(" ")})` : "";
  return { value, display: key === "maxFSR" ? `${value}:1` : `${num(value)} ${key === "siteArea" || key === "minLotSize" ? "m²" : "m"}${was}` };
}

/**
 * `pages`: the page of the original file each page Claude saw came from, so
 * a page number always means the uploaded file's.
 */
export function validateDocument(answer: unknown, pages: readonly number[]): { output: DocumentOutput; issues: string[] } {
  const a = isObj(answer) ? answer : {};
  const issues: string[] = [];
  const seen = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= pages.length ? v : null);

  const parts = list(a.parts).flatMap((p): DocPart[] => {
    const type = PART_TYPES.find((t) => t === p.type);
    const from = seen(p.from);
    const to = seen(p.to);
    if (!type || from === null || to === null || to < from) {
      issues.push("A part of the document had no usable type or pages.");
      return [];
    }
    return [{ type, from, to, date: typeof p.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : null }];
  });
  const partOf = (page: number, allowed: readonly PartType[]): PartType | null => parts.find((p) => page >= p.from && page <= p.to && allowed.includes(p.type))?.type ?? null;

  const values: DocValue[] = [];
  for (const v of list(a.values)) {
    const key = (Object.keys(VALUE_PARTS) as ValueKey[]).find((k) => k === v.key);
    if (!key) continue;
    const page = seen(v.page);
    const quote = stripPersonal(v.quote, QUOTE_MAX);
    const part = page === null ? null : partOf(page, VALUE_PARTS[key]);
    const got = !part ? "not on a page of a document that can give it" : !quote ? "no quote" : readValue(key, v, quote);
    if (typeof got === "string") {
      issues.push(`${VALUE_NAMES[key]}: left out, ${got}.`);
      continue;
    }
    // A survey beats a deposited plan; otherwise the first reading stands.
    const had = values.findIndex((x) => x.key === key);
    const next: DocValue = { key, ...got, part: part!, page: pages[page! - 1], quote };
    if (had < 0) values.push(next);
    else if (values[had].value !== got.value) {
      const better = part === "survey" && values[had].part !== "survey";
      issues.push(`${VALUE_NAMES[key]}: the document gives both ${values[had].display} and ${got.display}; ${better ? got.display : values[had].display} is shown.`);
      if (better) values[had] = next;
    }
  }

  const findings: DocFinding[] = [];
  for (const f of list(a.findings)) {
    const topic = (Object.keys(TOPIC_PARTS) as (keyof typeof TOPIC_PARTS)[]).find((t) => t === f.topic);
    if (!topic) continue;
    const page = seen(f.page);
    const quote = stripPersonal(f.quote, QUOTE_MAX);
    const part = page === null ? null : partOf(page, TOPIC_PARTS[topic]);
    const status = f.status === "affected" || f.status === "not affected" ? f.status : null;
    if (!part || !quote || !status) {
      issues.push(`${topic}: left out, ${!part ? "not on a page of a document that can give it" : !quote ? "no quote" : "no clear answer"}.`);
      continue;
    }
    findings.push({ topic, status, class: stripPersonal(f.class, 30) || null, detail: stripPersonal(f.detail, DETAIL_MAX), part, page: pages[page! - 1], quote });
  }

  const property = list(a.property).flatMap((p): DocProperty[] => {
    const page = seen(p.page);
    const lotDp = stripPersonal(p.lotDp, 80) || null;
    const address = stripPersonal(p.address, 160) || null;
    return page !== null && (lotDp || address) ? [{ lotDp, address, page: pages[page - 1] }] : [];
  });
  const unreadable = (Array.isArray(a.unreadable) ? a.unreadable : []).flatMap((p) => seen(p) ?? []).map((p) => pages[p - 1]);
  if (unreadable.length) issues.push(`Couldn't read page${unreadable.length === 1 ? "" : "s"} ${unreadable.join(", ")}.`);
  return { output: { parts: parts.map((p) => ({ ...p, from: pages[p.from - 1], to: pages[p.to - 1] })), property, values, findings, unreadable }, issues };
}

/* ------------------------------------------------------------------ */
/* Is it the right property?                                            */
/* ------------------------------------------------------------------ */

/** "Lots 1 and 2 DP 1234", "1/1234", "Lot 1 in Deposited Plan 1234" → ["1/1234", …]. */
export function lotKeys(text: string | null | undefined): string[] {
  const t = (text ?? "").toUpperCase().replace(/DEPOSITED\s+PLAN/g, "DP").replace(/\bSEC(?:TION)?\s*\w+/g, " ");
  const out = new Set<string>();
  for (const m of t.matchAll(/\b(\d+[A-Z]?)\s*\/\s*(?:[A-Z0-9]*\s*\/\s*)?(?:DP\s*)?(\d{2,})\b/g)) out.add(`${m[1]}/${m[2]}`);
  for (const m of t.matchAll(/\bLOTS?\s+((?:\d+[A-Z]?|[A-Z])(?:\s*(?:,|&|AND)\s*(?:LOT\s+)?(?:\d+[A-Z]?|[A-Z]\b))*)\s*,?\s*(?:IN\s+)?DP\s*(\d+)/g)) {
    for (const lot of m[1].split(/\s*(?:,|&|\bAND\b)\s*/)) out.add(`${lot.replace(/^LOT\s+/, "").trim()}/${m[2]}`);
  }
  return [...out];
}

/** Street number and the street name's first word: enough to tell two properties apart. */
function addressKey(text: string | null | undefined): string | null {
  const m = /(?:^|[\s,/])(\d+[A-Z]?(?:\s*-\s*\d+[A-Z]?)?)\s+([A-Z][A-Z'-]+)/.exec((text ?? "").toUpperCase());
  return m ? `${m[1].replace(/\s/g, "")} ${m[2]}` : null;
}

export type PropertyMatch = "match" | "mismatch" | "unknown";

/** The Lot/DP decides where both have one, else the address. Nothing to compare is "unknown", never a match. */
export function propertyMatch(found: readonly DocProperty[], site: { lot_dp: string | null; address: string | null }): PropertyMatch {
  const mine = lotKeys(site.lot_dp);
  const theirs = found.flatMap((p) => lotKeys(p.lotDp));
  if (mine.length && theirs.length) return theirs.some((k) => mine.includes(k)) ? "match" : "mismatch";
  const at = addressKey(site.address);
  const others = found.flatMap((p) => addressKey(p.address) ?? []);
  if (at && others.length) return others.includes(at) ? "match" : "mismatch";
  return "unknown";
}
