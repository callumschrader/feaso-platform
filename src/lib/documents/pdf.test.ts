import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { BROKEN, keepPages, LOCKED, pdfPages } from "./pdf.ts";

/** Pages of different widths, so each can be told apart. */
async function pdf(pages: number): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) d.addPage([100 + i, 200]);
  return d.save({ useObjectStreams: false });
}

describe("an uploaded PDF", () => {
  it("gives its page count", async () => {
    expect(await pdfPages(await pdf(3))).toEqual({ ok: true, pages: 3 });
  });

  it("is refused when it needs a password or can't be opened", async () => {
    const text = Buffer.from(await pdf(1)).toString("latin1");
    const locked = text.replace(/trailer\s*<</, (m) => `${m}\n/Encrypt << /Filter /Standard /V 2 /R 3 >>`);
    expect(locked).not.toBe(text);
    expect(await pdfPages(new Uint8Array(Buffer.from(locked, "latin1")))).toEqual({ ok: false, error: LOCKED });
    expect(await pdfPages(new TextEncoder().encode("%PDF-1.4 nothing here"))).toEqual({ ok: false, error: BROKEN });
  });

  it("is cut to the chosen pages before it's sent", async () => {
    const all = await pdf(5);
    const some = await PDFDocument.load(await keepPages(all, [2, 5]));
    expect(some.getPages().map((p) => p.getWidth())).toEqual([102, 105]);
    expect(await keepPages(all, [1, 2, 3, 4, 5])).toBe(all);
  });
});
