import { describe, expect, it } from "vitest";
import { apiProblem } from "./api-problem.ts";
import type { DraftDocument, DraftRead } from "./draft.ts";
import { batchesOf, laneOf, progressOf, type ReadPlan } from "./read-plan.ts";

const doc = (id: string, pages: number, ...parts: number[][]): DraftDocument => ({ id, type: "dcp", title: id, page_count: pages, parts: { topics: [], parts: parts.map((p) => ({ topics: [], pages: p })) }, scanned: [] });
const read = (document_id: string, pages: number[], status = "ok", at = "2026-12-28T02:00:00Z", error: string | null = null) => ({ id: `${document_id}${pages}${at}`, document_id, pages, status, created_at: at, output: status === "ok" ? ({ rules: [] } as unknown as DraftRead["output"]) : null, error });

describe("the batches", () => {
  const docs = [doc("a", 100, [1, 2, 3], [50, 51]), doc("b", 5, [1])];
  it("are every document's chosen pages, leaving out what's been read", () => {
    expect(batchesOf(docs, [], "chosen")).toEqual([{ document: "a", pages: [1, 2, 3] }, { document: "a", pages: [50, 51] }, { document: "b", pages: [1] }]);
    expect(batchesOf(docs, [read("a", [1, 2]), read("b", [1])], "chosen")).toEqual([{ document: "a", pages: [3] }, { document: "a", pages: [50, 51] }]);
    // A failed read read nothing.
    expect(batchesOf([docs[1]], [read("b", [1], "failed")], "chosen")).toHaveLength(1);
  });
  it("or every page, at most 40 at a time", () => {
    const every = batchesOf(docs, [], "every");
    expect(every.map((b) => b.pages.length)).toEqual([34, 34, 32, 5]);
    expect(every.flatMap((b) => (b.document === "a" ? b.pages : []))).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  });
});

describe("carrying on", () => {
  const plan: ReadPlan = { mode: "chosen", by: "me", at: "2026-12-28T01:00:00Z", agreedAt: "2026-12-28T01:30:00Z", usualAud: 1, mostAud: 5, batches: [1, 2, 3, 4, 5].map((p) => ({ document: "a", pages: [p], usualAud: 0.2, mostAud: 1 })) };
  it("nothing runs until it's agreed, then one batch to a lane", () => {
    expect(progressOf({ ...plan, agreedAt: null }, [])).toBeNull();
    expect(progressOf(plan, [])).toMatchObject({ total: 5, left: 5, next: [0, 1, 2], stopped: null });
    expect([0, 1, 2, 3].map(laneOf)).toEqual([1, 2, 3, 1]);
  });
  it("the next in a lane waits for the one before it", () => {
    const p = progressOf(plan, [read("a", [1], "running"), read("a", [2]), read("a", [3], "failed", undefined, "Claude didn't answer. Try again.")]);
    expect(p).toMatchObject({ done: 1, running: 1, failed: 1, left: 2, next: [4] });
  });
  it("one that may have cost something isn't run again; one the service refused is, but only when asked", () => {
    const refused = read("a", [2], "failed", undefined, apiProblem(new Error("400 usage limits")));
    expect(progressOf(plan, [refused])).toMatchObject({ left: 5, failed: 0, stopped: expect.stringMatching(/spending limit/) });
    expect(progressOf(plan, [refused, read("a", [2], "ok", "2026-12-28T03:00:00Z")])).toMatchObject({ left: 4, stopped: null });
  });
  it("a read from before the approval doesn't count", () => expect(progressOf(plan, [read("a", [1], "ok", "2026-12-28T00:00:00Z")])).toMatchObject({ done: 0, left: 5 }));
});
