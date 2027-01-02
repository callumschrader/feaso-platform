"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Menu } from "@/components/menu";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { GATE_OPEN, REASON_MAX, REASON_MIN, type Gate, type GateItem } from "@/lib/sites/gates";
import { formatUpdated } from "@/lib/sites/labels";
import type { SinceArchived } from "@/lib/sites/list-block";
import { stageHref } from "@/lib/sites/routes";
import { GATE_INTO, nextStage, STAGE_LABELS, STAGE_LINE, stageIndex, type GateKey, type SiteStatus } from "@/lib/sites/stages";
import { moveStageAction, setWaiverAction } from "./actions";
import { LaterItems, useLiveStage, useOpenRow } from "./live-stage";
import { CheckLaterButton } from "./check-later";
import type { SitePageKey } from "./site-chrome";
import type { ArchiveView } from "./site-data";
import { guardLeave, hasUnsaved } from "./unsaved";

type Problem = { error: string; errors?: string[]; reload?: boolean };

type Props = {
  siteId: string;
  token: string;
  status: string;
  /** Editors get the gates and the moves. Viewers see the stage line, with links to the stages already reached. */
  editable: boolean;
  /** The page open now, to mark the stage you're looking at. */
  page: SitePageKey;
  /** Not proceeding: the reason, and the stage to restore to (A3). */
  archive: ArchiveView | null;
};

const PAGE_STAGE: Partial<Record<SitePageKey, SiteStatus>> = { quick: "screening", full: "full", prior: "prior_to_offer" };

/**
 * A move never goes ahead over unsaved changes: the gate is judged on what's
 * saved, so a change waiting to be saved (a Confirmed box unticked, say) would
 * be skipped by the move. Save or discard first.
 */
const UNSAVED: Problem = { error: "Save or discard your changes first. The gate checks what's saved, and these changes aren't yet." };

/** A failed action, in plain words: nothing fails silently. */
function problemOf(error: string, errors?: string[]): Problem {
  const reload = /reload/i.test(error);
  return { error, errors, reload };
}

const UNREACHABLE: Problem = { error: "Couldn't reach the server, so nothing changed. Check your connection and try again." };

/**
 * The stage tracker (Package A2): the one navigation between stages.
 *
 *   Stages already reached (and the current one) open their page.
 *   The next stage is the move forward: one click when every gate item is done
 *   or waived; otherwise it opens the gate showing what blocks it.
 *   Later stages wait. "Change stage" moves back, or to Not proceeding (with a
 *   reason). An archived site is restored to the stage it came from, and what
 *   came up meanwhile is listed.
 *
 * The server checks everything again (`moveStage`, `setWaiver`).
 */
export function StageTracker({ siteId, token, status, editable, page, archive }: Props) {
  const router = useRouter();
  // The same figures as the rail, the step lists and the overview; with unsaved changes, the preview's.
  const live = useLiveStage();
  const gates: Record<GateKey, Gate> | null = editable && live ? live.gates : null;
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [gateOpen, setGateOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // What came up while the site was archived, after restoring it.
  const [since, setSince] = useState<SinceArchived | null>(null);
  // The stage just moved to, shown at once while the page reloads.
  const [moved, setMoved] = useState<{ from: string; to: SiteStatus } | null>(null);
  const shown = moved && moved.from === status ? moved.to : status;
  const current = stageIndex(shown);
  const closed = shown === "not_proceeding";
  // An archived site keeps the stages it had reached open to read (the quick screen at least).
  const reachedTo = closed ? Math.max(stageIndex(archive?.from ?? ""), 0) : current;
  const next = nextStage(shown);
  const gateKey = next ? GATE_INTO[next] : undefined;
  const gate = gateKey && gates ? gates[gateKey] : null;
  const viewing = PAGE_STAGE[page];

  // "#gate" (the overview's unlock line, the last step's "Review the gate") opens the gate.
  useEffect(() => {
    const sync = () => {
      if (window.location.hash === "#gate") setGateOpen(true);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const move = (to: SiteStatus, reason: string | null = null) => {
    if (hasUnsaved()) {
      setProblem(UNSAVED);
      return;
    }
    // Not proceeding asks for its reason first.
    if (to === "not_proceeding" && reason === null) {
      setProblem(null);
      setGateOpen(false);
      setArchiving(true);
      return;
    }
    setProblem(null);
    setSince(null);
    startTransition(async () => {
      let r;
      try {
        r = await moveStageAction(siteId, token, to, reason);
      } catch {
        setProblem(UNREACHABLE);
        return;
      }
      if (!r.ok) {
        // Something changed since the page loaded: reload the gate and show what blocks the move now.
        if (r.error === GATE_OPEN) {
          setGateOpen(true);
          router.refresh();
        }
        setProblem(problemOf(r.error, r.errors));
        return;
      }
      setGateOpen(false);
      setArchiving(false);
      setSince(r.since ?? null);
      setMoved({ from: status, to });
      // From a stage's page, open the new stage's page (the mode follows the stage); elsewhere stay put.
      // After restoring, stay put too: the list of what came up is here.
      const href = viewing && to !== viewing && !closed ? stageHref(siteId, to) : null;
      if (href) router.push(href);
      else router.refresh();
    });
  };

  /** The move forward: straight through when nothing blocks, else the gate. The server judges it again either way. */
  const forward = () => {
    if (!next) return;
    if (hasUnsaved()) {
      setProblem(UNSAVED);
      setGateOpen(!!gate && gate.open > 0);
      return;
    }
    if (!gate || gate.open === 0) move(next);
    else {
      setProblem(null);
      setGateOpen(true);
    }
  };

  return (
    <section id="stage" aria-label="Stage" className="scroll-mt-4 space-y-2 rounded-xl bg-white/50 px-3 py-2" data-testid="stage-tracker" data-stage={shown}>
      <nav aria-label="Stages" className="sm:flex sm:items-center sm:gap-2">
        <span className="text-xs font-bold tracking-wide text-olive/70 uppercase">Stage</span>
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
          {STAGE_LINE.map((s, i) => {
            const here = s === shown;
            // A stage never reached never opens.
            const reached = i <= reachedTo;
            const href = stageHref(siteId, s);
            const look = here ? "bg-olive font-semibold text-cream" : reached ? "font-medium hover:bg-olive/10" : "text-olive/60";
            const ring = viewing === s ? " ring-2 ring-tan" : "";
            const label = (
              <>
                {reached && !here && <span aria-hidden>✓&nbsp;</span>}
                {STAGE_LABELS[s]}
              </>
            );
            const chip = `inline-flex min-h-11 items-center rounded-full px-3${ring}`;
            return (
              <li key={s} className="flex items-center gap-1" data-stage-item={s} data-step-state={here ? "current" : reached ? "done" : "todo"}>
                {i > 0 && (
                  <span aria-hidden className="text-olive/40">
                    ›
                  </span>
                )}
                {reached && href ? (
                  <Link href={href} onClick={guardLeave} aria-current={viewing === s ? "page" : here ? "step" : undefined} className={`${chip} ${look}`} title={`Open ${STAGE_LABELS[s]}`}>
                    {label}
                  </Link>
                ) : gates && s === next ? (
                  <button type="button" className={`${chip} border-2 border-dashed border-olive/40 hover:bg-olive/5 disabled:opacity-60`} disabled={pending} onClick={forward} title={`Move to ${STAGE_LABELS[s]}`}>
                    {STAGE_LABELS[s]}
                  </button>
                ) : (
                  <span aria-current={here ? "step" : undefined} className={`${chip} ${look}`}>
                    {label}
                  </span>
                )}
              </li>
            );
          })}
          {closed && (
            <li className="ml-2 inline-flex min-h-11 items-center rounded-full border-2 border-[#8f3a25] px-3 font-semibold text-[#8f3a25]" aria-current="step">
              Not proceeding
            </li>
          )}
        </ol>
      </nav>

      {gates && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {next && (
            <>
              {gate && (
                <span className="text-sm" data-testid="gate-count">
                  {gate.open === 0 ? `Ready for ${STAGE_LABELS[next]}` : `${gate.open} to unlock ${STAGE_LABELS[next]}`}
                  {live?.unsaved && <span className="text-olive/70"> (with your unsaved changes)</span>}
                </span>
              )}
              <button type="button" className={buttonClass.secondary} disabled={pending} onClick={forward} data-testid="move-forward">
                {pending ? "Moving…" : gate && gate.open > 0 ? `Move to ${STAGE_LABELS[next]}…` : `Move to ${STAGE_LABELS[next]}`}
              </button>
            </>
          )}
          {closed && archive?.from && (
            <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => move(archive.from!)} data-testid="restore">
              {pending ? "Restoring…" : `Restore to ${STAGE_LABELS[archive.from]}`}
            </button>
          )}
          <OtherMoves status={shown} from={archive?.from ?? null} pending={pending} onMove={move} />
        </div>
      )}

      {closed && archive && (
        <div className="space-y-1 rounded-md bg-tan/10 px-3 py-2 text-sm" data-testid="archive">
          <p className="break-words">
            <span className="font-semibold">Not proceeding:</span> {archive.reason}
          </p>
          {(archive.by || archive.at) && <p className="text-olive/75">{[archive.by, archive.at && formatUpdated(archive.at)].filter(Boolean).join(", ")}</p>}
          {archive.since && <Since since={archive.since} />}
        </div>
      )}

      {!closed && since && (
        <Notice tone="info">
          <Since since={since} />
          <button type="button" className={buttonClass.quiet} onClick={() => setSince(null)}>
            Dismiss
          </button>
        </Notice>
      )}

      {archiving && !closed && (
        <ArchiveForm
          pending={pending}
          onCancel={() => {
            setArchiving(false);
            setProblem(null);
          }}
          onSave={(reason) => move("not_proceeding", reason)}
        />
      )}

      {/* The gate panel shows it instead, when there is one (an archived site has none). */}
      {problem && !(gateOpen && gate) && <ProblemNotice problem={problem} />}

      {gates && gate && next && gateOpen && (
        <GatePanel
          siteId={siteId}
          token={token}
          gate={gate}
          next={next}
          pending={pending}
          problem={problem}
          startTransition={startTransition}
          onProblem={setProblem}
          onMove={() => move(next)}
          onClose={() => {
            setGateOpen(false);
            setProblem(null);
          }}
        />
      )}
    </section>
  );
}

/** To resolve items, and changes to the figures, that came up while the site was archived. */
function Since({ since }: { since: SinceArchived }) {
  return (
    <div className="space-y-1" data-testid="since-archived">
      <p className="font-medium">Since this site was archived:</p>
      <ul>
        {since.changes.map((c) => (
          <li key={c}>{c}</li>
        ))}
        {since.items.map((i) => (
          <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
            <span className="min-w-0 break-words">{i.short}</span>
            <GoTo href={i.href} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ArchiveForm({ pending, onSave, onCancel }: { pending: boolean; onSave: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-2 rounded-md border-2 border-tan bg-white/70 p-3 text-sm"
      data-testid="archive-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(reason);
      }}
    >
      <label className="block space-y-1">
        <span>Why is this site not proceeding? (required)</span>
        <textarea className={`${inputClass} min-h-20 py-2`} value={reason} minLength={REASON_MIN} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} required autoFocus />
      </label>
      <p className="text-olive/75">It leaves the Sites list&apos;s active view. Its data is kept, and you can restore it.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Saving…" : "Set to Not proceeding"}
        </button>
        <button type="button" className={buttonClass.quiet} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ProblemNotice({ problem }: { problem: Problem }) {
  return (
    <Notice tone="error">
      <p className="font-medium" data-testid="stage-problem">
        {problem.error}
      </p>
      {problem.errors && problem.errors.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {problem.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {problem.reload && (
        <button type="button" className={buttonClass.quiet} onClick={() => window.location.reload()}>
          Reload
        </button>
      )}
    </Notice>
  );
}

/** Back to an earlier stage, Not proceeding, or (when not proceeding) reopen at another stage than the one Restore offers. */
function OtherMoves({ status, from, pending, onMove }: { status: string; from: SiteStatus | null; pending: boolean; onMove: (to: SiteStatus) => void }) {
  const current = stageIndex(status);
  const targets: [SiteStatus, string][] =
    status === "not_proceeding"
      ? STAGE_LINE.filter((s) => s !== from).map((s) => [s, `Reopen at ${STAGE_LABELS[s]}`])
      : [...STAGE_LINE.slice(0, Math.max(current, 0)).map((s): [SiteStatus, string] => [s, `Move back to ${STAGE_LABELS[s]}`]), ["not_proceeding", "Not proceeding"]];
  return (
    <Menu summaryClassName={buttonClass.quiet} label="Change stage ▾" testId="change-stage">
      <ul className="absolute z-20 mt-1 min-w-56 rounded-lg border-2 border-olive/15 bg-cream p-1 shadow-lg">
        {targets.map(([s, label]) => (
          <li key={s}>
            <button type="button" className="flex min-h-11 w-full items-center rounded-md px-3 text-left hover:bg-olive/5 disabled:opacity-60" disabled={pending} onClick={() => onMove(s)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
    </Menu>
  );
}

const STATE_WORD: Record<GateItem["state"], string> = { done: "Done", open: "Blocking", waived: "Waived", info: "Information" };
const STATE_STYLE: Record<GateItem["state"], string> = {
  done: "border-olive/40 text-olive",
  open: "border-[#8f3a25] font-semibold text-[#8f3a25]",
  waived: "border-[#7a4a0e] text-[#7a4a0e]",
  info: "border-olive/40 text-olive/75",
};

/**
 * The gate, opened only when something blocks the move (or from "#gate"):
 * what blocks it first, each in plain words with "Go to it" and, where
 * allowed, "Waive…"; what's done or waived folded underneath.
 */
function GatePanel({
  siteId,
  token,
  gate,
  next,
  pending,
  problem,
  startTransition,
  onProblem,
  onMove,
  onClose,
}: {
  siteId: string;
  token: string;
  gate: Gate;
  next: SiteStatus;
  pending: boolean;
  problem: Problem | null;
  startTransition: (fn: () => Promise<void>) => void;
  onProblem: (p: Problem | null) => void;
  onMove: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [waiving, setWaiving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const blocking = gate.items.filter((i) => i.state === "open");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const settled = gate.items.filter((i) => i.state === "done" || i.state === "waived");
  const info = gate.items.filter((i) => i.state === "info");
  const save = (item: string, value: string | null) =>
    startTransition(async () => {
      onProblem(null);
      let r;
      try {
        r = await setWaiverAction(siteId, token, item, value);
      } catch {
        onProblem(UNREACHABLE);
        return;
      }
      if (!r.ok) return onProblem(problemOf(r.error, r.errors));
      setWaiving(null);
      setReason("");
      router.refresh();
    });
  return (
    <div id="gate" role="dialog" aria-labelledby="gate-title" className="space-y-3 rounded-lg border-2 border-olive/15 bg-cream p-3" data-testid="gate" data-gate={gate.key} data-open={gate.open}>
      <div className="flex items-start justify-between gap-2">
        <h2 id="gate-title" className="font-semibold">
          {blocking.length ? `What's blocking the move to ${STAGE_LABELS[next]}` : `Ready to move to ${STAGE_LABELS[next]}`}
        </h2>
        <button type="button" className={buttonClass.quiet} onClick={onClose}>
          Close
        </button>
      </div>
      {problem && <ProblemNotice problem={problem.error === GATE_OPEN ? { error: "Something changed since the page loaded. These items block the move now:" } : problem} />}
      {blocking.length > 0 && (
        <ul className="divide-y divide-olive/10" data-testid="gate-blocking">
          {blocking.map((i) => (
            <Item key={i.id} i={i} pending={pending} waiving={waiving} reason={reason} setReason={setReason} setWaiving={setWaiving} save={save} />
          ))}
        </ul>
      )}
      {info.length > 0 && (
        <ul className="divide-y divide-olive/10" data-testid="gate-info">
          {info.map((i) => (
            <Item key={i.id} i={i} pending={pending} waiving={waiving} reason={reason} setReason={setReason} setWaiving={setWaiving} save={save} />
          ))}
        </ul>
      )}
      <LaterItems items={gate.later} />
      {settled.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">Done or waived ({settled.length})</summary>
          <ul className="divide-y divide-olive/10">
            {settled.map((i) => (
              <Item key={i.id} i={i} pending={pending} waiving={waiving} reason={reason} setReason={setReason} setWaiving={setWaiving} save={save} />
            ))}
          </ul>
        </details>
      )}
      <button type="button" className={buttonClass.primary} disabled={pending || gate.open > 0} onClick={onMove}>
        {pending ? "Moving…" : `Move to ${STAGE_LABELS[next]}`}
      </button>
      {gate.open > 0 && <p className="text-sm text-olive/75">Do or waive {gate.open === 1 ? "the item" : `the ${gate.open} items`} above first.</p>}
    </div>
  );
}

/** Goes to the row and opens it, as the step lists and the overview do. */
function GoTo({ href }: { href: string }) {
  const open = useOpenRow();
  return (
    <a
      href={href}
      className={`${buttonClass.quiet} shrink-0`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        open(href);
      }}
    >
      Go to it ›
    </a>
  );
}

function Item({
  i,
  pending,
  waiving,
  reason,
  setReason,
  setWaiving,
  save,
}: {
  i: GateItem;
  pending: boolean;
  waiving: string | null;
  reason: string;
  setReason: (r: string) => void;
  setWaiving: (id: string | null) => void;
  save: (item: string, value: string | null) => void;
}) {
  return (
    <li className="space-y-1 py-2 text-sm" data-item={i.id} data-state={i.state}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded border px-1.5 text-xs ${STATE_STYLE[i.state]}`}>{STATE_WORD[i.state]}</span>
        <span className="font-medium">{i.label}</span>
        {i.state === "info" && <span className="text-xs text-olive/70">(doesn&apos;t block the move)</span>}
        {!i.waivable && i.state === "open" && <span className="text-xs text-olive/70">(can&apos;t be waived)</span>}
      </div>
      {i.items.length > 0 ? (
        <ul className="space-y-0.5" data-testid="gate-item-rows">
          {i.items.map((r) => (
            <li key={r.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3" data-row-item={r.id}>
              <span className="min-w-0 break-words text-olive/85">{r.short}</span>
              <span className="ml-auto flex flex-wrap items-center justify-end gap-x-1">
                <CheckLaterButton item={r} />
                <GoTo href={r.href} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="break-words text-olive/80">{i.detail}</p>
      )}
      {/* A No-go says why a ticked condition isn't enough (C3). */}
      {i.id === "offer.verdict" && i.items.length > 0 && <p className="break-words text-olive/80">{i.detail}</p>}
      {i.waiver && (
        <p className="rounded-md bg-tan/10 px-2 py-1">
          Waived: {i.waiver.reason}
          {i.waiver.at && <span className="text-olive/70"> ({new Date(i.waiver.at).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })})</span>}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {i.href && i.state === "open" && i.items.length === 0 && <GoTo href={i.href} />}
        {i.state === "open" && i.waivable && waiving !== i.id && (
          <button
            type="button"
            className={buttonClass.quiet}
            disabled={pending || !!i.waiveBlocked}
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
  );
}
