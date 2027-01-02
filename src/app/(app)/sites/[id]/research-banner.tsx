"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SpendMessage } from "@/components/spend-notice-message";
import { buttonClass, Notice } from "@/components/ui";
import { RESEARCH_COST, type ResearchState } from "@/lib/sites/research-state";
import { researchHref } from "@/lib/sites/routes";
import { researchStatusAction, startResearchAction } from "./actions";
import { guardLeave, hasUnsaved } from "./unsaved";

/**
 * "Run research" on a site's pages (owner, 2 Jan 2027): a banner once the site
 * is at Full feasibility, then one small line. Starting needs everything saved
 * first, because a run changes the site and the form then starts again; it
 * goes on to the Research tab, where the progress shows. A page left open here
 * never reloads itself when a run finishes, for the same reason.
 */

/** The button and the progress, not the whole panel: "Go to it" centres its target, and a panel full of results is long. */
export const RUN_ANCHOR = "run-research";
export const SAVE_FIRST = "Save or discard your changes first. Research changes the site when it starts and when it finishes.";
const UNREACHABLE = "Couldn't reach the server, so research may not have started. Open the Research tab to check before trying again.";

export const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" }) : null);

/** "The last try on 2 Jan 2027 didn't finish: Research budget used." */
export function failedText(failed: NonNullable<ResearchState["failed"]>): string {
  const on = dayOf(failed.at);
  return `The last try${on ? ` on ${on}` : ""} didn't finish${failed.error ? `: ${failed.error.replace(/\.$/, "")}` : ""}.`;
}

/** What the person's budget allows; null while it's being checked. */
export type SpendView = { message: string | null; blocked: boolean; isAdmin: boolean };

type Props = { siteId: string; state: ResearchState; onResearch: boolean; available: boolean; hasAddress: boolean; spend: SpendView | null };

export function ResearchBanner(props: Props) {
  const { siteId, state, onResearch } = props;
  if (state.show === "none") return null;
  // The Research tab has the controls and the progress further down: one line to get there.
  if (onResearch) return <Line siteId={siteId} state={state} onResearch />;
  if (state.running) return <Running siteId={siteId} runId={state.running.runId} canRun={state.canRun} />;
  return state.show === "banner" ? <Banner {...props} /> : <Line siteId={siteId} state={state} />;
}

function Banner({ siteId, state, available, hasAddress, spend }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const run = () => {
    if (hasUnsaved()) return setProblem(SAVE_FIRST);
    setProblem(null);
    startTransition(async () => {
      try {
        const r = await startResearchAction(siteId, false);
        if (r.ok) router.push(researchHref(siteId, RUN_ANCHOR));
        else setProblem(r.error);
      } catch {
        setProblem(UNREACHABLE);
      }
    });
  };
  return (
    <section aria-labelledby="run-research-title" className="space-y-3 rounded-xl border-2 border-tan bg-tan/20 p-4" data-testid="research-banner">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 id="run-research-title" className="text-lg font-semibold">
            Run research
          </h2>
          <p className="text-sm">
            Claude searches the web for comparable sales, the listing, and planning controls and constraints. {RESEARCH_COST}
          </p>
        </div>
        <button type="button" className={`${buttonClass.primary} w-full shrink-0 sm:w-auto`} onClick={run} disabled={pending || !available || !hasAddress || !spend || spend.blocked} data-testid="banner-run">
          {pending ? "Starting…" : "Run research"}
        </button>
      </div>
      {state.failed && <p className="text-sm">{failedText(state.failed)}</p>}
      {!hasAddress && <p className="text-sm">Add the site&apos;s address on Site and planning first.</p>}
      {!available && <p className="text-sm">Claude research isn&apos;t set up on this server.</p>}
      {spend && <SpendMessage message={spend.message} isAdmin={spend.isAdmin} />}
      {problem && <Notice tone="error">{problem}</Notice>}
    </section>
  );
}

const lineClass = "flex flex-wrap items-center gap-x-2 text-sm text-olive/80";
const linkClass = "inline-flex min-h-11 items-center font-medium text-olive underline underline-offset-4";

/** "Research run on 2 Jan 2027 · Re-run". Re-run goes to the button on the Research tab: one stray click never spends money. */
function Line({ siteId, state, onResearch = false }: { siteId: string; state: ResearchState; onResearch?: boolean }) {
  const on = dayOf(state.lastAt);
  const text = state.running
    ? "Research is running"
    : state.hasResults
      ? `${state.imported ? "Researched" : "Research run"}${on ? ` on ${on}` : ""}${state.imported ? " (old tool)" : ""}`
      : state.waived
        ? "Research waived"
        : "Research hasn't been run yet";
  const link = state.running ? (onResearch ? "See progress" : null) : !state.canRun ? null : state.hasResults ? "Re-run" : "Run research";
  return (
    <div className={lineClass} data-testid="research-line">
      <span>{text}</span>
      {link && (
        <>
          <span aria-hidden>·</span>
          <Link href={researchHref(siteId, RUN_ANCHOR)} onClick={guardLeave} className={linkClass}>
            {link}
          </Link>
        </>
      )}
      {state.reasons.length > 0 && <span className="w-full sm:w-auto" data-testid="rerun-reason">{`Suggested: ${state.reasons.join("; ")}.`}</span>}
      {state.failed && !onResearch && <span className="w-full">{failedText(state.failed)}</span>}
    </div>
  );
}

function Running({ siteId, runId, canRun }: { siteId: string; runId: string; canRun: boolean }) {
  const [ended, setEnded] = useState<"ok" | "failed" | null>(null);
  useEffect(() => {
    if (ended) return;
    let stop = false;
    const id = setInterval(async () => {
      const s = await researchStatusAction(siteId, runId).catch(() => null);
      if (!stop && s?.finished) setEnded(s.status === "failed" ? "failed" : "ok");
    }, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [siteId, runId, ended]);
  return (
    <div role="status" className={lineClass} data-testid="research-running">
      <span>{ended === "ok" ? "Research finished" : ended === "failed" ? "The research didn't finish" : "Research is running: it takes a few minutes"}</span>
      <span aria-hidden>·</span>
      <Link href={researchHref(siteId, RUN_ANCHOR)} onClick={guardLeave} className={linkClass}>
        {ended === "ok" ? "See what it found" : ended ? "See why" : "See progress"}
      </Link>
      {canRun && !ended && <span className="w-full">Save any changes here before it finishes: it updates the site, and unsaved changes may have to be entered again.</span>}
    </div>
  );
}
