/** Opening an uploaded PDF (Package C1): its page count, and a copy with only the chosen pages. Tested. */
import { EncryptedPDFError, PDFDocument } from "pdf-lib";

export const LOCKED = "This PDF is password-protected. Save a copy without the password and upload that.";
export const BROKEN = "This PDF couldn't be opened. Try saving it again, or upload a scan.";

export async function pdfPages(bytes: Uint8Array): Promise<{ ok: true; pages: number } | { ok: false; error: string }> {
  try {
    const n = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
    return n > 0 ? { ok: true, pages: n } : { ok: false, error: BROKEN };
  } catch (e) {
    return { ok: false, error: e instanceof EncryptedPDFError || /encrypted/i.test(String(e)) ? LOCKED : BROKEN };
  }
}

/** The chosen pages only (1-based, in order), so nothing else is sent to Claude. The same bytes when every page is chosen. */
export const keepPages = async (bytes: Uint8Array, pages: readonly number[]): Promise<Uint8Array> => (await pageCutter(bytes))(pages);

/** The same for several cuts of one file: a long one takes seconds to open, so it's opened once. */
export async function pageCutter(bytes: Uint8Array): Promise<(pages: readonly number[]) => Promise<Uint8Array>> {
  const from = await PDFDocument.load(bytes, { updateMetadata: false });
  return async (pages) => {
    if (pages.length === from.getPageCount()) return bytes;
    const to = await PDFDocument.create();
    for (const p of await to.copyPages(from, pages.map((n) => n - 1))) to.addPage(p);
    return to.save();
  };
}
