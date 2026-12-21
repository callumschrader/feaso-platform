/** The documents on Prior to offer, as shown (Package C1). Pure, tested. */
import { KIND_LABELS, pagesText, type DocumentKind } from "../documents/files.ts";
import { STALE_RESERVATION_MINUTES } from "../spend/budget.ts";
import { hasReading, openFindings, readStepDocument } from "./document-review.ts";
import type { DocumentRow, DocumentRunRow } from "./types.ts";

export type DocumentState = "unread" | "reading" | "review" | "done" | "failed";
export type DocumentView = {
  id: string;
  kind: DocumentKind;
  label: string;
  pages: number;
  image: boolean;
  uploaded: string;
  /** The file itself is still here. */
  file: boolean;
  state: DocumentState;
  runId: string | null;
  open: number;
  /** One line: what it gave the site, or what happened. */
  text: string;
};

/** The latest read of each document. An unfinished one that has gone quiet has stopped. */
export function latestRuns(runs: readonly DocumentRunRow[]): Map<string, DocumentRunRow> {
  const out = new Map<string, DocumentRunRow>();
  for (const r of runs) {
    if (!r.document_id) continue;
    const had = out.get(r.document_id);
    if (!had || Date.parse(r.started_at ?? r.updated_at) > Date.parse(had.started_at ?? had.updated_at)) out.set(r.document_id, r);
  }
  return out;
}

export function documentView(d: DocumentRow, run: DocumentRunRow | undefined, now: Date): DocumentView {
  const step = readStepDocument(run?.step_document);
  const going = run?.status === "running" && now.getTime() - Date.parse(run.updated_at) <= STALE_RESERVATION_MINUTES * 60_000;
  const open = openFindings(step);
  const read = step ? `Pages ${pagesText(step.pages)} read` : "";
  const applied = step?.review?.items.filter((i) => i.decision === "applied") ?? [];
  const [state, text]: [DocumentState, string] = !run
    ? ["unread", "Not read yet"]
    : going
      ? ["reading", "Reading. This takes a minute or two; you can leave the page."]
      : !step || !hasReading(step)
        ? ["failed", run.status === "running" ? "The reading stopped. Read it again." : (run.error ?? "The document couldn't be read.")]
        : step.review
          ? ["done", applied.length ? `${read}. Applied: ${applied.map((i) => i.label).join(", ")}` : `${read}. Nothing applied`]
          : open
            ? ["review", step.money ? "Read: review it, then apply it or set it aside" : `${open} finding${open === 1 ? "" : "s"} to review`]
            : ["done", `${read}. Nothing found to review`];
  return { id: d.id, kind: d.kind as DocumentKind, label: KIND_LABELS[d.kind as DocumentKind], pages: d.page_count ?? 1, image: d.mime_type !== "application/pdf", uploaded: d.created_at, file: d.status === "stored", state, runId: run?.id ?? null, open, text };
}

export type DocumentGroup = { key: "certificate" | "contract" | "quotes" | "terms"; title: string; intro: string; kinds: DocumentKind[]; word: string; documents: DocumentView[] };

/** The rows of Prior to offer that take files: the certificate and contract (C1), then quotes and reports, and term sheets (C2a). */
export function documentGroups(docs: readonly DocumentRow[], runs: readonly DocumentRunRow[], now: Date): DocumentGroup[] {
  const latest = latestRuns(runs);
  // A deleted file stays listed only while it has a reading to show.
  const views = docs.filter((d) => d.status === "stored" || (d.status === "deleted" && latest.has(d.id))).map((d) => documentView(d, latest.get(d.id), now));
  const group = (key: DocumentGroup["key"], title: string, intro: string, kinds: DocumentKind[]): DocumentGroup => {
    const documents = views.filter((v) => kinds.includes(v.kind));
    const n = documents.reduce((t, d) => t + (d.state === "review" ? d.open : 0), 0);
    const has = (s: DocumentState) => documents.some((d) => d.state === s);
    const word = n ? `${n} to review` : has("reading") ? "Reading" : has("done") ? "Done" : has("failed") ? "Couldn't be read" : has("unread") ? "Uploaded" : "To do";
    return { key, title, intro, kinds, word, documents };
  };
  return [
    group("certificate", "s10.7 planning certificate", "The authority for zoning, flood, bushfire, heritage and other constraints.", ["certificate"]),
    group("contract", "Vendor's contract", "Title search, deposited plan, 88B instrument and sewer diagram: one file, or one each.", ["contract", "plan", "sewer_diagram"]),
    group("quotes", "Quotes and reports", "Demolition and build quotes, and quotes or reports that firm up an allowance.", ["quote", "report"]),
    group("terms", "Lender's term sheets", "Rate, limits and fees: they replace the finance defaults when applied.", ["term_sheet"]),
  ];
}
