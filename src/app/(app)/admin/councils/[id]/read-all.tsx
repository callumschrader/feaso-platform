"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { buttonClass, Notice } from "@/components/ui";
import type { AllEstimate } from "@/lib/councils/draft-run";
import type { Progress } from "@/lib/councils/read-plan";
import { agreeAction, continueAction, estimateAllAction } from "../actions";
import { useAction, WRONG } from "../use-action";

const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : one.endsWith("h") ? "es" : "s"}`;
const aud = (n: number) => `A$${n.toFixed(2)}`;

/**
 * One button for the whole draft. The browser starts each batch as a lane
 * frees up, so the page stays open; batches under way finish either way.
 */
export function ReadAll({ draftId, progress, chosen, every, busy, available }: { draftId: string; progress: Progress | null; /** Pages still to read. */ chosen: number; every: number; busy: boolean; available: boolean }) {
  const a = useAction();
  const router = useRouter();
  const [cost, setCost] = useState<AllEstimate | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const starting = useRef(false);
  const left = progress?.left ?? 0;
  const ready = progress?.next.join() ?? "";
  const stopped = progress?.stopped ?? null;

  const go = async (again: boolean) => {
    if (starting.current) return;
    starting.current = true;
    const r = await continueAction(draftId, again).catch(() => WRONG);
    starting.current = false;
    setError(r.ok ? null : r.error);
    if (!r.ok) setOn(false);
    router.refresh();
  };
  useEffect(() => {
    if (!on || !ready || stopped) return;
    const id = setTimeout(() => void go(false), 0);
    return () => clearTimeout(id);
    // `go` only reads the draft's id and the setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ready, stopped]);

  const estimate = (mode: "chosen" | "every") =>
    a.run(async () => {
      setCost(null);
      const r = await estimateAllAction(draftId, mode);
      if (r.ok) setCost(r);
      return r;
    });
  const reading = !!progress && progress.running > 0;
  const unfinished = left > 0 && !cost;
  return (
    <div className="space-y-3 rounded-lg border-2 border-olive/20 bg-white/50 p-4 text-sm" data-testid="read-all">
      <h3 className="text-base font-semibold">Read the documents</h3>
      {progress && (progress.running > 0 || left > 0 || progress.failed > 0) && (
        <p role="status" data-testid="read-progress">
          {progress.done} of {s(progress.total, "batch")} read{progress.running > 0 && `, ${progress.running} being read (a few minutes each)`}
          {left > 0 && `, ${left} to go`}
          {progress.failed > 0 && `, ${progress.failed} failed`}.
          {(on || progress.running > 0) && left > 0 && on && " Keep this page open: if you close it, the ones being read finish and you can carry on later."}
        </p>
      )}
      {unfinished && (!on || stopped) && (
        <button type="button" className={buttonClass.primary} disabled={!available} onClick={() => (setOn(true), setError(null), void go(true))}>
          Continue reading ({s(left, "batch")}, already approved)
        </button>
      )}
      {cost ? (
        <div className="space-y-2" data-testid="total-cost">
          <p>
            <strong>
              About {aud(cost.usualAud)}, at most {aud(cost.mostAud)}
            </strong>{" "}
            for {s(cost.pages, "page")} of {s(cost.documents, "document")}, in {s(cost.batches, "batch")}. It comes from this month&apos;s research budget and never goes over the maximum without asking you again.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} disabled={a.pending || busy} onClick={() => a.run(() => agreeAction(draftId, cost.mostAud), () => (setCost(null), setOn(true), setError(null)))}>
              {a.pending ? "Starting…" : `Read all for up to ${aud(cost.mostAud)}`}
            </button>
            <button type="button" className={buttonClass.quiet} onClick={() => setCost(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        !reading &&
        !unfinished && (
          <>
            {chosen > 0 ? (
              <button type="button" className={buttonClass.primary} disabled={a.pending || busy || !available} onClick={() => estimate("chosen")}>
                {a.pending ? "Working out the cost…" : `Read all: check the cost (${s(chosen, "page")})`}
              </button>
            ) : (
              <p>Every page the app chose has been read.</p>
            )}
            {every > chosen && (
              <details>
                <summary className="min-h-11 cursor-pointer py-2.5">Read every page instead</summary>
                <p>All {s(every, "page")} not read yet, whatever they&apos;re about. It costs more and is rarely needed.</p>
                <button type="button" className={`${buttonClass.secondary} mt-2`} disabled={a.pending || busy || !available} onClick={() => estimate("every")}>
                  {a.pending ? "Working out the cost…" : "Check the cost of every page"}
                </button>
              </details>
            )}
          </>
        )
      )}
      {!available && <p>Claude isn&apos;t set up on this server.</p>}
      {(a.error ?? error ?? stopped) && <Notice tone="error">{a.error ?? error ?? stopped}</Notice>}
    </div>
  );
}
