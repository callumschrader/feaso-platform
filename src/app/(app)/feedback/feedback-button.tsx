"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { browserOf, IMPORTANCE_LABELS, IMPORTANCES, MAX_SCREENSHOT_BYTES, MAX_TEXT, pageOf, screenOf, screenshotProblem, stepOf, TYPE_LABELS, TYPES, type FeedbackType, type Importance } from "@/lib/feedback/feedback";
import { isRead, onRead, repliesCounted } from "@/lib/feedback/seen";
import { finishScreenshotAction, sendFeedbackAction, startScreenshotAction } from "./actions";

/** The longest side a screenshot is kept at. */
const MAX_SIDE = 3840;
const CHECK_EVERY_MS = 60_000;

/**
 * Redraws the image, which leaves behind anything hidden in the file (a phone
 * photo's location, say). A PNG that comes out too big becomes a JPG.
 */
async function redraw(file: File): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // A see-through PNG turned into a JPG would go black.
  const draw = (white: boolean) => {
    if (white) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  };
  const out = (mime: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, mime, 0.9));
  draw(file.type === "image/jpeg");
  const same = await out(file.type);
  if (same && same.size <= MAX_SCREENSHOT_BYTES) return same;
  draw(true);
  return out("image/jpeg");
}

type Captured = { page: string; step: string; browser: string; screen: string };
type Sent = { id: string; problem: string | null };

/**
 * The Feedback button and its form, on every signed-in page. The form is a
 * dialog over the page, so nothing on the page is lost. The text is saved
 * first, then the screenshot.
 */
export function FeedbackButton({ version, unread: initial, className, compact = false }: { version: string; unread: number; className: string; compact?: boolean }) {
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [type, setType] = useState<FeedbackType | null>(null);
  const [importance, setImportance] = useState<Importance | null>(null);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [counted, setCounted] = useState(initial);
  const unread = useSyncExternalStore(onRead, isRead, () => false) ? 0 : counted;
  const checked = useRef(0);

  // The header stays put between pages, so the badge asks again, once a minute at most.
  useEffect(() => {
    const now = Date.now();
    if (!checked.current) {
      checked.current = now;
      return;
    }
    if (now - checked.current < CHECK_EVERY_MS) return;
    checked.current = now;
    fetch("/feedback/unread")
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { unread?: number } | null) => {
        if (typeof r?.unread !== "number") return;
        setCounted(r.unread);
        repliesCounted();
      })
      .catch(() => {});
  }, [path]);

  const reset = () => {
    setType(null);
    setImportance(null);
    setDescription("");
    setFile(null);
    setError(null);
    setSent(null);
  };
  const open = () => {
    if (sent) reset();
    const page = pageOf(`${window.location.pathname}${window.location.hash}`);
    const now: Captured = {
      page,
      step: stepOf(page),
      browser: browserOf(navigator.userAgent),
      screen: screenOf({ width: window.screen.width, height: window.screen.height, innerWidth: window.innerWidth, innerHeight: window.innerHeight }),
    };
    // The form is only on the page once it's opened, and must be there before the dialog looks for something to focus.
    flushSync(() => setCaptured(now));
    dialog.current?.showModal();
  };
  /** False when they chose to keep writing. */
  const close = (): boolean => {
    if (busy) return false;
    if (!sent && (description.trim() || file) && !window.confirm("Discard this feedback?")) return false;
    reset();
    dialog.current?.close();
    return true;
  };

  const upload = async (id: string, image: File): Promise<string | null> => {
    const clean = await redraw(image);
    if (!clean) return "That image couldn't be opened.";
    const problem = screenshotProblem(clean.type, clean.size);
    if (problem) return problem;
    const start = await startScreenshotAction(id, { mime: clean.type, size: clean.size });
    if (!start.ok) return start.error;
    const put = await fetch(start.url, { method: "PUT", headers: { "content-type": clean.type }, body: clean }).catch(() => null);
    // The server looks either way: a failed upload is cleared there.
    const end = await finishScreenshotAction(id);
    return end.ok ? null : put?.ok ? end.error : "The screenshot didn't upload.";
  };
  const attach = async (id: string, image: File) => {
    setBusy("Uploading screenshot…");
    const problem = await upload(id, image).catch(() => "The screenshot didn't upload.");
    setSent({ id, problem });
    setBusy(null);
  };

  const send = async () => {
    if (!captured || busy) return;
    if (!type) return setError("Choose Bug, Idea or Question.");
    if (!description.trim()) return setError("Describe it in a few words.");
    if (!importance) return setError("Choose how important it is.");
    setError(null);
    setBusy("Sending…");
    const r = await sendFeedbackAction({ type, importance, description, page: captured.page, version, screen: captured.screen }).catch(() => ({ ok: false as const, error: "Couldn't send. Check your connection and try again." }));
    if (!r.ok) {
      setBusy(null);
      return setError(r.error);
    }
    if (file) return attach(r.id, file);
    setSent({ id: r.id, problem: null });
    setBusy(null);
  };

  const badge = unread > 0 && (
    <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-tan px-1.5 text-xs font-semibold text-cream" data-testid="reply-badge">
      {unread}
      <span className="sr-only"> new {unread === 1 ? "reply" : "replies"}</span>
    </span>
  );

  return (
    <>
      <button type="button" onClick={open} className={className} data-testid="feedback-button">
        {compact && (
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 sm:hidden" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M4 5h16v11H9l-5 4z" />
          </svg>
        )}
        <span className={compact ? "sr-only sm:not-sr-only" : undefined}>Feedback</span>
        {badge}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-cream p-0 text-left text-base font-normal text-olive backdrop:bg-olive/50"
        onCancel={(e) => {
          // Escape: ask first if something has been typed. A file picker's own cancel bubbles here too.
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          close();
        }}
        data-testid="feedback-dialog"
      >
        {captured && <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`${uid}-title`} className="text-xl font-semibold">
              Send feedback
            </h2>
            <Link
              href="/feedback"
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
              onClick={(e) => {
                if (!close()) e.preventDefault();
              }}
            >
              My feedback{badge}
            </Link>
          </div>
          {sent ? (
            <div className="space-y-4">
              <Notice tone="success">Sent. Thank you. You&apos;ll find the reply in My feedback.</Notice>
              {sent.problem && (
                <Notice tone="error">
                  <p>Your feedback was saved, but not the screenshot: {sent.problem}</p>
                </Notice>
              )}
              {sent.problem && (
                <div className="space-y-2">
                  <FileInput id={`${uid}-again`} disabled={busy !== null} onFile={setFile} />
                  <button type="button" className={buttonClass.secondary} disabled={busy !== null || !file} onClick={() => file && void attach(sent.id, file)}>
                    {busy ?? "Try the screenshot again"}
                  </button>
                </div>
              )}
              <button type="button" className={buttonClass.primary} onClick={close} disabled={busy !== null}>
                Close
              </button>
            </div>
          ) : (
            <form
              className="space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <Choice name={`${uid}-type`} legend="What is it?" options={TYPES} labels={TYPE_LABELS} value={type} onChange={setType} disabled={busy !== null} />
              <div className="space-y-1">
                <label htmlFor={`${uid}-text`} className="block text-sm font-medium">
                  Description
                </label>
                <textarea
                  id={`${uid}-text`}
                  className={`${inputClass} min-h-28 py-2`}
                  maxLength={MAX_TEXT}
                  required
                  value={description}
                  disabled={busy !== null}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What happened, or what would help?"
                />
              </div>
              <Choice name={`${uid}-importance`} legend="How important is it?" options={IMPORTANCES} labels={IMPORTANCE_LABELS} value={importance} onChange={setImportance} disabled={busy !== null} />
              <div className="space-y-1">
                <FileInput id={`${uid}-file`} disabled={busy !== null} onFile={setFile} />
                <p className="text-sm text-olive/75">It shows whatever is on your screen. Only you and Admins can open it.</p>
              </div>
                <details className="text-sm">
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium">What we&apos;ll send with this</summary>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-white/60 p-3" data-testid="feedback-captured">
                    <Detail label="Page" value={`${captured.step} (${captured.page})`} />
                    <Detail label="Site" value={captured.page.startsWith("/sites/") && !captured.page.startsWith("/sites/new") ? "This site's name and stage" : "None"} />
                    <Detail label="Version" value={version} />
                    <Detail label="Browser" value={captured.browser} />
                    <Detail label="Screen" value={captured.screen} />
                    <Detail label="From" value="Your account" />
                  </dl>
                </details>
              {error && <Notice tone="error">{error}</Notice>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={buttonClass.primary} disabled={busy !== null}>
                  {busy ?? "Send"}
                </button>
                <button type="button" className={buttonClass.secondary} onClick={close} disabled={busy !== null}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>}
      </dialog>
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="font-medium">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </>
  );
}

function FileInput({ id, disabled, onFile }: { id: string; disabled: boolean; onFile: (f: File | null) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        Screenshot (optional, PNG or JPG up to 5 MB)
      </label>
      <input
        id={id}
        type="file"
        accept="image/png,image/jpeg"
        disabled={disabled}
        className="min-h-11 max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-2 file:border-olive file:bg-transparent file:px-4 file:font-medium"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          const bad = f && screenshotProblem(f.type, f.size);
          setProblem(bad || null);
          if (bad) e.target.value = "";
          onFile(bad ? null : f);
        }}
      />
      {problem && (
        <p role="alert" className="text-sm">
          ⚠ {problem}
        </p>
      )}
    </div>
  );
}

function Choice<T extends string>({ name, legend, options, labels, value, onChange, disabled }: { name: string; legend: string; options: readonly T[]; labels: Record<T, string>; value: T | null; onChange: (v: T) => void; disabled: boolean }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border-2 border-olive/25 px-3 has-checked:border-olive has-checked:bg-olive/5">
            <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} className="size-5 accent-olive" />
            {labels[o]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
