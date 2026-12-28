"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { DocType } from "@/lib/councils/slots";
import { uploadProblem } from "@/lib/documents/files";
import { estimateAction, finishUploadAction, openDocumentAction, readAction, removeDocumentAction, startUploadAction } from "../actions";
import { useAction, WRONG } from "../use-action";

const TYPES: Record<DocType, string> = { lep: "LEP", dcp: "DCP chapter", contributions: "Contributions plan" };

export type DocumentView = {
  id: string; type: DocType; title: string; version: string | null; url: string | null; pages: number; uploaded: string; scanned: string;
  topics: { label: string; pages: string }[];
  suggested: { topics: string[]; pages: string }[];
  reads: { id: string; pages: string; status: "running" | "ok" | "partial" | "failed"; error: string | null; issues: string[]; at: string }[];
  readPages: string;
  /** Suggested pages not read yet. */
  left: string;
};

export function CouncilDocuments({ draftId, documents, busy, available }: { draftId: string; documents: DocumentView[]; busy: boolean; available: boolean }) {
  if (!documents.length) return null;
  return (
    <ul className="space-y-4" data-testid="council-documents">
      {documents.map((d) => (
        <Document key={d.id} draftId={draftId} d={d} busy={busy} available={available} />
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

function Document({ draftId, d, busy, available }: { draftId: string; d: DocumentView; busy: boolean; available: boolean }) {
  const a = useAction();
  const [sure, setSure] = useState(false);
  return (
    <li className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-document={d.id}>
      <div>
        <h3 className="text-base font-semibold break-words">{d.title}</h3>
        <p className="text-olive/75">
          {[TYPES[d.type], d.version, `${d.pages} pages`, `uploaded ${d.uploaded}`].filter(Boolean).join(" · ")} <SourceLink url={d.url} />
        </p>
        {d.scanned && <p>Scanned pages, with no text to check quotes against: {d.scanned}. Anything read from them comes to you to check.</p>}
      </div>
      {d.topics.length > 0 ? (
        <div>
          <p className="font-medium">Suggested from the contents list</p>
          <ul className="list-disc pl-5">
            {d.topics.map((t) => (
              <li key={t.label}>
                {t.label}: pages {t.pages}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>No pages could be suggested. Open the file, then type the pages to read.</p>
      )}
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
      <div className="space-y-3 border-t border-olive/10 pt-3">
        {d.suggested.map((s, i) => (
          <ReadPages key={i} draftId={draftId} d={d} pages={s.pages} topics={s.topics} busy={busy} available={available} />
        ))}
        {d.suggested.length === 0 ? <ReadPages draftId={draftId} d={d} pages="" topics={[]} busy={busy} available={available} /> : (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Read other pages</summary>
            <ReadPages draftId={draftId} d={d} pages="" topics={[]} busy={busy} available={available} />
          </details>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-olive/10 pt-2">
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
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </li>
  );
}

function ReadPages({ draftId, d, pages: start, topics, busy, available }: { draftId: string; d: DocumentView; pages: string; topics: string[]; busy: boolean; available: boolean }) {
  const a = useAction();
  const [pages, setPages] = useState(start);
  const [cost, setCost] = useState<{ pages: string; count: number; usualAud: number; mostAud: number } | null>(null);
  const done = !!start && d.reads.some((r) => (r.status === "ok" || r.status === "partial") && r.pages === start);
  return (
    <div className="space-y-2" data-read-row={start || "other"}>
      {topics.length > 0 && <p>{topics.join("; ")}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block font-medium">Pages to read (the file&apos;s page numbers)</span>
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
            {a.pending ? "Checking…" : done ? "Check the cost to read again" : "Check the cost"}
          </button>
        )}
      </div>
      {cost && (
        <p role="status" data-testid="cost">
          {cost.count} page{cost.count === 1 ? "" : "s"}: about A${cost.usualAud.toFixed(2)}, at most A${cost.mostAud.toFixed(2)}, from this month&apos;s research budget.
          {busy && " Claude is busy with this draft: start this one when it has finished."}
        </p>
      )}
      {!available && <p>Claude isn&apos;t set up on this server.</p>}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

type Chosen = { file: File; type: DocType; title: string; version: string; url: string };
const guess = (name: string): DocType => (/local environmental|\blep\b/i.test(name) ? "lep" : /contribution|7\.1[12]|94a?\b/i.test(name) ? "contributions" : "dcp");
const tidy = (name: string) => name.replace(/\.pdf$/i, "").replace(/[_+]+|%20/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);

export function UploadDocuments({ draftId }: { draftId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Chosen[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const set = (i: number, patch: Partial<Chosen>) => setFiles((l) => l.map((f, n) => (n === i ? { ...f, ...patch } : f)));

  const send = async (c: Chosen): Promise<string | null> => {
    const problem = c.file.type === "application/pdf" ? uploadProblem(c.file.type, c.file.size) : "Upload a PDF.";
    if (problem) return problem;
    const start = await startUploadAction(draftId, { type: c.type, title: c.title, version: c.version, url: c.url, mime: c.file.type, size: c.file.size });
    if (!start.ok) return start.error;
    const put = await fetch(start.url, { method: "PUT", headers: { "content-type": c.file.type }, body: c.file }).catch(() => null);
    // The server looks either way: a failed upload is cleared there.
    const end = await finishUploadAction(draftId, start.documentId);
    return end.ok ? null : put?.ok ? end.error : "The upload didn't finish. Try again.";
  };

  // One failing doesn't stop the rest; the ones that failed stay in the list to fix.
  const upload = async () => {
    setBusy(true);
    setMessage(null);
    const failed: Chosen[] = [];
    const said: string[] = [];
    for (const c of files) {
      const error = await send(c).catch(() => WRONG.error);
      if (!error) continue;
      failed.push(c);
      said.push(`${c.title}: ${error}`);
    }
    const sent = files.length - failed.length;
    setFiles(failed);
    if (input.current) input.current.value = "";
    setBusy(false);
    setMessage(said.length ? { tone: "error", text: `${sent} of ${files.length} uploaded. ${said.join(" ")}` } : { tone: "success", text: `${sent === 1 ? "Uploaded" : `${sent} uploaded`}. Check the suggested pages above. Nothing has been read by Claude yet.` });
    router.refresh();
  };

  return (
    <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-testid="council-upload">
      <h3 className="text-base font-semibold">Upload documents</h3>
      <label className="block space-y-1">
        <span className="block font-medium">PDFs, up to 20 MB each, several at once</span>
        <input ref={input} type="file" multiple accept="application/pdf" disabled={busy} className="min-h-11 max-w-full file:mr-3 file:min-h-11 file:rounded-md file:border-2 file:border-olive file:bg-transparent file:px-4 file:font-medium"
          onChange={(e) => (setMessage(null), setFiles([...(e.target.files ?? [])].map((file) => ({ file, type: guess(file.name), title: tidy(file.name), version: "", url: "" }))))} />
      </label>
      {files.map((f, i) => (
        <fieldset key={`${f.file.name}-${i}`} className="grid gap-2 border-t border-olive/10 pt-3 sm:grid-cols-2" disabled={busy}>
          <legend className="sr-only">{f.file.name}</legend>
          <label className="space-y-1">
            <span className="block font-medium">What is it?</span>
            <select className={inputClass} value={f.type} onChange={(e) => set(i, { type: e.target.value as DocType })}>
              {(Object.keys(TYPES) as DocType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPES[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block font-medium">Name, shown as the source of its rules</span>
            <input className={inputClass} value={f.title} onChange={(e) => set(i, { title: e.target.value })} maxLength={160} required />
          </label>
          <label className="space-y-1">
            <span className="block font-medium">Version or date (optional)</span>
            <input className={inputClass} value={f.version} onChange={(e) => set(i, { version: e.target.value })} maxLength={100} placeholder="e.g. in force from 1 July 2026" />
          </label>
          <label className="space-y-1">
            <span className="block font-medium">Where it came from (optional)</span>
            <input className={inputClass} type="url" value={f.url} onChange={(e) => set(i, { url: e.target.value })} maxLength={500} placeholder="https://" />
          </label>
        </fieldset>
      ))}
      {files.length > 0 && (
        <button type="button" className={buttonClass.primary} disabled={busy || files.some((f) => f.title.trim().length < 2)} onClick={() => void upload()}>
          {busy ? "Uploading…" : `Upload ${files.length} file${files.length === 1 ? "" : "s"}`}
        </button>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
