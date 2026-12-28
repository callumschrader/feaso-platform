"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { TYPE_LABELS } from "@/lib/councils/identify";
import type { DocType } from "@/lib/councils/slots";
import { councilUploadProblem } from "@/lib/documents/files";
import { choosePagesAction, correctDocumentAction, estimateAction, finishUploadAction, openDocumentAction, readAction, removeDocumentAction, startUploadAction } from "../actions";
import { useAction, WRONG } from "../use-action";

export type DocumentView = {
  id: string; type: DocType; title: string; version: string | null; url: string | null; pages: number; uploaded: string; scanned: string;
  /** Its first pages have no text, so its type and title came from the file's name. */
  fromName: boolean;
  /** What the first pages said. */
  by: string | null;
  topics: { label: string; pages: string }[];
  /** Typed by a person instead of the suggestion. */
  chosen: string | null;
  reads: { id: string; pages: string; status: "running" | "ok" | "partial" | "failed"; error: string | null; issues: string[]; at: string }[];
  readPages: string;
  /** Chosen pages not read yet. */
  left: string;
};

export function CouncilDocuments({ draftId, documents, busy }: { draftId: string; documents: DocumentView[]; busy: boolean }) {
  if (!documents.length) return null;
  return (
    <ul className="space-y-3" data-testid="council-documents">
      {documents.map((d) => (
        <Document key={d.id} draftId={draftId} d={d} busy={busy} />
      ))}
    </ul>
  );
}

/** Gets a link that works for 60 seconds, then offers it, open at `page`. */
export function FileLink({ draftId, documentId, page, label = "Get file link" }: { draftId: string; documentId: string; page?: number | null; label?: string }) {
  const a = useAction();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!link) return;
    const id = setTimeout(() => setLink(null), 55_000);
    return () => clearTimeout(id);
  }, [link]);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {link ? (
        <a href={`${link}${page ? `#page=${page}` : ""}`} target="_blank" rel="noopener noreferrer" className={buttonClass.secondary}>
          {page ? `Open at page ${page}` : "Open file"} (new tab)
        </a>
      ) : (
        <button type="button" className={buttonClass.quiet} disabled={a.pending} onClick={() => a.run(async () => {
          const r = await openDocumentAction(draftId, documentId);
          if (r.ok) setLink(r.url);
          return r;
        })}>
          {a.pending ? "Getting the link…" : label}
        </button>
      )}
      {a.error && <span role="alert" className="text-sm">{a.error}</span>}
    </span>
  );
}

function Document({ draftId, d, busy }: { draftId: string; d: DocumentView; busy: boolean }) {
  const a = useAction();
  const [sure, setSure] = useState(false);
  const [edit, setEdit] = useState<{ type: DocType; title: string; version: string } | null>(null);
  return (
    <li className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-document={d.id} data-type={d.type}>
      <div>
        <h3 className="text-base font-semibold break-words">{d.title}</h3>
        <p className="text-olive/75">
          {[TYPE_LABELS[d.type], d.version, `${d.pages} pages`, `uploaded ${d.uploaded}`].filter(Boolean).join(" · ")} <SourceLink url={d.url} />
        </p>
        {d.fromName && <p>Its first pages are pictures, so the type and name came from the file&apos;s name. Check them.</p>}
        {d.scanned && <p>Scanned pages, with no text to check quotes against: {d.scanned}. Anything read from them comes to you to check.</p>}
        {d.readPages && <p>Read: pages {d.readPages}.</p>}
      </div>
      {edit ? (
        <form
          className="grid gap-2 border-t border-olive/10 pt-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            a.run(() => correctDocumentAction(draftId, d.id, edit), () => setEdit(null));
          }}
        >
          <label className="space-y-1">
            <span className="block font-medium">What is it?</span>
            <select className={inputClass} value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as DocType })}>
              {(Object.keys(TYPE_LABELS) as DocType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block font-medium">Version or date</span>
            <input className={inputClass} value={edit.version} onChange={(e) => setEdit({ ...edit, version: e.target.value })} maxLength={100} />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="block font-medium">Name, shown as the source of its rules</span>
            <input className={inputClass} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={160} required />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={buttonClass.primary} disabled={a.pending || busy || edit.title.trim().length < 2}>
              {a.pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className={buttonClass.quiet} onClick={() => setEdit(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass.quiet} disabled={busy} onClick={() => setEdit({ type: d.type, title: d.title, version: d.version ?? "" })}>
            Correct type or name
          </button>
          <FileLink draftId={draftId} documentId={d.id} />
          {sure ? (
            <>
              <button type="button" className={buttonClass.danger} disabled={a.pending} onClick={() => a.run(() => removeDocumentAction(draftId, d.id))}>
                Remove it and everything read from it
              </button>
              <button type="button" className={buttonClass.quiet} onClick={() => setSure(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className={buttonClass.quiet} disabled={busy} onClick={() => setSure(true)}>
              Remove document…
            </button>
          )}
        </div>
      )}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </li>
  );
}

/** Which pages the app chose and why, each document's own reads, and the way to change them. Closed until it's wanted. */
export function DecidedPages({ draftId, documents, busy, available }: { draftId: string; documents: DocumentView[]; busy: boolean; available: boolean }) {
  if (!documents.length) return null;
  return (
    <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4 text-sm" data-testid="decided-pages">
      <summary className="min-h-11 cursor-pointer py-2.5 font-medium">What the app decided: pages to read</summary>
      <ul className="divide-y divide-olive/10 pb-3">
        {documents.map((d) => (
          <li key={d.id} className="space-y-2 py-3" data-pages={d.id}>
            <p className="font-semibold break-words">{d.title}</p>
            <p className="text-olive/75">
              Taken as: {TYPE_LABELS[d.type]}
              {d.by && ` (its first pages say "${d.by}")`}
            </p>
            {d.topics.length > 0 ? (
              <ul className="list-disc pl-5">
                {d.topics.map((t) => (
                  <li key={t.label}>
                    {t.label}: pages {t.pages}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No pages could be chosen from its text. Type the pages to read.</p>
            )}
            <ChoosePages key={d.chosen ?? ""} draftId={draftId} d={d} busy={busy} />
            {d.reads.length > 0 && (
              <ul className="space-y-1" data-testid="reads">
                {d.reads.map((r) => (
                  <li key={r.id} data-read={r.status}>
                    <span className="font-medium">
                      Pages {r.pages}: {r.status === "running" ? "Claude is reading (a few minutes)…" : r.status === "failed" ? `not read. ${r.error ?? ""}` : `read ${r.at}`}
                    </span>
                    {r.issues.length > 0 && (
                      <details>
                        <summary className="min-h-11 cursor-pointer py-2.5">Left out or unclear ({r.issues.length})</summary>
                        <ul className="list-disc pl-5">
                          {r.issues.map((x, i) => (
                            <li key={i}>{x}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {d.readPages && (
              <details>
                <summary className="min-h-11 cursor-pointer py-2.5">Read some pages again</summary>
                <ReadAgain draftId={draftId} d={d} busy={busy} available={available} />
              </details>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

const PAGES = "Pages to read (the file's page numbers)";

function ChoosePages({ draftId, d, busy }: { draftId: string; d: DocumentView; busy: boolean }) {
  const a = useAction();
  const start = d.chosen ?? "";
  const [pages, setPages] = useState(start);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block font-medium">{d.chosen ? PAGES : "Read other pages instead"}</span>
          <input className={`${inputClass} max-w-72`} value={pages} onChange={(e) => setPages(e.target.value)} placeholder="e.g. 4-24, 30" maxLength={600} />
        </label>
        {pages.trim() !== start && (
          <button type="button" className={buttonClass.secondary} disabled={a.pending || busy} onClick={() => a.run(() => choosePagesAction(draftId, d.id, pages))}>
            {a.pending ? "Saving…" : "Save pages"}
          </button>
        )}
        {d.chosen && (
          <button type="button" className={buttonClass.quiet} disabled={a.pending || busy} onClick={() => a.run(() => choosePagesAction(draftId, d.id, ""))}>
            Back to the app&apos;s pages
          </button>
        )}
      </div>
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

function ReadAgain({ draftId, d, busy, available }: { draftId: string; d: DocumentView; busy: boolean; available: boolean }) {
  const a = useAction();
  const [pages, setPages] = useState("");
  const [cost, setCost] = useState<{ count: number; usualAud: number; mostAud: number } | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block font-medium">{PAGES}</span>
          <input className={`${inputClass} max-w-72`} value={pages} onChange={(e) => (setPages(e.target.value), setCost(null))} placeholder="e.g. 4-24, 30" maxLength={200} />
        </label>
        {cost ? (
          <button type="button" className={buttonClass.primary} disabled={a.pending || busy} onClick={() => a.run(() => readAction(draftId, d.id, pages, cost.mostAud), () => setCost(null))}>
            {a.pending ? "Starting…" : `Read ${cost.count} page${cost.count === 1 ? "" : "s"} with Claude`}
          </button>
        ) : (
          <button type="button" className={buttonClass.secondary} disabled={a.pending || !available || !pages.trim()} onClick={() => a.run(async () => {
            const r = await estimateAction(draftId, d.id, pages);
            if (r.ok) setCost(r);
            return r;
          })}>
            {a.pending ? "Checking…" : "Check the cost"}
          </button>
        )}
      </div>
      {cost && (
        <p role="status" data-testid="cost">
          About A${cost.usualAud.toFixed(2)}, at most A${cost.mostAud.toFixed(2)}, from this month&apos;s research budget.
        </p>
      )}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

type Row = { name: string; state: "waiting" | "sending" | "done" | "failed"; said: string };

/** One box for everything: files are sent as soon as they're dropped, and the app says what each one is. */
export function UploadDocuments({ draftId }: { draftId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const send = async (file: File): Promise<Omit<Row, "name">> => {
    const bad = (said: string) => ({ state: "failed" as const, said });
    const problem = councilUploadProblem(file.type, file.size);
    if (problem) return bad(problem);
    const start = await startUploadAction(draftId, { name: file.name, mime: file.type, size: file.size });
    if (!start.ok) return bad(start.error);
    const put = await fetch(start.url, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
    // The server looks either way: a failed upload is cleared there.
    const end = await finishUploadAction(draftId, start.documentId, file.name);
    return end.ok ? { state: "done", said: `${TYPE_LABELS[end.type]}: ${end.title} (${end.pages} pages)` } : bad(put?.ok ? end.error : "The upload didn't finish. Try again.");
  };

  // One failing doesn't stop the rest.
  const upload = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    setRows(files.map((f) => ({ name: f.name, state: "waiting", said: "Waiting" })));
    const set = (n: number, r: Omit<Row, "name">) => setRows((l) => l.map((x, k) => (k === n ? { ...x, ...r } : x)));
    for (const [n, f] of files.entries()) {
      set(n, { state: "sending", said: "Uploading and working out what it is…" });
      set(n, await send(f).catch(() => ({ state: "failed" as const, said: WRONG.error })));
      router.refresh();
    }
    if (input.current) input.current.value = "";
    setBusy(false);
  };

  return (
    <div
      className={`space-y-3 rounded-lg border-2 border-dashed p-6 text-sm ${over ? "border-olive bg-white" : "border-olive/30 bg-white/50"}`}
      data-testid="council-upload"
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <label className="block space-y-2">
        <span className="block text-base font-semibold">Drop all the council&apos;s documents here</span>
        <span className="block text-olive/80">LEP, DCP, contributions plans and technical specifications: PDFs, up to 50 MB each, all at once. The app works out what each one is.</span>
        <input ref={input} type="file" multiple accept="application/pdf" disabled={busy} className="min-h-11 max-w-full file:mr-3 file:min-h-11 file:rounded-md file:border-2 file:border-olive file:bg-transparent file:px-4 file:font-medium" onChange={(e) => void upload([...(e.target.files ?? [])])} />
      </label>
      {rows.length > 0 && (
        <ul className="space-y-1" aria-live="polite" data-testid="uploads">
          {rows.map((r, n) => (
            <li key={n} className="break-words" data-upload={r.state}>
              <span className="font-medium">{r.state === "done" ? "✓ " : r.state === "failed" ? "✕ " : ""}{r.name}</span>
              <span className="block text-olive/80">{r.said}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
