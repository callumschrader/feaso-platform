import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, MAX_PDF_BYTES, pagesText, parsePages, PLAN_BYTES, sniff, storagePath, councilUploadProblem, uploadProblem, usageLine } from "./files.ts";

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);

describe("what may be uploaded", () => {
  it("PDFs to 20 MB, images to 7 MB, nothing else", () => {
    expect(uploadProblem("application/pdf", MAX_PDF_BYTES)).toBeNull();
    expect(uploadProblem("application/pdf", MAX_PDF_BYTES + 1)).toMatch(/20 MB/);
    expect(uploadProblem("image/png", MAX_IMAGE_BYTES)).toBeNull();
    expect(uploadProblem("image/jpeg", MAX_IMAGE_BYTES + 1)).toMatch(/7 MB/);
    for (const m of ["text/html", "image/svg+xml", "", null]) expect(uploadProblem(m, 10)).toMatch(/PDF, PNG or JPG/);
    for (const n of [0, -1, 1.5, "10", NaN]) expect(uploadProblem("application/pdf", n)).toMatch(/empty/);
  });
  it("is judged by the file's contents", () => {
    expect(sniff(text("%PDF-1.7\n..."))).toBe("application/pdf");
    expect(sniff(text("\r\n\r\n%PDF-1.4 ..."))).toBe("application/pdf");
    expect(sniff(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(sniff(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniff(text("<html><script>"))).toBeNull();
    expect(sniff(bytes())).toBeNull();
  });
  it("the path is fixed by the ids", () => {
    expect(storagePath("o", "s", "d", "image/jpeg")).toBe("o/s/d.jpg");
  });
});

describe("pages to read", () => {
  it("numbers and ranges, sorted, without repeats", () => {
    expect(parsePages("9, 1-3,2", 12)).toEqual({ ok: true, pages: [1, 2, 3, 9] });
    expect(parsePages("", 3)).toEqual({ ok: true, pages: [1, 2, 3] });
  });
  it("refuses pages that aren't there, nonsense, and more than 100", () => {
    for (const t of ["0", "5-2", "13", "a", "1;2", "1-"]) expect(parsePages(t, 12).ok).toBe(false);
    expect(parsePages("", 100).ok).toBe(true);
    expect(parsePages("", 101)).toMatchObject({ ok: false, error: expect.stringMatching(/100 pages/) });
    expect(parsePages("1-60, 200-239", 300).ok).toBe(true);
  });
  it("reads back as ranges", () => {
    expect(pagesText([1, 2, 3, 7])).toBe("1–3, 7");
    expect(pagesText([4])).toBe("4");
  });
});

describe("storage used", () => {
  it("warns from 80% of 1 GB", () => {
    expect(usageLine(0)).toEqual({ text: "0 MB of 1 GB used (0%)", warn: false });
    expect(usageLine(10)).toMatchObject({ text: expect.stringMatching(/^under 0.1 MB/) });
    expect(usageLine(PLAN_BYTES * 0.8 - 1).warn).toBe(false);
    expect(usageLine(PLAN_BYTES * 0.8)).toEqual({ text: "819.2 MB of 1 GB used (80%)", warn: true });
  });
});

it("a council document can be 50 MB; a site's file stays at 20 MB", () => {
  const MB = 1024 * 1024;
  expect([councilUploadProblem("application/pdf", 50 * MB), uploadProblem("application/pdf", 20 * MB)]).toEqual([null, null]);
  expect(councilUploadProblem("application/pdf", 50 * MB + 1)).toMatch(/50 MB/);
  expect(uploadProblem("application/pdf", 20 * MB + 1)).toMatch(/20 MB/);
  expect(councilUploadProblem("image/png", 10)).toMatch(/PDF/);
});
