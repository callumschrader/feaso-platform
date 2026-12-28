/**
 * Uploaded documents (Package C1): what may be uploaded, and checking a file
 * is what it says it is. Pure, tested. pdf.ts opens PDFs.
 */
export const DOCUMENT_KINDS = ["certificate", "contract", "plan", "sewer_diagram", "quote", "term_sheet", "report", "flood_certificate", "appraisal", "byda"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const KIND_LABELS: Record<DocumentKind, string> = {
  certificate: "s10.7 certificate",
  contract: "Vendor's contract",
  plan: "Deposited plan or survey",
  sewer_diagram: "Sewer diagram",
  quote: "Quote",
  term_sheet: "Lender's term sheet",
  report: "Report",
  flood_certificate: "Council flood certificate",
  appraisal: "Appraisal or valuation",
  byda: "BYDA response",
};

export const BUCKET = "site-documents";
/** Offer pack PDFs (C3): private too, written by the server only. */
export const REPORT_BUCKET = "site-reports";
export const MIME_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;
export type DocumentMime = (typeof MIME_TYPES)[number];
const EXT: Record<DocumentMime, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };

const MB = 1024 * 1024;
/** Also enforced by the database (site_documents_size) and the bucket. */
export const MAX_PDF_BYTES = 20 * MB;
export const MAX_IMAGE_BYTES = 7 * MB;
/** A council can publish its whole DCP as one file (D5c). Also Supabase's most for one file on the free plan. */
export const MAX_COUNCIL_PDF_BYTES = 50 * MB;
/** 40 since D4: one BYDA enquiry comes back as several files. */
export const MAX_FILES = 40;
/** Pages Claude reads at once. */
export const MAX_READ_PAGES = 100;
/** An opened file's link works for this long. */
export const OPEN_SECONDS = 60;

export const isKind = (v: unknown): v is DocumentKind => (DOCUMENT_KINDS as readonly unknown[]).includes(v);
export const isMime = (v: unknown): v is DocumentMime => (MIME_TYPES as readonly unknown[]).includes(v);
export const maxBytes = (mime: DocumentMime): number => (mime === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES);

/** Why a file can't be uploaded, or null. Checked in the browser first, then on the server. */
export function uploadProblem(mime: unknown, size: unknown): string | null {
  if (!isMime(mime)) return "Upload a PDF, PNG or JPG.";
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return "The file is empty.";
  if (size > maxBytes(mime)) return mime === "application/pdf" ? "PDFs can be up to 20 MB." : "Images can be up to 7 MB.";
  return null;
}

/** The same for a council's planning document: a PDF, with its own limit. */
export function councilUploadProblem(mime: unknown, size: unknown): string | null {
  if (mime !== "application/pdf") return "Upload a PDF.";
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return "The file is empty.";
  return size > MAX_COUNCIL_PDF_BYTES ? "Council documents can be up to 50 MB." : null;
}

/** The only path a document may have (the database checks it too). */
export const storagePath = (orgId: string, siteId: string, id: string, mime: DocumentMime): string => `${orgId}/${siteId}/${id}.${EXT[mime]}`;

/** What the bytes really are, from the file's signature. */
export function sniff(b: Uint8Array): DocumentMime | null {
  const at = (i: number, sig: readonly number[]) => sig.every((v, j) => b[i + j] === v);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  // A PDF's header may follow a few stray bytes.
  for (let i = 0; i < Math.min(1024, b.length - 4); i++) if (at(i, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return null;
}

/** "1-12, 15" → [1..12, 15]. Blank means every page. */
export function parsePages(text: unknown, count: number): { ok: true; pages: number[] } | { ok: false; error: string } {
  const t = typeof text === "string" ? text.trim() : "";
  const all = new Set<number>();
  if (!t) for (let p = 1; p <= Math.min(count, MAX_READ_PAGES + 1); p++) all.add(p);
  else {
    for (const part of t.split(",")) {
      const m = /^\s*(\d{1,4})\s*(?:[-–]\s*(\d{1,4})\s*)?$/.exec(part);
      if (!m) return { ok: false, error: 'Pages: use numbers and ranges, e.g. "1-12, 15".' };
      const from = Number(m[1]);
      const to = Number(m[2] ?? m[1]);
      if (from < 1 || to < from || to > count) return { ok: false, error: `Pages: this file has pages 1 to ${count}.` };
      for (let p = from; p <= to; p++) all.add(p);
    }
  }
  if (all.size > MAX_READ_PAGES) return { ok: false, error: `Choose up to ${MAX_READ_PAGES} pages to read at once.` };
  return { ok: true, pages: [...all].sort((a, b) => a - b) };
}

/** [1,2,3,7] → "1–3, 7". */
export function pagesText(pages: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (pages[j + 1] === pages[j] + 1) j++;
    out.push(i === j ? `${pages[i]}` : `${pages[i]}–${pages[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}

/** Supabase's free plan: 1 GB for every project in the organisation together, not each project (checked 20 Dec 2026). */
export const PLAN_BYTES = 1024 * MB;
export const USAGE_WARN = 0.8;
export function usageLine(bytes: number): { text: string; warn: boolean } {
  const mb = bytes / MB;
  return { text: `${mb > 0 && mb < 0.1 ? "under 0.1" : mb.toLocaleString("en-AU", { maximumFractionDigits: 1 })} MB of 1 GB used (${Math.round((bytes / PLAN_BYTES) * 100)}%)`, warn: bytes >= PLAN_BYTES * USAGE_WARN };
}
