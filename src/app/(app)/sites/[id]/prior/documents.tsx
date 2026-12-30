"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { KIND_LABELS, MAX_READ_PAGES, uploadProblem, type DocumentKind } from "@/lib/documents/files";
import type { DocumentGroup, DocumentView } from "@/lib/sites/documents-view";
import { documentHref } from "@/lib/sites/routes";
import { useOpensFiles } from "../live-stage";
import { deleteDocumentAction, finishUploadAction, openDocumentAction, readDocumentAction, startUploadAction } from "./actions";

/**
 * The s10.7 certificate and the vendor's contract (Package C1). The browser
 * sends a file straight to storage through a one-time link; the server then
 * checks it. Only people who may edit the site get the file buttons.
 */
export function DocumentRows({ siteId, groups, editable, available }: { siteId: string; groups: DocumentGroup[]; editable: boolean; available: boolean }) {
  const router = useRouter();
  const reading = groups.some((g) => g.documents.some((d) => d.state === "reading"));
  useEffect(() => {
    if (!reading) return;
    const id = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(id);
  }, [reading, router]);
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4" data-testid={`documents-${g.key}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="font-semibold">{g.title}</h3>
            <span className="text-sm font-semibold" data-document-status={g.word}>
              {g.word}
            </span>
          </div>
          <p className="text-sm text-olive/80">{g.intro}</p>
          {g.documents.length > 0 && (
            <ul className="divide-y divide-olive/10">
              {g.documents.map((d) => (
                <Document key={d.id} siteId={siteId} d={d} editable={editable} available={available} />
              ))}
            </ul>
          )}
          {editable && <Upload siteId={siteId} kinds={g.kinds} />}
        </section>
      ))}
    </div>
  );
}

/**
 * One money section's uploads (C2a): its documents and an upload, with no
 * heading of its own. Reading a document shows its review and Apply.
 */
export function DocumentList({ siteId, group, editable, available, multiple = false }: { siteId: string; group: DocumentGroup; editable: boolean; available: boolean; /** Several files at once, and one button to read them all (D4). */ multiple?: boolean }) {
  const router = useRouter();
  const reading = group.documents.some((d) => d.state === "reading");
  useEffect(() => {
    if (!reading) return;
    const id = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(id);
  }, [reading, router]);
  return (
    <div className="space-y-2" data-testid={`documents-${group.key}`}>
      {group.documents.length > 0 && (
        <ul className="divide-y divide-olive/10">
          {group.documents.map((d) => (
            <Document key={d.id} siteId={siteId} d={d} editable={editable} available={available} />
          ))}
        </ul>
      )}
      {multiple && editable && available && <ReadAll siteId={siteId} documents={group.documents} />}
      {group.kinds.includes("quote") && group.documents.some((d) => d.kind === "quote" && d.state === "unread") && (
        <p className="text-sm text-olive/75">A quote not read yet shows under each kind of quote; once read, it shows under the one it&apos;s for.</p>
      )}
      {editable && <Upload siteId={siteId} kinds={group.kinds} idSuffix={group.key} multiple={multiple} />}
    </div>
  );
}

/** Reads run side by side, two at most, so one enquiry doesn't hold the whole month's budget at once. */
const AT_ONCE = 2;

function ReadAll({ siteId, documents }: { siteId: string; documents: DocumentView[] }) {
  const router = useRouter();
  const [queue, setQueue] = useState<string[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const starting = useRef(false);
  const waiting = documents.filter((d) => d.state === "unread" && d.file);
  const reading = documents.filter((d) => d.state === "reading").length;
  const next = queue?.find((id) => waiting.some((d) => d.id === id));
  useEffect(() => {
    if (!next || reading >= AT_ONCE || starting.current) return;
    starting.current = true;
    void readDocumentAction(siteId, next, "")
      .catch(() => ({ ok: false as const, error: "Something went wrong. Try again." }))
      .then((r) => {
        starting.current = false;
        setQueue((q) => q?.filter((id) => id !== next) ?? null);
        if (!r.ok) setProblems((p) => [...p, r.error]);
        router.refresh();
      });
  }, [next, reading, siteId, router]);
  const left = queue?.filter((id) => waiting.some((d) => d.id === id)).length ?? 0;
  if (waiting.length < 2 && !left && !problems.length) return null;
  return (
    <div className="space-y-2 text-sm">
      {left > 0 ? (
        <p role="status">{left} still to start. Keep this page open until they have.</p>
      ) : (
        waiting.length > 1 && (
          <button type="button" className={buttonClass.primary} onClick={() => (setProblems([]), setQueue(waiting.map((d) => d.id)))}>
            Read all {waiting.length} with Claude
          </button>
        )
      )}
      {problems.length > 0 && (
        <Notice tone="error">
          <p>
            {problems.length === 1 ? "One file wasn't read" : `${problems.length} files weren't read`}: {[...new Set(problems)].join(" ")}
          </p>
        </Notice>
      )}
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

function Document({ siteId, d, editable, available }: { siteId: string; d: DocumentView; editable: boolean; available: boolean }) {
  const router = useRouter();
  const [pages, setPages] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    startTransition(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: "Something went wrong. Try again." }));
      setError(r.ok ? null : r.error);
      router.refresh();
    });
  // The link dies after 60 seconds, so its button goes too.
  useEffect(() => {
    if (!link) return;
    const id = setTimeout(() => setLink(null), 55_000);
    return () => clearTimeout(id);
  }, [link]);
  const opens = useOpensFiles();
  const canRead = editable && d.file && d.state !== "reading" && d.state !== "review";
  return (
    <li className="space-y-2 py-3 text-sm" data-document={d.id} data-state={d.state}>
      <p>
        <span className="font-medium">{d.label}</span>
        <span className="text-olive/75">
          {" "}
          · {d.image ? "image" : `${d.pages} page${d.pages === 1 ? "" : "s"}`} · uploaded {day(d.uploaded)}
          {!d.file && " · file deleted, findings kept"}
        </span>
        <span className="block">{d.text}</span>
      </p>
      {canRead && (
        <div className="flex flex-wrap items-end gap-2">
          {d.pages > 1 && (
            <label className="space-y-1">
              <span className="block font-medium">Pages to read</span>
              <input className={`${inputClass} max-w-52`} value={pages} onChange={(e) => setPages(e.target.value)} placeholder={d.pages > MAX_READ_PAGES ? "e.g. 1-12, 40-60" : "All pages"} />
            </label>
          )}
          <button type="button" className={d.state === "unread" ? buttonClass.primary : buttonClass.secondary} disabled={pending || !available} onClick={() => run(() => readDocumentAction(siteId, d.id, pages))}>
            {pending ? "Working…" : d.state === "unread" ? "Read with Claude" : "Read again"}
          </button>
          <p className="basis-full text-olive/75">
            {available
              ? `Uses this month's research budget: ${d.kind === "byda" ? "an estimated A$0.20–0.40 a file. Plan pages are also read as sharper images" : "an estimated A$1 or less for a certificate, A$2–3 for a contract"}. Leave out pages with personal details you don't need read.`
              : "Reading documents isn't set up on this server."}
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {d.runId && (d.state === "review" || d.state === "done") && (
          <Link href={documentHref(siteId, d.runId)} className={d.state === "review" ? buttonClass.primary : buttonClass.quiet}>
            {d.state === "review" && editable ? "Review findings" : "See findings"}
          </Link>
        )}
        {opens && d.file && (
          <>
            {link ? (
              <a href={link} target="_blank" rel="noopener noreferrer" className={buttonClass.secondary}>
                Open file (new tab)
              </a>
            ) : (
              <button
                type="button"
                className={buttonClass.quiet}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const r = await openDocumentAction(siteId, d.id);
                    if (r.ok) setLink(r.url);
                    return r;
                  })
                }
              >
                Get file link
              </button>
            )}
            {!editable ? null : sure ? (
              <>
                <button type="button" className={buttonClass.danger} disabled={pending} onClick={() => run(() => deleteDocumentAction(siteId, d.id))}>
                  Delete for good
                </button>
                <button type="button" className={buttonClass.quiet} onClick={() => setSure(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className={buttonClass.quiet} disabled={pending || d.state === "reading"} onClick={() => setSure(true)}>
                {d.runId ? "Delete file, keep findings" : "Delete file"}
              </button>
            )}
          </>
        )}
      </div>
      {link && <p className="text-olive/75">The link works for 60 seconds. Getting one is recorded in the audit log.</p>}
      {error && <Notice tone="error">{error}</Notice>}
    </li>
  );
}

function Upload({ siteId, kinds, idSuffix, multiple = false }: { siteId: string; kinds: DocumentKind[]; idSuffix?: string; multiple?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<DocumentKind>(kinds[0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const id = `upload-${idSuffix ?? kinds[0]}`;

  const send = async (file: File): Promise<string | null> => {
    const problem = uploadProblem(file.type, file.size);
    if (problem) return problem;
    const start = await startUploadAction(siteId, { kind, mime: file.type, size: file.size });
    if (!start.ok) return start.error;
    const put = await fetch(start.url, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
    // The server looks either way: a failed upload is cleared there.
    const end = await finishUploadAction(siteId, start.documentId);
    return end.ok ? null : put?.ok ? end.error : "The upload didn't finish. Try again.";
  };

  // One file failing doesn't stop the rest. The person picked them, so their names can be shown here; they're never sent or kept.
  const choose = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setMessage(null);
    const failed: string[] = [];
    for (const file of files) {
      const error = await send(file).catch(() => "The upload didn't finish. Try again.");
      if (error) failed.push(files.length > 1 ? `${file.name}: ${error}` : error);
    }
    if (input.current) input.current.value = "";
    setBusy(false);
    const sent = files.length - failed.length;
    const done = files.length > 1 ? `${sent} of ${files.length} uploaded.` : "Uploaded.";
    setMessage(failed.length ? { tone: "error", text: [...(files.length > 1 ? [done] : []), ...failed].join(" ") } : { tone: "success", text: `${done} Nothing has been read yet.` });
    router.refresh();
  };

  return (
    <div className="space-y-2 border-t border-olive/10 pt-3">
      <div className="flex flex-wrap items-end gap-2">
        {kinds.length > 1 && (
          <label className="space-y-1 text-sm">
            <span className="block font-medium">What is it?</span>
            <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)} disabled={busy}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label htmlFor={id} className="space-y-1 text-sm">
          <span className="block font-medium">{multiple ? "Upload the PDFs (up to 20 MB each) or PNG/JPGs (up to 7 MB each), all at once" : "Upload a PDF (up to 20 MB) or PNG/JPG (up to 7 MB)"}</span>
          <input
            ref={input}
            id={id}
            type="file"
            multiple={multiple}
            accept="application/pdf,image/png,image/jpeg"
            disabled={busy}
            className="min-h-11 max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-2 file:border-olive file:bg-transparent file:px-4 file:font-medium"
            onChange={(e) => void choose([...(e.target.files ?? [])])}
          />
        </label>
      </div>
      {kinds.includes("sewer_diagram") && <p className="text-sm text-olive/75">A deposited plan or sewer diagram is read in more detail as a PNG or JPG than as a page of a PDF.</p>}
      {busy && (
        <p role="status" className="text-sm">
          Uploading…
        </p>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
