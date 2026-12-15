"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { REASON_MAX, type Gate, type GateItem } from "@/lib/sites/gates";
import { fullHref, quickHref } from "@/lib/sites/routes";
import { GATE_INTO, nextStage, modeFor, STAGE_LABELS, STAGE_LINE, stageIndex, type GateKey, type SiteStatus } from "@/lib/sites/stages";
import { moveStageAction, setWaiverAction } from "./actions";

type Problem = { error: string; errors?: string[] };

type Props = {
  siteId: string;
  token: string;
  status: string;
  /** Editors only: the gates and the move buttons. Viewers see the stage line. */
  gates: Record<GateKey, Gate> | null;
};

/** Leaving the editor with unsaved changes asks first (the workspace marks itself). */
function unsavedOk(): boolean {
  if (!document.querySelector("[data-unsaved='true']")) return true;
  return window.confirm("You have unsaved changes. Leave without saving them?");
}

/**
 * The stage tracker (Package A2): Quick screen › Full feasibility › Prior to
 * offer › Offer made › Acquired, on every site page. Moving forward opens the
 * gate: each item Done, Open (with a link to fix it) or Waived with a reason.
 * Moving back, or to Not proceeding, needs no gate. The server checks it all
 * again (`moveStage`, `setWaiver`).
 */
export function StageTracker({ siteId, token, status, gates }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [gateOpen, setGateOpen] = useState(false);
  const current = stageIndex(status);
  const next = nextStage(status);
  const gateKey = next ? GATE_INTO[next] : undefined;
  const gate = gateKey && gates ? gates[gateKey] : null;

  // "#gate" (the last step's "Review the gate") opens the panel.
  useEffect(() => {
    const sync = () => {
      if (window.location.hash === "#gate") setGateOpen(true);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const move = (to: SiteStatus) => {
    if (!unsavedOk()) return;
    setProblem(null);
    startTransition(async () => {
      const r = await moveStageAction(siteId, token, to);
      if (!r.ok) {
        setProblem({ error: r.error, errors: r.errors });
        return;
      }
      setGateOpen(false);
      // The mode follows the stage: open the matching working page when it changes.
      const mode = modeFor(to);
      const path = window.location.pathname;
      if (mode === "full" && path.endsWith("/quick")) router.push(fullHref(siteId));
      else if (mode === "quick" && path.includes("/full")) router.push(quickHref(siteId));
      else router.refresh();
    });
  };

  return (
    <section id="stage" aria-label="Stage" className="scroll-mt-4 space-y-2 rounded-xl bg-white/50 px-3 py-2" data-testid="stage-tracker" data-stage={status}>
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
        {STAGE_LINE.map((s, i) => {
          const here = s === status;
          const done = current >= 0 && i < current;
          return (
            <li key={s} className="flex items-center gap-1" data-step-state={here ? "current" : done ? "done" : "todo"}>
              {i > 0 && (
                <span aria-hidden className="px-0.5 text-olive/40">
                  ›
                </span>
              )}
              <span
                aria-current={here ? "step" : undefined}
                className={`inline-flex min-h-8 items-center rounded-full px-2.5 ${here ? "bg-olive font-semibold text-cream" : done ? "font-medium" : "text-olive/60"}`}
              >
                {done && <span aria-hidden>✓&nbsp;</span>}
                {STAGE_LABELS[s]}
                {done && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          );
        })}
        {status === "not_proceeding" && (
          <li className="ml-2 inline-flex min-h-8 items-center rounded-full border-2 border-[#8f3a25] px-2.5 font-semibold text-[#8f3a25]" aria-current="step">
            Not proceeding
          </li>
        )}
      </ol>

      {gates && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {next && (
            <>
              {gate && (
                <span className="text-sm" data-testid="gate-count">
                  {gate.open === 0 ? `Ready for ${STAGE_LABELS[next]}` : `${gate.open} to unlock ${STAGE_LABELS[next]}`}
                </span>
              )}
              {gate ? (
                <button type="button" className={buttonClass.secondary} aria-expanded={gateOpen} aria-controls="gate" onClick={() => setGateOpen((o) => !o)}>
                  {gateOpen ? "Hide the gate" : `Move to ${STAGE_LABELS[next]}…`}
                </button>
              ) : (
                <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => move(next)}>
                  Move to {STAGE_LABELS[next]}
                </button>
              )}
            </>
          )}
          <OtherMoves status={status} pending={pending} onMove={move} />
        </div>
      )}

      {problem && (
        <Notice tone="error">
          <p className="font-medium">{problem.error}</p>
          {problem.errors && problem.errors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {problem.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      {gates && gate && next && gateOpen && (
        <GatePanel siteId={siteId} token={token} gate={gate} next={next} pending={pending} startTransition={startTransition} onProblem={setProblem} onMove={() => move(next)} />
      )}
    </section>
  );
}

/** Back to an earlier stage, Not proceeding, or (when not proceeding) reopen at a stage. */
function OtherMoves({ status, pending, onMove }: { status: string; pending: boolean; onMove: (to: SiteStatus) => void }) {
  const current = stageIndex(status);
  const targets: [SiteStatus, string][] =
    status === "not_proceeding"
      ? STAGE_LINE.map((s) => [s, `Reopen at ${STAGE_LABELS[s]}`])
      : [...STAGE_LINE.slice(0, Math.max(current, 0)).map((s): [SiteStatus, string] => [s, `Back to ${STAGE_LABELS[s]}`]), ["not_proceeding", "Not proceeding"]];
  return (
    <details className="relative">
      <summary className={`${buttonClass.quiet} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>Change stage ▾</summary>
      <ul className="absolute z-20 mt-1 min-w-56 rounded-lg border-2 border-olive/15 bg-cream p-1 shadow-lg">
        {targets.map(([s, label]) => (
          <li key={s}>
            <button type="button" className="flex min-h-11 w-full items-center rounded-md px-3 text-left hover:bg-olive/5 disabled:opacity-60" disabled={pending} onClick={() => onMove(s)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

const STATE_WORD: Record<GateItem["state"], string> = { done: "Done", open: "Open", waived: "Waived" };
const STATE_STYLE: Record<GateItem["state"], string> = {
  done: "border-olive/40 text-olive",
  open: "border-[#8f3a25] font-semibold text-[#8f3a25]",
  waived: "border-[#7a4a0e] text-[#7a4a0e]",
};

function GatePanel({
  siteId,
  token,
  gate,
  next,
  pending,
  startTransition,
  onProblem,
  onMove,
}: {
  siteId: string;
  token: string;
  gate: Gate;
  next: SiteStatus;
  pending: boolean;
  startTransition: (fn: () => Promise<void>) => void;
  onProblem: (p: Problem | null) => void;
  onMove: () => void;
}) {
  const router = useRouter();
  const [waiving, setWaiving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const save = (item: string, value: string | null) =>
    startTransition(async () => {
      onProblem(null);
      const r = await setWaiverAction(siteId, token, item, value);
      if (!r.ok) return onProblem({ error: r.error, errors: r.errors });
      setWaiving(null);
      setReason("");
      router.refresh();
    });
  return (
    <div id="gate" className="space-y-3 rounded-lg border-2 border-olive/15 bg-cream p-3" data-testid="gate" data-gate={gate.key} data-open={gate.open}>
      <h2 className="font-semibold">{gate.title}</h2>
      <ul className="divide-y divide-olive/10">
        {gate.items.map((i) => (
          <li key={i.id} className="space-y-1 py-2 text-sm" data-item={i.id} data-state={i.state}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded border px-1.5 text-xs ${STATE_STYLE[i.state]}`}>{STATE_WORD[i.state]}</span>
              <span className="font-medium">{i.label}</span>
              {!i.waivable && <span className="text-xs text-olive/70">(can&apos;t be waived)</span>}
            </div>
            <p className="break-words text-olive/80">{i.detail}</p>
            {i.waiver && (
              <p className="rounded-md bg-tan/10 px-2 py-1">
                Waived: {i.waiver.reason}
                {i.waiver.at && <span className="text-olive/70"> ({new Date(i.waiver.at).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })})</span>}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {i.href && i.state !== "done" && (
                <a href={i.href} className={buttonClass.quiet}>
                  Go to it ›
                </a>
              )}
              {i.state === "open" && i.waivable && waiving !== i.id && (
                <button
                  type="button"
                  className={buttonClass.quiet}
                  disabled={pending || !!i.waiveBlocked}
                  title={i.waiveBlocked ?? undefined}
                  onClick={() => {
                    setWaiving(i.id);
                    setReason("");
                  }}
                >
                  Waive…
                </button>
              )}
              {i.state === "waived" && (
                <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => save(i.id, null)}>
                  Withdraw waiver
                </button>
              )}
            </div>
            {i.state === "open" && i.waiveBlocked && <p className="text-xs text-olive/70">{i.waiveBlocked}</p>}
            {waiving === i.id && (
              <form
                className="space-y-2 rounded-md border-2 border-tan bg-white/70 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  save(i.id, reason);
                }}
              >
                <label className="block space-y-1">
                  <span>{i.id === "full.sales" ? "Why the price override stands in for confirmed sales (required)" : "Why this can be waived (required)"}</span>
                  <textarea className={`${inputClass} min-h-20 py-2`} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} required />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={buttonClass.primary} disabled={pending}>
                    Record waiver
                  </button>
                  <button type="button" className={buttonClass.quiet} onClick={() => setWaiving(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={buttonClass.primary} disabled={pending || gate.open > 0} onClick={onMove}>
        {pending ? "Moving…" : `Move to ${STAGE_LABELS[next]}`}
      </button>
      {gate.open > 0 && <p className="text-sm text-olive/75">Do or waive the open items first.</p>}
    </div>
  );
}
