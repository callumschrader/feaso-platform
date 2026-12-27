import { inflateSync } from "node:zlib";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { imageSize, MAX_EDGE, MAX_PLAN_PAGES, MAX_VISUAL_TOKENS, planImages, png, visualTokens } from "./render";

const sizeOf = (b64: string) => {
  const b = Buffer.from(b64, "base64");
  return { signature: b.subarray(1, 4).toString("latin1"), width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
};

describe("plan pages as images", () => {
  it("each page shape is as large as Claude keeps it, and no larger", () => {
    for (const [w, h] of [[595, 842], [842, 595], [1684, 2384], [300, 3000], [100, 100]]) {
      const s = imageSize(w, h);
      expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(MAX_EDGE);
      expect(visualTokens(s.width, s.height)).toBeLessThanOrEqual(MAX_VISUAL_TOKENS);
      expect(s.width / s.height).toBeCloseTo(w / h, 1);
    }
    const a4 = imageSize(595, 842);
    expect(visualTokens(a4.width, a4.height)).toBeGreaterThan(4500);
  });

  it("writes a PNG whose pixels come back", () => {
    const b = png(Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 255]), 2, 1);
    const at = b.indexOf("IDAT");
    expect([...inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4)))]).toEqual([0, 255, 0, 0, 0, 0, 255]);
  });

  it("draws the plans, not the pages of text, numbered as in the file", async () => {
    const d = await PDFDocument.create();
    const font = await d.embedFont(StandardFonts.Helvetica);
    d.addPage([595, 842]).drawText("General conditions of the enquiry apply. ".repeat(60), { x: 40, y: 800, size: 9, maxWidth: 500, lineHeight: 11, font });
    d.addPage([842, 595]).drawRectangle({ x: 0, y: 0, width: 842, height: 595, color: rgb(1, 0, 0) });
    const images = await planImages(await d.save());
    expect(images.map((i) => i.page)).toEqual([2]);
    const s = sizeOf(images[0].base64);
    expect(s.signature).toBe("PNG");
    expect(s.width).toBeGreaterThan(s.height);
    // Red as RGB: the channels aren't swapped.
    const b = Buffer.from(images[0].base64, "base64");
    const at = b.indexOf("IDAT");
    expect([...inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4))).subarray(3001, 3004)].sort()).toEqual([0, 0, 255]);
    expect(inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4)))[1 + 3 * 1000]).toBe(255);
  });

  it("draws at most the pages one request may hold", async () => {
    const d = await PDFDocument.create();
    for (let i = 0; i < MAX_PLAN_PAGES + 2; i++) d.addPage([20, 20]);
    expect(await planImages(await d.save())).toHaveLength(MAX_PLAN_PAGES);
  }, 30_000);
});
