/**
 * What an uploaded council document is (Package D5c): its type, title and
 * version, from its own first pages, and the land it says it's for. Free, no
 * Claude. Shown to the person, who can correct it. Pure, tested.
 *
 * A scanned cover has no text, so the file's name is used and `from` says so.
 */
import type { PlanFacts } from "./plans.ts";
import type { DocType } from "./slots.ts";
import type { PageTexts } from "./text.ts";

export type Said = { page: number; text: string };
export type Identity = {
  type: DocType;
  title: string;
  version: string | null;
  /** `name`: the first pages have no text that says, so it came from the file's name. */
  from: "text" | "name";
  /** The words that decided the type. */
  by: Said | null;
  /** A contributions plan's own sentence on the land it applies to. */
  land: Said | null;
  /** A DCP chapter for one place only, such as a former council area. */
  place: Said | null;
};
/** Kept with the document: what was found, and the pages a person chose instead of the suggested ones. */
export type DocumentFound = Partial<Omit<Identity, "type" | "title" | "version">> & { chosen?: number[]; /** What a contributions plan says about itself; read once from its text (free). */ plan?: PlanFacts };

export const TYPE_LABELS: Record<DocType, string> = { lep: "LEP", dcp: "DCP", contributions: "Contributions plan", spec: "Technical specification" };

const KINDS: readonly { type: DocType; is: RegExp }[] = [
  { type: "lep", is: /local environmental plan|\bLEP\b/i },
  { type: "contributions", is: /(?:infrastructure )?contributions? plan|section 94a? |\bs\.? ?(?:7\.1[12]|94a?)\b/i },
  { type: "spec", is: /technical specifications?/i },
  { type: "dcp", is: /development control plan|\bDCP\b/i },
];
/** The name a title is built around. */
const CORE: Record<DocType, RegExp> = {
  lep: /local environmental plan(?: \d{4})?/i,
  contributions: /(?:development |local |infrastructure )*contributions? plan(?: \d{4})?(?: amendment(?: no\.?)? \d+)?/i,
  spec: /technical specifications?(?: \d{4})?/i,
  dcp: /development control plan(?: \d{4})?/i,
};
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DATE = `(?:\\d{1,2} )?${MONTH} \\d{4}`;
const STOP = new RegExp(`\\b(?:D\\d{6,}|adopted|effective|effected|final|draft|prepared|version|website|page|amended|incorporating|as in force|current|${DATE})\\b|[(|]|https?:|www\\.`, "i");
export const flat = (t: string | undefined) => (t ?? "").replace(/[\u00ad\ufffe]/g, "-").replace(/\s+/g, " ").trim();
export const tidyName = (name: string): string => name.replace(/\.pdf$/i, "").replace(/%20|[_+]+/g, " ").replace(/\s*\(\d+\)$/, "").replace(/-(?=[A-Za-z])|(?<=[A-Za-z,\d])-(?=\D)|(?<=[A-Za-z,])-(?=\d)/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);

function kindOf(text: string): { type: DocType; at: number; said: string } | null {
  return KINDS.flatMap((k) => {
    const m = k.is.exec(text);
    return m ? [{ type: k.type, at: m.index, said: m[0] }] : [];
  }).sort((a, b) => a.at - b.at)[0] ?? null;
}

/** "STRATEGIC PLANNING Somewhere Development Control Plan B7 Parking D0123" → "Somewhere Development Control Plan B7 Parking". */
function titleIn(text: string, type: DocType): string | null {
  const m = CORE[type].exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index).trim().split(" ");
  const kept: string[] = [];
  while (before.length && kept.length < 7) {
    const w = before.at(-1)!;
    if (!/^(?:[A-Z][a-z][\w'’-]*,?|of|and|the|section|s?\.?(?:\d+\.\d+|94)A?)$/i.test(w) || /^[A-Z]{3,}$/.test(w) || STOP.test(w)) break;
    kept.unshift(before.pop()!);
  }
  while (kept.length && /^(?:of|and|the|\d+)$/i.test(kept[0]) && !/^\d+\.\d/.test(kept[0])) kept.shift();
  let after = type === "lep" || type === "contributions" ? "" : text.slice(m.index + m[0].length);
  const stop = after.search(STOP);
  if (stop >= 0) after = after.slice(0, stop);
  const again = after.search(CORE[type]);
  if (again >= 0) after = after.slice(0, again).trim().replace(new RegExp(`${kept.join(" ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "").replace(/[\s\d]+$/, "");
  // A cover can print its own title twice; a page of text isn't a title.
  after = after.trim().replace(/^[\s\d]{1,3}\s(?=[A-Z])/, "").replace(/[\s,;:–-]+$/, "");
  if (after.length > 90) after = "";
  const title = [...kept, m[0], after].join(" ").replace(/\s+/g, " ").trim();
  return title.length >= 8 ? title.slice(0, 150) : null;
}

const time = (s: string) => Date.parse(/^\d/.test(s) ? s : `1 ${s}`) || 0;
/** The latest date the cover gives, with the word before it: "Effective 17 April 2026". */
function versionIn(text: string): string | null {
  const re = new RegExp(`(?:(current version for|effective|effected|in force from|last amended|amended|date of amendment|adopted)[:\\s]*)?(${DATE})`, "gi");
  const best = [...text.matchAll(re)].sort((a, b) => time(b[2]) - time(a[2]) || Number(!!b[1]) - Number(!!a[1]))[0];
  if (!best) return null;
  const s = `${best[1] ?? ""} ${best[2]}`.trim();
  return `${s[0].toUpperCase()}${s.slice(1)}`.slice(0, 100);
}

export function identify(texts: PageTexts, fileName: string): Identity {
  const count = Object.keys(texts).length;
  const first = [1, 2, 3].filter((p) => p <= count);
  const name = tidyName(fileName);
  let type: DocType | null = null;
  let title: string | null = null;
  let by: Said | null = null;
  for (const p of first) {
    const text = flat(texts[p]);
    // The cover names the document; further in, it names others.
    const k = kindOf(p === 1 ? text : text.slice(0, 600));
    if (!k) continue;
    [type, title, by] = [k.type, titleIn(text, k.type), { page: p, text: k.said }];
    break;
  }
  const from: Identity["from"] = type ? "text" : "name";
  if (!type) type = kindOf(name)?.type ?? "dcp";
  title ??= titleIn(name, type) ?? (name.length >= 2 ? name : "Council document");
  const dated = first.map((p) => versionIn(flat(texts[p]).slice(0, p === 1 ? undefined : 400))).find((v) => v);
  const all = Array.from({ length: count }, (_, i) => i + 1);
  const say = (re: RegExp, pages: readonly number[]): Said | null => {
    for (const p of pages) {
      const m = re.exec(flat(texts[p]));
      if (m) return { page: p, text: m[0].trim().slice(0, 240) };
    }
    return null;
  };
  return {
    type, title, version: dated ?? versionIn(name), from, by,
    land: type === "contributions" ? say(/(?:this|the) (?:contributions )?plan applies to (?:all )?(?:the )?land[^.]{0,200}/i, all) : null,
    place: type === "dcp" ? say(/\bformer (?:[A-Z][\w-]+ ){1,3}(?:LGA|council|city|local government area)\b/i, [1]) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Is it uploaded already?                                              */
/* ------------------------------------------------------------------ */

const COMMON = /\b(?:the|of|and|for|city|council|shire|former|development|local|infrastructure|contributions?|plan|section|sect|s|amendment|no|incorporating|amendments|draft|nsw|\d{1,2})\b/g;
/** "11": s7.11 (once s94), a rate for each dwelling. "12": s7.12 (once s94A), a levy on cost. */
export const planSection = (s: string): "11" | "12" | null => (/(?<!\d)(?:94a|7\.12)\b/i.test(s) ? "12" : /(?<!\d)(?:94|7\.11)\b/i.test(s) ? "11" : null);
/** What's left of a title once every word any plan could have is out: its place. */
export const placeWords = (s: string): Set<string> => new Set(s.toLowerCase().replace(/7\.1[12]|\b94a?\b/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\bs\b/g, " ").replace(COMMON, " ").replace(/\b(?:19|20)\d\d\b/g, " ").split(/\s+/).filter(Boolean));
const years = (s: string) => (s.match(/\b(?:19|20)\d\d\b/g) ?? []).slice(0, 1);

/** Whether two titles are the same plan, however each source words it: same year, same section, and a place in common. */
export function samePlan(a: string, b: string): boolean {
  const [ya, yb, sa, sb] = [years(a)[0], years(b)[0], planSection(a), planSection(b)];
  if ((ya && yb && ya !== yb) || (sa && sb && sa !== sb)) return false;
  const [x, y] = [placeWords(a), placeWords(b)];
  if (!x.size || !y.size) return ya !== undefined && ya === yb;
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.5;
}
