"use client";

import { useId, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { MAX_TEXT, STATUS_LABELS, STATUSES, type FeedbackStatus } from "@/lib/feedback/feedback";
import { decideAction, removeScreenshotAction } from "../../feedback/actions";

/** The Admin's status and reply. What was typed stays if the save is refused. */
export function Answer({ id, status, reply, seen, screenshot }: { id: string; status: FeedbackStatus; reply: string | null; seen: string; screenshot: boolean }) {
  const uid = useId();
  const [draft, setDraft] = useState({ status, reply: reply ?? "" });
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      const r = await work().catch(() => ({ ok: false as const, error: "Couldn't save. Try again." }));
      setMessage(r.ok ? { tone: "success", text: done } : { tone: "error", text: r.error });
    });
  return (
    <form
      className="space-y-3 border-t-2 border-olive/10 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => decideAction(id, draft, seen), "Saved.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div className="space-y-1">
          <label htmlFor={`${uid}-status`} className="block text-sm font-medium">
            Status
          </label>
          <select id={`${uid}-status`} className={inputClass} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as FeedbackStatus })}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${uid}-reply`} className="block text-sm font-medium">
            Reply (the sender sees it)
          </label>
          <textarea id={`${uid}-reply`} className={`${inputClass} min-h-20 py-2`} maxLength={MAX_TEXT} value={draft.reply} onChange={(e) => setDraft({ ...draft, reply: e.target.value })} />
        </div>
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {screenshot && (
          <button
            type="button"
            className={buttonClass.danger}
            disabled={pending}
            onClick={() => window.confirm("Remove this screenshot? The feedback stays.") && run(() => removeScreenshotAction(id), "Screenshot removed.")}
          >
            Remove screenshot
          </button>
        )}
      </div>
    </form>
  );
}
