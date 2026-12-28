"use client";

import { useState } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { checkForUpdatesAction, markCheckedAction, setNextCheckAction } from "../../actions";
import { useAction } from "../../use-action";

/** Runs the paid search, then settles it: one click when nothing newer was found, a reason otherwise. */
export function Recheck({ packId, running, answered, newer, cost, available, next, suggested, tomorrow }: { packId: string; running: boolean; /** A finished search nobody has settled. */ answered: boolean; newer: boolean; cost: string; available: boolean; next: string | null; suggested: string; tomorrow: string }) {
  const a = useAction();
  const [note, setNote] = useState("");
  const [date, setDate] = useState(suggested);
  const [moved, setMoved] = useState(next ?? "");
  const clear = answered && !newer;
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <button type="button" className={answered ? buttonClass.secondary : buttonClass.primary} disabled={a.pending || running || !available} onClick={() => a.run(() => checkForUpdatesAction(packId))}>
          {running ? "Searching…" : answered ? "Check again" : "Check for updates"}
        </button>
        <p className="text-olive/75">{available ? cost : "Claude isn't set up on this server."}</p>
        {running && <p role="status">Claude is searching. This takes a minute or two; you can leave the page.</p>}
      </div>
      <details open={answered || newer} className="rounded-lg border-2 border-olive/10 bg-white/50 px-4" data-testid="mark-checked">
        <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{newer ? "These rules still stand" : "Mark as checked"}</summary>
        <div className="space-y-3 pb-4">
          {!clear && (
            <label className="block space-y-1">
              <span className="block font-medium">{newer ? "Why the newer document doesn't change these rules" : "How you checked"}</span>
              <input className={inputClass} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
          <label className="block space-y-1">
            <span className="block font-medium">Check again on (clear it for no date)</span>
            <input type="date" className={inputClass} value={date} min={tomorrow} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="button" className={buttonClass.primary} disabled={a.pending || running || (!clear && note.trim().length < 3)} onClick={() => a.run(() => markCheckedAction(packId, { next: date || null, note }))}>
            {a.pending ? "Saving…" : "Mark as checked"}
          </button>
        </div>
      </details>
      <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4">
        <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Change the recheck date</summary>
        <div className="space-y-3 pb-4">
          <label className="block space-y-1">
            <span className="block font-medium">Recheck date (clear it for none)</span>
            <input type="date" className={inputClass} value={moved} min={tomorrow} onChange={(e) => setMoved(e.target.value)} />
          </label>
          <button type="button" className={buttonClass.secondary} disabled={a.pending} onClick={() => a.run(() => setNextCheckAction(packId, moved || null))}>
            Save the date
          </button>
        </div>
      </details>
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}
