/** Test helper (no test of its own): PDFs of a made-up council's documents, for the staging tests and the live check. No real council's figures. */
import { PDFDocument, StandardFonts } from "pdf-lib";
import { LEP_TEXTS } from "./test-answers.ts";

/** One page of plain text for each string, long lines wrapped. */
export async function textPdf(pages: readonly string[]): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = d.addPage([595, 842]);
    let y = 790;
    for (const line of text.split("\n")) {
      let row = "";
      const put = () => (page.drawText(row, { x: 50, y, size: 11, font }), (y -= 17), (row = ""));
      for (const word of line.split(" ")) {
        if (row && font.widthOfTextAtSize(`${row} ${word}`, 11) > 495) put();
        row = row ? `${row} ${word}` : word;
      }
      put();
    }
  }
  return d.save();
}

const filler = (n: number) => `Page ${n} of a made-up plan, for software testing only. Nothing on this page is about housing.`;
/** 12 pages: a contents list, the zone's Land Use Table on 7 and the standards on 9, as LEP_ANSWER reads them. */
export const LEP_DOCUMENT: string[] = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  if (n === 1) return "Madeup Local Environmental Plan 2020\nContents\nPart 1 Preliminary......3\nPart 2 Permitted or prohibited development......6\nLand Use Table......7\nPart 4 Principal development standards......9\nPart 5 Miscellaneous provisions......11";
  if (n === 9) return `Part 4 Principal development standards\n${LEP_TEXTS[9]}`;
  return LEP_TEXTS[n] ?? (n === 11 ? "Part 5 Miscellaneous provisions" : filler(n));
});
