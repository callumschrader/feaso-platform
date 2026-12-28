/**
 * "Read all" (Package D5c): every document's pages in batches, one total to
 * agree to, and which batch is next. Pure, tested.
 *
 * The total agreed is the ceiling: each batch holds its own worst case, a
 * batch runs once for each approval, and only one that cost nothing (the
 * service refused it) is tried again without asking.
 */
import { isUncharged } from "./api-problem.ts";
import { inForce, type DraftDocument, type DraftRead } from "./draft.ts";
import { MAX_COUNCIL_PAGES } from "./read.ts";

export const LANES = 3;
export const MAX_BATCHES = 80;
/** A PDF cut to its pages, before it's encoded: the API takes 32 MB with everything. */
export const MAX_BATCH_BYTES = 20 * 1024 * 1024;

export type Mode = "chosen" | "every";
export type Batch = { document: string; pages: number[]; usualAud: number; mostAud: number };
export type ReadPlan = { mode: Mode; by: string; at: string; agreedAt: string | null; usualAud: number; mostAud: number; batches: Batch[] };

type Obj = Record<string, unknown>;
export const readPlanOf = (v: unknown): ReadPlan | null => (!!v && typeof v === "object" && Array.isArray((v as Obj).batches) && typeof (v as Obj).mostAud === "number" ? (v as ReadPlan) : null);

/** The pages still to read, in batches: the ones chosen (or suggested), or every page. */
export function batchesOf(documents: readonly DraftDocument[], reads: readonly DraftRead[], mode: Mode): Pick<Batch, "document" | "pages">[] {
  return documents.flatMap((d) => {
    const read = new Set(inForce(reads).filter((r) => r.document_id === d.id).flatMap((r) => r.pages));
    const unread = (pages: readonly number[]) => pages.filter((p) => !read.has(p));
    if (mode === "chosen") return (d.parts?.parts ?? []).map((p) => unread(p.pages)).filter((p) => p.length).map((pages) => ({ document: d.id, pages }));
    const every = unread(Array.from({ length: d.page_count ?? 0 }, (_, n) => n + 1));
    const size = Math.ceil(every.length / Math.max(1, Math.ceil(every.length / MAX_COUNCIL_PAGES)));
    return Array.from({ length: Math.ceil(every.length / Math.max(1, size)) }, (_, n) => ({ document: d.id, pages: every.slice(n * size, (n + 1) * size) }));
  });
}

export const cents = (n: number): number => Math.round(n * 100) / 100;

type Row = Pick<DraftRead, "document_id" | "pages" | "status" | "created_at"> & { error?: string | null };
export type Progress = { total: number; done: number; running: number; failed: number; left: number; /** Batches that could start now, one to a free lane. */ next: number[]; /** The service refused a batch: carrying on would only be refused again. */ stopped: string | null };

/** Batch n always runs in lane n mod 3, so two open pages can't start the same one twice. */
export const laneOf = (index: number): number => (index % LANES) + 1;

export function progressOf(plan: ReadPlan | null, reads: readonly Row[]): Progress | null {
  if (!plan?.agreedAt) return null;
  const since = Date.parse(plan.agreedAt);
  const latest = plan.batches.map((b) => reads.filter((r) => r.document_id === b.document && Date.parse(r.created_at) >= since && r.pages.join() === b.pages.join()).sort((a, c) => c.created_at.localeCompare(a.created_at))[0] ?? null);
  const running = latest.filter((r) => r?.status === "running").length;
  const waiting = latest.flatMap((r, n) => (!r || (r.status === "failed" && isUncharged(r.error)) ? [n] : []));
  const busy = new Set(latest.flatMap((r, n) => (r?.status === "running" ? [laneOf(n)] : [])));
  const next: number[] = [];
  for (const n of waiting) {
    if (busy.has(laneOf(n))) continue;
    busy.add(laneOf(n));
    next.push(n);
  }
  return {
    total: latest.length,
    done: latest.filter((r) => r?.status === "ok" || r?.status === "partial").length,
    running,
    failed: latest.filter((r) => r?.status === "failed" && !isUncharged(r.error)).length,
    left: waiting.length,
    next,
    stopped: latest.find((r) => r?.status === "failed" && isUncharged(r.error))?.error ?? null,
  };
}
