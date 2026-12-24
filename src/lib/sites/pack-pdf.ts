/**
 * The offer pack as a PDF (Package C3): page 1 the summary, then conditions,
 * risk register, and assumptions and sources. pdf-lib and its built-in
 * Helvetica (owner, 24 Dec 2026: no new package). Pure, tested. Server only by
 * use: nothing in the browser imports it.
 */
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { INTERNAL, SOLICITOR, type PackContent } from "./offer-pack.ts";

const OLIVE = rgb(0x31 / 255, 0x3d / 255, 0x2a / 255);
const TAN = rgb(0x9c / 255, 0x84 / 255, 0x62 / 255);
const CREAM = rgb(0xf3 / 255, 0xeb / 255, 0xdd / 255);
const RED = rgb(0x8f / 255, 0x3a / 255, 0x25 / 255);
const [WIDTH, HEIGHT] = [595.28, 841.89];
const MARGIN = 48;
const BOTTOM = 56;
const INNER = WIDTH - 2 * MARGIN;

const SWAPS: Readonly<Record<string, string>> = { "≥": ">=", "≤": "<=", "→": "to", "≈": "about ", "−": "-", "\u00a0": " ", "\u202f": " ", "✓": "", "›": ">" };

const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Text Helvetica can draw: known symbols in words, accents dropped where the plain letter exists, anything else "?". */
export function printable(text: string, has: ReadonlySet<number>): string {
  let out = "";
  for (const ch of text.replace(/[\r\n\t]+/g, " ")) {
    const swap = SWAPS[ch] ?? ch;
    for (const c of swap) {
      if (has.has(c.codePointAt(0)!)) out += c;
      else {
        const plain = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        out += plain && plain !== c && [...plain].every((p) => has.has(p.codePointAt(0)!)) ? plain : "?";
      }
    }
  }
  return out;
}

/** Lines no wider than `width`; a word longer than a line is broken. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(" ").filter(Boolean)) {
    if (line && measure(`${line} ${word}`) <= width) {
      line = `${line} ${word}`;
      continue;
    }
    if (line) lines.push(line);
    while (measure(word) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && measure(word.slice(0, n)) > width) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Reasons and risks on page 1 stop here, so the summary stays one page; the rest are on the pages after. */
const TOP = 4;
/** A long name or reason on page 1 is cut to this many lines. */
const SUMMARY_LINES = 2;

export async function packPdf(c: PackContent, meta: { version: number; savedOn: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Offer pack v${meta.version}`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const has = new Set(regular.getCharacterSet());
  const t = (s: string) => printable(s, has);

  let page: PDFPage;
  let y = 0;
  const newPage = () => {
    page = doc.addPage([WIDTH, HEIGHT]);
    y = HEIGHT - MARGIN;
  };
  const room = (h: number) => {
    if (y - h < BOTTOM) newPage();
  };
  type Style = { size?: number; font?: PDFFont; color?: typeof OLIVE; x?: number; width?: number; max?: number };
  const lay = (s: string, o: Style = {}): string[] => {
    const { size = 10, font = regular, width = INNER, max } = o;
    const lines = wrap(t(s), width, (w) => font.widthOfTextAtSize(w, size));
    return max && lines.length > max ? [...lines.slice(0, max - 1), `${lines[max - 1].replace(/.{3}$/, "")}...`] : lines;
  };
  const write = (s: string, o: Style = {}) => {
    const { size = 10, font = regular, color = OLIVE, x = MARGIN } = o;
    for (const l of lay(s, o)) {
      room(size * 1.35);
      y -= size * 1.35;
      page.drawText(l, { x, y, size, font, color });
    }
  };
  const gap = (h: number) => {
    y -= h;
  };
  const heading = (s: string) => {
    room(60);
    gap(10);
    write(s, { size: 13, font: bold });
    gap(4);
    page.drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 1, color: TAN });
    gap(4);
  };
  /** Cells side by side, kept together on one page. */
  const cells = (parts: { text: string; x: number; width: number; font?: PDFFont; right?: boolean; color?: typeof OLIVE }[], size = 9.5) => {
    const laid = parts.map((p) => ({ ...p, font: p.font ?? regular, lines: lay(p.text, { size, font: p.font, width: p.width }) }));
    const lead = size * 1.35;
    const h = Math.max(...laid.map((p) => p.lines.length)) * lead;
    room(h + 4);
    for (const p of laid) p.lines.forEach((l, i) => page.drawText(l, { x: p.right ? p.x + p.width - p.font.widthOfTextAtSize(l, size) : p.x, y: y - lead * (i + 1), size, font: p.font, color: p.color ?? OLIVE }));
    y -= h + 4;
  };

  // ---- Page 1: summary
  newPage();
  write("Offer pack", { size: 20, font: bold });
  write(c.site, { size: 13, font: bold, max: SUMMARY_LINES });
  if (c.address && c.address !== c.site) write(c.address, { size: 10, max: SUMMARY_LINES });
  write(`Version ${meta.version}, ${dayText(meta.savedOn)}`, { size: 9, color: TAN });

  heading("Prices");
  const [labelW, colW] = [INNER * 0.31, INNER * 0.23];
  const col = (i: number) => MARGIN + labelW + i * colW;
  page!.drawRectangle({ x: MARGIN, y: y - 20, width: INNER, height: 20, color: CREAM });
  cells([{ text: "", x: MARGIN, width: labelW }, ...c.prices.columns.map((k, i) => ({ text: k, x: col(i), width: colW - 4, font: bold, right: true }))]);
  gap(4);
  c.prices.rows.forEach((r, n) => cells([{ text: r.label, x: MARGIN + 4, width: labelW - 8 }, ...r.values.map((v, i) => ({ text: v, x: col(i), width: colW - 4, right: true, font: n ? regular : bold }))]));
  for (const n of c.prices.notes) write(n, { size: 8.5, max: SUMMARY_LINES });

  heading(`Verdict: ${c.verdict}`);
  for (const r of c.reasons.slice(0, TOP)) write(`• ${r}`, { size: 9.5, max: SUMMARY_LINES });
  if (c.reasons.length > TOP) write(`and ${c.reasons.length - TOP} more, in the risk register`, { size: 9.5 });
  gap(4);
  for (const [k, v] of c.facts) write(`${k}: ${v}`, { size: 9.5, max: SUMMARY_LINES });

  heading("Main risks");
  if (!c.risks.length) write("None listed", { size: 9.5 });
  for (const r of c.risks.slice(0, TOP)) write(`${r.severity}  ${r.title}${r.effect ? `: ${r.effect}` : ""}`, { size: 9.5, max: SUMMARY_LINES, color: r.severity === "HIGH" ? RED : OLIVE });
  gap(4);
  write(`${c.conditions.length} recommended ${c.conditions.length === 1 ? "condition" : "conditions"}, on the next page.`, { size: 9.5 });

  // ---- Conditions
  newPage();
  heading("Recommended conditions");
  write(SOLICITOR, { size: 9 });
  gap(4);
  if (!c.conditions.length) write("None included.");
  let category = "";
  c.conditions.forEach((k, i) => {
    if (k.category !== category) {
      category = k.category;
      room(44);
      gap(6);
      write(category, { size: 10.5, font: bold });
      gap(2);
    }
    cells([{ text: `${i + 1}.`, x: MARGIN, width: 22 }, { text: k.text, x: MARGIN + 24, width: INNER * 0.6 - 24 }, { text: k.from, x: MARGIN + INNER * 0.63, width: INNER * 0.37, color: TAN }]);
  });

  // ---- Risk register
  gap(8);
  heading("Risk register");
  for (const r of c.risks) {
    cells([{ text: r.severity, x: MARGIN, width: 54, font: bold, color: r.severity === "HIGH" ? RED : OLIVE }, { text: r.title, x: MARGIN + 58, width: INNER - 58, font: bold }]);
    for (const line of [r.detail, r.effect && `Effect: ${r.effect}`, `Mitigation: ${r.mitigation}`]) if (line) write(line, { size: 9.5, x: MARGIN + 58, width: INNER - 58 });
    gap(6);
  }

  // ---- Assumptions and sources
  heading("Key assumptions and sources");
  for (const a of c.assumptions) cells([{ text: a.label, x: MARGIN, width: INNER * 0.25 }, { text: a.value, x: MARGIN + INNER * 0.27, width: INNER * 0.33, font: bold }, { text: a.source, x: MARGIN + INNER * 0.62, width: INNER * 0.38 }]);
  gap(6);
  write("Feasibility estimates, excluding income tax. Not a valuation, and not legal or financial advice.", { size: 8.5 });

  // ---- Every page is marked
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(INTERNAL, { x: MARGIN, y: 30, size: 8.5, font: bold, color: RED });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: WIDTH - MARGIN - regular.widthOfTextAtSize(n, 8.5), y: 30, size: 8.5, font: regular, color: OLIVE });
  });
  return doc.save();
}
