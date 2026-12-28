/**
 * Which pages of a council document to read (Package D5c), suggested from its
 * own text: free, no Claude. A person confirms or changes them before any
 * paid read. Pure, tested.
 *
 *   LEP            the zone's Land Use Table, Part 4 and the local provisions
 *   DCP            the sections on low density housing and its subdivision,
 *                  on parking and access, and on landscaping, open space and trees
 *   contributions  the whole plan, or the pages with its rates
 *
 * A scanned page has no text, so nothing on it can be suggested: the pages
 * without text are listed for the person to add.
 */
import type { DocType } from "./slots.ts";
import { MAX_COUNCIL_PAGES } from "./read.ts";
import { isScanned, type PageTexts } from "./text.ts";

export type Topic = { label: string; pages: number[] };
/** The pages of one paid read, and what they were chosen for. */
export type ReadPart = { topics: string[]; pages: number[] };
export type Suggestion = { topics: Topic[]; parts: ReadPart[]; scanned: number[] };

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const lines = (t: string | undefined): string[] => (t ?? "").split(/\r?\n/).map((l) => l.replace(/[\u00ad\ufffe]/g, "-").replace(/\s+/g, " ").trim()).filter(Boolean);
const uniq = (n: readonly number[]): number[] => [...new Set(n)].sort((a, b) => a - b);

type Entry = { title: string; page: number; depth: number };

/** "2.6. Landscaping and tree canopy cover 16": a heading, then its printed page. */
const ENTRY = /^(.*?[A-Za-z]{3}.*?)[\s.…·]*?\s*(\d{1,4})$/;
const FOOTER = /\bpage \d+ of\b|\bpage \d+\b/i;
const depthOf = (title: string): number => /^\d+(?:\.\d+)*/.exec(title)?.[0].split(".").filter(Boolean).length ?? (/^(section|part|chapter|schedule|appendix)\b/i.test(title) ? 1 : 2);

/** The contents list, with each heading's page in the PDF. Printed page numbers can differ from the file's. */
function contents(texts: PageTexts, count: number): { entries: Entry[]; last: number } | null {
  const entries: Entry[] = [];
  let last = 0;
  for (const p of range(1, Math.min(12, count))) {
    if (last && p > last + 1) break;
    let held = "";
    const here: Entry[] = [];
    for (const raw of lines(texts[p])) {
      if (FOOTER.test(raw)) continue;
      const line = held && !/^\d+\./.test(raw) ? `${held} ${raw}` : raw;
      const m = ENTRY.exec(line);
      // A long heading runs on to the next line, where its page number is.
      held = m ? "" : /^\d+\.|^(section|part|chapter)\b/i.test(line) && line.length < 160 ? line : "";
      if (!m) continue;
      const page = Number(m[2]);
      const before = here.at(-1)?.page ?? entries.at(-1)?.page ?? 0;
      // Out of order: a side menu repeating the list, or a figure at the end of a sentence.
      if (page >= before && page <= count) here.push({ title: m[1].replace(/[\s.…]+$/, ""), page, depth: depthOf(m[1]) });
    }
    if (here.length >= 5) {
      entries.push(...here);
      last = p;
    } else if (last) break;
  }
  if (!last) return null;
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const shifts = new Map<number, number>();
  for (const e of entries) {
    const k = key(e.title).slice(0, 40);
    if (k.length < 8) continue;
    const at = range(last + 1, count).find((p) => lines(texts[p]).some((l) => key(l).startsWith(k)));
    if (at !== undefined) shifts.set(at - e.page, (shifts.get(at - e.page) ?? 0) + 1);
  }
  const shift = [...shifts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return { entries: entries.map((e) => ({ ...e, page: Math.min(count, Math.max(1, e.page + shift)) })), last };
}

/** Each entry's pages: to where the next one of its own level starts, that page included as the section can end on it. */
const spans = (entries: readonly Entry[], count: number): (Entry & { pages: number[] })[] => entries.map((e, i) => ({ ...e, pages: range(e.page, entries.slice(i + 1).find((n) => n.depth <= e.depth)?.page ?? count) }));

/** The Part titles every standard LEP uses. */
const STANDARD_PART = /^(principal development standards|miscellaneous provisions|(additional )?local provisions)\s*$/i;

function lepTopics(texts: PageTexts, count: number, zone: string): Topic[] {
  const out: Topic[] = [];
  // The contents list has the same headings, followed by dots.
  const body = range(1, count).filter((p) => lines(texts[p]).filter((l) => /\.{4,}/.test(l)).length < 5);
  const zoneAt = (z: string) => body.find((p) => new RegExp(`(^|\\n)\\s*Zone ${z}\\b[^\\n]*\\r?\\n\\s*1\\s+Objectives of zone`, "i").test(texts[p] ?? "") || (new RegExp(`(^|\\n)\\s*Zone ${z}\\b[^\\n]*\\s*$`, "i").test(texts[p] ?? "") && /^\s*1\s+Objectives of zone/i.test(texts[p + 1] ?? "")));
  const start = zoneAt(zone);
  if (start !== undefined) {
    const own = (texts[start] ?? "").search(new RegExp(`Zone ${zone}\\b`, "i"));
    const nextHere = /\n\s*Zone [A-Z]+\d*\b[^\n]*\r?\n\s*1\s+Objectives/i.test((texts[start] ?? "").slice(own + 8));
    const next = nextHere ? start : body.find((p) => p > start && /(^|\n)\s*Zone [A-Z]+\d*\b[^\n]*\r?\n\s*1\s+Objectives of zone/i.test(texts[p] ?? ""));
    out.push({ label: `Land Use Table, Zone ${zone}`, pages: range(start, Math.min(next ?? start + 2, start + 4)) });
  }
  // The Parts in order: "Part 2 of the Land Acquisition … Act" in a sentence isn't one. A standard title counts even when the Part before it couldn't be read.
  const parts: { n: number; title: string; page: number }[] = [];
  let end = count;
  for (const p of body) {
    for (const l of lines(texts[p])) {
      const m = /^Part (\d+)[A-Z]?\s+([A-Z].*)$/.exec(l);
      const [n, before] = [Number(m?.[1]), parts.at(-1)?.n ?? 0];
      if (m && (n === before + 1 || (n > before && STANDARD_PART.test(m[2])))) parts.push({ n, title: m[2], page: p });
      if (end === count && parts.length >= 4 && /^Schedule 1\s+[A-Z]/.test(l)) end = p;
    }
    if (end < count) break;
  }
  const until = (i: number) => parts[i + 1]?.page ?? end;
  parts.forEach((x, i) => {
    if (/^principal development standards/i.test(x.title) || /local provisions/i.test(x.title)) out.push({ label: `Part ${x.n} ${x.title}`, pages: range(x.page, until(i)) });
  });
  const flood = body.find((p) => lines(texts[p]).some((l) => /^5\.21\s+Flood planning/i.test(l)));
  if (flood !== undefined) out.push({ label: "Clause 5.21 Flood planning", pages: [flood] });
  return out;
}

const OTHER = /multi[- ]dwelling|residential flat|apartment|shop[- ]top|secondary dwelling|boarding|co-living|seniors|student|livable|commercial|industrial|centres?\b|manor house/i;
const LEAVE = /alterations and additions|swimming|spa pool|fenc(?:e|ing)|ancillary|^[\d.\s]*outbuilding|appendix|glossary|definitions|weed|penalt|clothes|antenna|air conditioning|bicycle/i;
/** A chapter of controls for named places. Only its pages about these dwellings are read. */
const LOCAL = /specific places|special (?:character )?areas?|character areas?|localit(?:y|ies)|precincts?\b|site[- ]specific|local area/i;
const DWELLINGS = /dual occupanc|semi-? ?detached|dwelling houses?\b|low[- ]density residential/i;
const DCP_TOPICS: readonly { label: string; is: RegExp }[] = [
  { label: "Low density housing, dual occupancy and semi-detached, and their subdivision", is: /dual occupanc|semi-? ?detached|low density|dwelling houses?\b|torrens|subdivision/i },
  { label: "Car parking and access", is: /parking|vehic|driveway|garage|car ?ports?\b|site access/i },
  { label: "Landscaping, private open space and trees", is: /landscap|open space|\btrees?\b|deep soil|canopy|vegetation/i },
];

function dcpTopics(texts: PageTexts, count: number): Topic[] {
  const list = contents(texts, count);
  const cover = lines(texts[1]).slice(0, 16).join(" ");
  // The whole document is on one topic, e.g. a parking chapter.
  const whole = DCP_TOPICS.filter((t) => t.is.test(cover.replace(/[^\w\s-]/g, " ")));
  if (list) {
    const all = spans(list.entries, count);
    const under = (e: (typeof all)[number]) => all.slice(0, all.indexOf(e)).findLast((x) => x.depth < e.depth);
    const other = (e: (typeof all)[number]): boolean => {
      for (let x: (typeof all)[number] | undefined = e; x; x = under(x)) if (OTHER.test(x.title) && !DCP_TOPICS[0].is.test(x.title)) return true;
      return false;
    };
    if (whole.length) {
      const wanted = new Set(all.filter((e) => !LEAVE.test(e.title) && !other(e)).flatMap((e) => ((all[all.indexOf(e) + 1]?.depth ?? 0) > e.depth ? [e.page] : e.pages)));
      const pages = range(Math.max(list.last + 1, Math.min(...list.entries.map((e) => e.page))), count).filter((p) => wanted.has(p));
      if (pages.length) return [{ label: whole.map((t) => t.label).join("; "), pages }];
    }
    const out = DCP_TOPICS.flatMap((t) => {
      const pages = uniq(all.filter((e) => t.is.test(e.title) && !LEAVE.test(e.title) && !other(e)).flatMap((e) => e.pages));
      return pages.length ? [{ label: t.label, pages }] : [];
    });
    const taken = new Set(out.flatMap((t) => t.pages));
    const local = uniq(all.filter((e) => LOCAL.test(e.title)).flatMap((e) => e.pages)).filter((p) => !taken.has(p) && DWELLINGS.test(texts[p] ?? ""));
    if (local.length) out.push({ label: "Controls for local areas", pages: local });
    if (out.length) return out;
  } else if (whole.length) return [{ label: whole.map((t) => t.label).join("; "), pages: range(1, count) }];
  // No usable contents list: pages with a short heading on the topic, and the page after.
  return DCP_TOPICS.flatMap((t) => {
    const at = range(1, count).filter((p) => p > (list?.last ?? 0) && lines(texts[p]).some((l) => l.length < 80 && !/[.;,]$/.test(l) && /^(?:[A-Z]?\d|[A-Z])/.test(l) && t.is.test(l) && !OTHER.test(l) && !LEAVE.test(l)));
    const pages = uniq(at.flatMap((p) => [p, p + 1])).filter((p) => p <= count);
    return pages.length ? [{ label: t.label, pages }] : [];
  });
}

function planTopics(texts: PageTexts, count: number): Topic[] {
  if (count <= MAX_COUNCIL_PAGES) return [{ label: "The whole plan", pages: range(1, count) }];
  // The sentence on its land, and the map: a page with little but a caption.
  const land = range(1, count).filter((p) => {
    const t = (texts[p] ?? "").replace(/\s+/g, " ");
    return /plan appl(?:y|ies) to (?:all )?(?:the )?land|land to which (?:this|the) plan applies|to what land does this plan apply|another contributions? plan|contributions? plan \d{4}[^.]{0,80}(?:came into effect|repeals)/i.test(t) || (t.length < 500 && /\b(?:map|figure|appendix|schedule)\b/i.test(t) && /\b(?:land|area|locality|catchment)\b/i.test(t) && /appl|plan|boundar/i.test(t));
  }).slice(0, 10);
  // In a plan that's otherwise text, a page with none is usually its map.
  const pictures = range(1, count).filter((p) => isScanned(texts[p]));
  if (pictures.length <= 6) land.push(...pictures.filter((p) => !land.includes(p)));
  land.sort((a, b) => a - b);
  const rates = range(1, count).filter((p) => /\d(?:\.\d+)?\s?%|per (?:additional )?(?:dwelling|lot)|contribution rates?|levy rate/i.test(texts[p] ?? ""));
  return [...(rates.length ? [{ label: "Pages with rates", pages: rates.filter((p) => !land.includes(p)).slice(0, MAX_COUNCIL_PAGES - land.length) }] : []), ...(land.length ? [{ label: "The land it applies to", pages: land }] : [])];
}

/** Packs topics into reads of at most 40 pages, in page order, so a read is never cut in the middle of a topic that fits. */
export function toReads(topics: readonly Topic[], max = MAX_COUNCIL_PAGES): ReadPart[] {
  const out: ReadPart[] = [];
  const taken = new Set<number>();
  for (const t of [...topics].sort((a, b) => a.pages[0] - b.pages[0])) {
    const pages = t.pages.filter((p) => !taken.has(p));
    pages.forEach((p) => taken.add(p));
    const last = out.at(-1);
    if (last && last.pages.length + pages.length <= max) {
      last.topics.push(t.label);
      last.pages = uniq([...last.pages, ...pages]);
      continue;
    }
    // Even parts, so the last isn't a page or two.
    const n = Math.ceil(pages.length / max);
    const size = Math.ceil(pages.length / Math.max(1, n));
    for (let i = 0; i < pages.length; i += size) out.push({ topics: [n > 1 ? `${t.label} (part ${i / size + 1} of ${n})` : t.label], pages: pages.slice(i, i + size) });
  }
  return out;
}

export function suggestPages(type: DocType, texts: PageTexts, zone: string): Suggestion {
  const count = Object.keys(texts).length;
  const topics = (type === "lep" ? lepTopics(texts, count, zone) : type === "contributions" ? planTopics(texts, count) : dcpTopics(texts, count)).filter((t) => t.pages.length);
  return { topics, parts: toReads(topics), scanned: range(1, count).filter((p) => isScanned(texts[p])) };
}
