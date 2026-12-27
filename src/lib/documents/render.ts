/**
 * Plan pages as images (Package D4). Claude sees a PDF page at 1,568 visual
 * tokens at most, too coarse for the small labels on a service plan; an image
 * can have 4,784. So the pages that look like plans (little text) are also
 * drawn here, at the largest size that isn't shrunk again. Server only in
 * practice: it loads PDFium as WebAssembly, so a hostile file stays in its
 * sandbox. Tested.
 */
import { deflateSync } from "node:zlib";
import { PDFiumLibrary } from "@hyzyla/pdfium";

/** Claude's own limits for one image (vision docs, 27 Dec 2026). */
export const MAX_EDGE = 2576;
export const MAX_VISUAL_TOKENS = 4784;
const PATCH = 28;
/** Pages drawn per read: also keeps a request under Claude's stricter many-image rule. */
export const MAX_PLAN_PAGES = 20;
/** A page with fewer characters than this is taken to be a plan. */
export const PLAN_TEXT_MAX = 1500;

export type PlanImage = { page: number; base64: string };

export const visualTokens = (w: number, h: number): number => Math.ceil(w / PATCH) * Math.ceil(h / PATCH);

/** The largest size, in pixels, Claude keeps as it is for a page this shape. */
export function imageSize(width: number, height: number): { width: number; height: number } {
  let scale = Math.min(MAX_EDGE / Math.max(width, height), Math.sqrt((MAX_VISUAL_TOKENS * PATCH * PATCH) / (width * height)));
  for (;;) {
    const w = Math.max(1, Math.floor(width * scale));
    const h = Math.max(1, Math.floor(height * scale));
    if (visualTokens(w, h) <= MAX_VISUAL_TOKENS) return { width: w, height: h };
    scale *= 0.995;
  }
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

/** RGBA pixels as a PNG without transparency (a page is opaque). */
export function png(rgba: Uint8Array, width: number, height: number): Buffer {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, i = 0, o = 0; y < height; y++) {
    rows[o++] = 0;
    for (let x = 0; x < width; x++, i += 4) {
      rows[o++] = rgba[i];
      rows[o++] = rgba[i + 1];
      rows[o++] = rgba[i + 2];
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

/** The plan pages of a PDF as PNGs, numbered from 1 in the file given. The pages with the least text first, then in page order. */
export async function planImages(pdf: Uint8Array): Promise<PlanImage[]> {
  const lib = await PDFiumLibrary.init();
  try {
    const doc = await lib.loadDocument(pdf);
    try {
      const plans: { index: number; text: number }[] = [];
      for (let index = 0; index < doc.getPageCount(); index++) {
        const page = doc.getPage(index);
        const text = page.getText().replace(/\s/g, "").length;
        page.close();
        if (text < PLAN_TEXT_MAX) plans.push({ index, text });
      }
      const chosen = plans.sort((a, b) => a.text - b.text || a.index - b.index).slice(0, MAX_PLAN_PAGES).map((p) => p.index).sort((a, b) => a - b);
      const out: PlanImage[] = [];
      for (const index of chosen) {
        const page = doc.getPage(index);
        const { originalWidth, originalHeight } = page.getOriginalSize();
        const { width, height } = imageSize(originalWidth, originalHeight);
        const r = await page.render({ width, height, colorSpace: "RGBA", render: async (o) => o.data });
        out.push({ page: index + 1, base64: png(r.data, r.width, r.height).toString("base64") });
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
