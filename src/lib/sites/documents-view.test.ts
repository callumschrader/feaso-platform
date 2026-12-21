import { describe, expect, it } from "vitest";
import { CERTIFICATE_ANSWER } from "../documents/test-documents";
import { validateDocument } from "../documents/validate";
import type { StepDocument } from "./document-review";
import { documentGroups, documentView, latestRuns, moneyGroups } from "./documents-view";
import type { DocumentRow, DocumentRunRow, Json } from "./types";

const AT = "2026-12-20T02:00:00.000Z";
const NOW = new Date("2026-12-20T02:01:00.000Z");
const step = (over: Partial<StepDocument> = {}): StepDocument => ({
  schema: 1,
  promptVersion: "t",
  model: "m",
  fallbackModel: null,
  kind: "certificate",
  pages: [1, 2, 3, 4, 5, 6],
  output: validateDocument(CERTIFICATE_ANSWER, [1, 2, 3, 4, 5, 6]).output,
  issues: [],
  review: null,
  ...over,
});
const doc = (over: Partial<DocumentRow> = {}) => ({ id: "d", kind: "certificate", mime_type: "application/pdf", page_count: 6, status: "stored", created_at: AT, updated_at: AT, ...over }) as DocumentRow;
const run = (over: Partial<DocumentRunRow> = {}, s: StepDocument | null = step()) => ({ id: "r", document_id: "d", status: "ok", error: null, started_at: AT, updated_at: AT, step_document: s as unknown as Json, ...over }) as DocumentRunRow;

describe("a document's state", () => {
  it("unread, reading, stopped, failed, to review, done", () => {
    expect(documentView(doc(), undefined, NOW).state).toBe("unread");
    expect(documentView(doc(), run({ status: "running" }, null), NOW).state).toBe("reading");
    expect(documentView(doc(), run({ status: "running" }, null), new Date("2026-12-21T02:00:00Z"))).toMatchObject({ state: "failed", text: "The reading stopped. Read it again." });
    expect(documentView(doc(), run({ status: "failed", error: "Claude declined." }, null), NOW)).toMatchObject({ state: "failed", text: "Claude declined." });
    expect(documentView(doc(), run(), NOW)).toMatchObject({ state: "review", open: 8, text: "8 findings to review" });
    const items = [
      { id: "value:zone", label: "Zoning", display: "R2", decision: "applied" as const },
      { id: "value:lep", label: "LEP", display: "x", decision: "rejected" as const },
    ];
    expect(documentView(doc(), run({}, step({ review: { at: AT, by: "u", items } })), NOW)).toMatchObject({ state: "done", text: "Pages 1–6 read. Applied: Zoning" });
  });

  it("the latest read counts", () => {
    const later = run({ id: "r2", started_at: "2026-12-20T03:00:00Z" });
    for (const list of [[run(), later], [later, run()]]) expect(latestRuns(list).get("d")!.id).toBe("r2");
  });
});

describe("the two rows", () => {
  it("count what's open, and keep a deleted file's findings but not an unread one", () => {
    const [certificate, contract] = documentGroups([doc({ status: "deleted" }), doc({ id: "gone", status: "deleted" }), doc({ id: "up", status: "uploading" }), doc({ id: "p", kind: "plan" })], [run()], NOW);
    expect(certificate).toMatchObject({ word: "8 to review", documents: [{ id: "d", file: false }] });
    expect(contract).toMatchObject({ word: "Uploaded", documents: [{ id: "p" }] });
    expect(documentGroups([], [], NOW).map((g) => g.word)).toEqual(["To do", "To do"]);
  });
});

describe("money sections (C2a)", () => {
  it("a quote shows where its reading puts it; unread, it shows under each kind of quote", async () => {
    const { validateMoney } = await import("../documents/money");
    const { QUOTE_ANSWER } = await import("../documents/test-documents");
    const docs = [
      { id: "unread", site_id: "s", kind: "quote", mime_type: "application/pdf", size_bytes: 1, page_count: 2, sha256: null, storage_path: "x", status: "stored", uploaded_by: "u", created_at: NOW.toISOString(), updated_at: NOW.toISOString(), file_deleted_at: null, file_deleted_by: null },
      { id: "demo", site_id: "s", kind: "quote", mime_type: "application/pdf", size_bytes: 1, page_count: 2, sha256: null, storage_path: "y", status: "stored", uploaded_by: "u", created_at: NOW.toISOString(), updated_at: NOW.toISOString(), file_deleted_at: null, file_deleted_by: null },
      { id: "ts", site_id: "s", kind: "term_sheet", mime_type: "application/pdf", size_bytes: 1, page_count: 2, sha256: null, storage_path: "z", status: "stored", uploaded_by: "u", created_at: NOW.toISOString(), updated_at: NOW.toISOString(), file_deleted_at: null, file_deleted_by: null },
    ];
    const money = validateMoney(QUOTE_ANSWER, [1, 2], "quote").output;
    const runs = [{ id: "r1", document_id: "demo", status: "ok", started_at: NOW.toISOString(), updated_at: NOW.toISOString(), error: null, step_document: { schema: 1, promptVersion: "c2a.2", model: "m", fallbackModel: null, kind: "quote", pages: [1, 2], output: null, money, issues: [], review: null } }];
    const g = moneyGroups(docs as never, runs as never, NOW);
    expect(g.demolition.documents.map((d) => d.id).sort()).toEqual(["demo", "unread"]);
    expect(g.build.documents.map((d) => d.id)).toEqual(["unread"]);
    expect(g.allowance.documents.map((d) => d.id)).toEqual(["unread"]);
    expect(g.terms.documents.map((d) => d.id)).toEqual(["ts"]);
    expect(g.demolition.kinds).toEqual(["quote"]);
    expect(g.allowance.kinds).toEqual(["quote", "report"]);
    expect(documentGroups(docs as never, runs as never, NOW).flatMap((x) => x.documents)).toEqual([]);
  });
});
