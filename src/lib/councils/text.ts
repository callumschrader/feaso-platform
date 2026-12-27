/**
 * Free checks against a council document's own text (Package D5a): is the
 * quote on the page, are the value's numbers in the quote, and which list of
 * the zone's Land Use Table a use is in. Pure, tested. `pageTexts` is the one
 * function that opens a PDF (PDFium, as in documents/render.ts).
 */
import { PDFiumLibrary } from "@hyzyla/pdfium";

/** A page with less text than this is a scan or a picture: nothing on it can be checked. */
export const SCANNED_MAX = 40;

/** Each page's own text, by its number in the PDF. */
export type PageTexts = Readonly<Record<number, string>>;

export async function pageTexts(pdf: Uint8Array): Promise<Record<number, string>> {
  const lib = await PDFiumLibrary.init();
  try {
    const doc = await lib.loadDocument(pdf);
    try {
      const out: Record<number, string> = {};
      for (let i = 0; i < doc.getPageCount(); i++) {
        const page = doc.getPage(i);
        out[i + 1] = page.getText();
        page.close();
      }
      return out;
    } finally {
      doc.destroy();
    }
  } finally {
    lib.destroy();
  }
}

/** Line-break hyphens (U+FFFE, soft hyphen) joined, and unit signs made plain. */
export const tidy = (s: string): string =>
  s
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00ad\ufffe\ufffd]\s*/g, "")
    .replace(/[‐-―−]/g, "-")
    .replace(/[’‘]/g, "'")
    .toLowerCase();

/** Letters, digits, % and the points inside numbers only: spaces, line breaks and punctuation differ between a page and a quote. Two numbers side by side stay apart. */
export const squash = (s: string): string =>
  tidy(s)
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/\.(?!\d)/g, " ")
    .replace(/(?<!\d)\.(?=\d)/g, "0.")
    .replace(/[^a-z0-9.%]+/g, (_, at: number, all: string) => (/\d/.test(all[at - 1] ?? "") && /\d/.test(all.slice(at).replace(/^[^a-z0-9.%]+/, "")[0] ?? "") ? " " : ""));

const digit = (c: string | undefined) => c !== undefined && /[\d.]/.test(c);
/** Where the piece is, never starting or ending part-way through a number. */
function find(page: string, piece: string, from: number): number {
  for (let at = page.indexOf(piece, from); at >= 0; at = page.indexOf(piece, at + 1)) {
    if (!(digit(piece[0]) && digit(page[at - 1])) && !(digit(piece.at(-1)) && digit(page[at + piece.length]))) return at;
  }
  return -1;
}

const words = (s: string): string[] => tidy(s).match(/\d+(?:\.\d+)?|[a-z]+/g) ?? [];

export const isScanned = (text: string | undefined): boolean => squash(text ?? "").length < SCANNED_MAX;

export type QuoteCheck =
  /** Word for word on the page given. */
  | { state: "found" }
  /** Word for word, but on another page that was sent. */
  | { state: "other_page"; page: number }
  /** Every word is on the page but not in this order: usually a table. */
  | { state: "scattered" }
  | { state: "missing" }
  | { state: "scanned" };

/** A quote may skip words with "…" or separate table cells with "|"; each piece must be on the page, in order. */
const pieces = (quote: string): string[] => quote.split(/…|\.\.\.|\|/).map(squash).filter((p) => p.length > 0);

function onPage(parts: readonly string[], text: string): boolean {
  const page = squash(text);
  let from = 0;
  for (const p of parts) {
    const at = find(page, p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}

export function checkQuote(quote: string, page: number, texts: PageTexts, sent: readonly number[]): QuoteCheck {
  const parts = pieces(quote);
  // Too short to prove anything ("6m").
  if (parts.join("").length < 6) return { state: isScanned(texts[page]) ? "scanned" : "missing" };
  if (!isScanned(texts[page])) {
    if (onPage(parts, texts[page])) return { state: "found" };
  }
  // A quote can run over the foot of the page.
  if (texts[page + 1] !== undefined && sent.includes(page + 1) && !isScanned(texts[page]) && !onPage(parts, texts[page + 1]) && onPage(parts, `${texts[page]}\n${texts[page + 1]}`)) return { state: "found" };
  const other = sent.find((p) => p !== page && !isScanned(texts[p]) && onPage(parts, texts[p]));
  if (other !== undefined) return { state: "other_page", page: other };
  if (isScanned(texts[page])) return { state: "scanned" };
  const have = new Map<string, number>();
  for (const w of words(texts[page])) have.set(w, (have.get(w) ?? 0) + 1);
  const all = words(quote).every((w) => {
    const n = have.get(w) ?? 0;
    have.set(w, n - 1);
    return n > 0;
  });
  return { state: all ? "scattered" : "missing" };
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, single: 1, double: 2 };

/** Every number in the text; "m2" and clause-style units don't count as a 2. */
export function numbersIn(text: string): number[] {
  const t = tidy(text)
    .replace(/(\d)[,\s](?=\d{3}(?!\d))/g, "$1")
    .replace(/\b(m|sqm|cm|mm)\s?[23]\b/g, " ")
    .replace(/(\d)\s*m2\b/g, "$1 ");
  const out = (t.match(/\d*\.?\d+/g) ?? []).map(Number);
  for (const w of t.match(/[a-z]+/g) ?? []) if (w in NUMBER_WORDS) out.push(NUMBER_WORDS[w]);
  // "900mm" is 0.9 m.
  for (const m of t.matchAll(/(\d*\.?\d+)\s*mm\b/g)) out.push(Number(m[1]) / 1000);
  return out;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** The numbers not in the text. */
export const missingNumbers = (wanted: readonly number[], text: string): number[] => {
  const have = numbersIn(text);
  return [...new Set(wanted)].filter((n) => !have.some((h) => near(h, n)));
};

export type TableList = "without consent" | "with consent" | "prohibited" | "not listed";
/** `rest`: which list takes everything not named, where the table says so. */
export type ZoneTable = { without: string[]; with: string[]; prohibited: string[]; rest: "with consent" | "prohibited" | null };

const REST = /^any(?: other)? development not specified/;
/** A hyphen at a line break is lost in the page text ("semi-" + "detached"), so hyphens never decide a match. */
const plain = (s: string) => s.replace(/-/g, "").replace(/\s+/g, " ").trim();

/** A zone's row of the Land Use Table, from the pages' text; null when it isn't there or doesn't read as one. */
export function zoneTable(zone: string, texts: PageTexts, pages: readonly number[]): ZoneTable | null {
  const all = pages.map((p) => tidy(texts[p] ?? "")).join("\n");
  const start = new RegExp(`\\bzone ${zone.toLowerCase()} [a-z ]+\\n\\s*1\\s+objectives of zone`).exec(all);
  if (!start) return null;
  const after = all.slice(start.index + 5);
  const next = /\bzone [a-z]+\d* [a-z ]+\n\s*1\s+objectives of zone/.exec(after);
  const row = next ? after.slice(0, next.index) : after;
  const cut = /\n\s*2\s+permitted without consent([\s\S]*?)\n\s*3\s+permitted with consent([\s\S]*?)\n\s*4\s+prohibited([\s\S]*)$/.exec(row);
  if (!cut) return null;
  const list = (s: string) => s.replace(/\s+/g, " ").split(";").map((x) => x.trim()).filter(Boolean);
  const [without, withC, prohibited] = [list(cut[1]), list(cut[2]), list(cut[3])];
  return { without, with: withC, prohibited, rest: prohibited.some((x) => REST.test(x)) ? "prohibited" : withC.some((x) => REST.test(x)) ? "with consent" : null };
}

/** The list a use is named in. The last entry of a list can carry the page's footer, so entries match on their start. */
export function listOf(table: ZoneTable, term: string): TableList {
  const t = plain(tidy(term));
  const has = (l: readonly string[]) => l.map(plain).some((x, i) => x === t || (x.startsWith(t) && !/^\s*[a-z(]/.test(x.slice(t.length))) || (i === l.length - 1 && x.startsWith(`${t} `)));
  return has(table.without) ? "without consent" : has(table.with) ? "with consent" : has(table.prohibited) ? "prohibited" : "not listed";
}
