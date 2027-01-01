"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Note, Section } from "@/components/feaso/bits";
import { SpendMessage } from "@/components/spend-notice-message";
import { buttonClass, Notice } from "@/components/ui";
import { SourceLink, SourceLinks } from "@/components/source-link";
import { LINK_MISMATCH } from "@/lib/research/link-match";
import { sourceText } from "@/lib/sites/format";
import { NEAR_MISS_TEXT } from "@/lib/sites/near-misses";
import { fullHref } from "@/lib/sites/routes";
import type { Proposal } from "@/lib/sites/proposals";
import { DOCUMENT_CHECKS } from "@/lib/sites/prior";
import { STAGE_LABELS } from "@/lib/sites/stages";
import type { ResearchRunView } from "@/lib/sites/research-run-view";
import { RESEARCH_COST, type ResearchState } from "@/lib/sites/research-state";
import type { StepState, Steps } from "@/lib/sites/research-steps";
import { decidePlanningAction, researchStatusAction, startResearchAction } from "./actions";
import { dayOf, failedText, RUN_ANCHOR, type SpendView } from "./research-banner";

/**
 * Claude research (Phase 5c-2). Editors start a run; it carries on after the click, and this panel polls its
 * step states every 3 seconds. What it finds reaches the site under the
 * lookup's rules: empty fields filled unconfirmed, differences to accept or
 * reject, sales added unconfirmed and not used in the price. Listing price
 * guides and results are shown here only. No costs or prompts are shown
 * (Admins see those on Spend).
 */

type Props = {
  siteId: string;
  token: string;
  /** The latest run with results, else the latest of any state. */
  view: ResearchRunView | null;
  /** Where research stands, the latest try included (research-state.ts). */
  state: ResearchState;
  /** The Quick screen: research can be run, but it waits for Full feasibility. */
  early: boolean;
  editable: boolean;
  hasAddress: boolean;
  /** The council's own checks before an offer (rule pack), if any. */
  council?: { council: string; checks: { item: string; answeredBy: string }[] } | null;
  /** Claude is configured on this server. */
  available: boolean;
  /** Days since the latest planning lookup, if any. */
  lookupAgeDays: number | null;
  /** What the person's budget allows; null for a reader. */
  spend: SpendView | null;
  /** Research imported from the old tool, shown below. */
  legacy?: ReactNode;
};

const STEP_LABEL: [keyof Steps, string][] = [
  ["planning", "Planning lookup"],
  ["claude", "Planning research (Claude)"],
  ["sales_research", "Sales research (Claude)"],
  ["sales", "Comparable sales"],
];
const PLACE_WORDS: Record<string, string> = { "no match": "not found", "several matches": "more than one match", timeout: "the register didn't answer in time", error: "the register lookup failed" };
const STATE_TEXT: Record<StepState, string> = { waiting: "Waiting", running: "Running…", done: "Done", failed: "Failed", skipped: "Skipped" };
const STATUS_TEXT: Record<ResearchRunView["status"], string> = {
  running: "Running. This takes a few minutes; you can leave the page and come back.",
  ok: "Finished.",
  partial: "Finished, with some gaps: see below.",
  failed: "The run failed.",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" }) : "";


function StepList({ steps }: { steps: Steps }) {
  return (
    <ol className="space-y-1 text-sm" data-testid="research-steps">
      {STEP_LABEL.map(([k, label]) => {
        const st = steps[k];
        // Older runs made one call: no separate sales research, and the call was "Web research".
        if (!st) return null;
        return (
          <li key={k} className="flex flex-wrap gap-2" data-step={k} data-state={st.status}>
            <span className="font-medium">{k === "claude" && !steps.sales_research ? "Web research (Claude)" : label}:</span>
            <span>{STATE_TEXT[st.status]}</span>
            {k === "planning" && steps.planning.reused && <span className="text-olive/70">(reused a lookup from the last 7 days)</span>}
            {k === "sales" && steps.sales.status === "done" && <span className="text-olive/70">({steps.sales.added ?? 0} added, unconfirmed)</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function ResearchRunPanel({ siteId, token, view, state, early, editable, hasAddress, council, available, lookupAgeDays, spend, legacy }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(null);
  const [refresh, setRefresh] = useState(false);
  const [polling, setPolling] = useState<{ runId: string; steps: Steps } | null>(state.running);
  const [busyField, setBusyField] = useState<string | null>(null);

  useEffect(() => {
    if (!polling) return;
    let stop = false;
    const tick = async () => {
      const s = await researchStatusAction(siteId, polling.runId).catch(() => null);
      if (stop) return;
      if (!s) return;
      if (s.finished) {
        setPolling(null);
        setMessage(s.status === "failed" ? { tone: "error", text: s.error ?? "The run failed." } : { tone: "success", text: "Research finished. Review what it found below." });
        router.refresh();
      } else setPolling({ runId: polling.runId, steps: s.steps });
    };
    const id = setInterval(tick, 3000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [polling, siteId, router]);

  const run = () => {
    setMessage(null);
    startTransition(async () => {
      const r = await startResearchAction(siteId, refresh);
      if (!r.ok) setMessage({ tone: "error", text: r.error });
      else {
        setPolling({ runId: r.runId, steps: { planning: { status: "waiting" }, claude: { status: "waiting" }, sales: { status: "waiting" } } });
        router.refresh();
      }
    });
  };

  const decide = (p: Proposal, decision: "accept" | "reject") => {
    if (!view) return;
    setMessage(null);
    setBusyField(p.field);
    startTransition(async () => {
      const r = await decidePlanningAction(siteId, token, view.runId, p.field, decision);
      setBusyField(null);
      if (!r.ok) setMessage({ tone: "error", text: r.error });
      router.refresh();
    });
  };

  const running = !!polling;
  // Earlier results stay while a new run is going, and when it fails.
  const v = view && view.status !== "running" && !(running && view.status === "failed") ? view : null;
  const prominent = state.show === "banner";

  return (
    <Section
      title="Research"
      intro="Claude searches the web for the listing, planning controls, constraints and comparable sales. What it finds is marked Unconfirmed, with its source; it never changes a value already on the site, and new sales aren't used in the price until you confirm them."
    >
      <div id="research" data-testid="research-panel" className="scroll-mt-4 space-y-4">
        <div id={RUN_ANCHOR} className="scroll-mt-4 space-y-4">
        {spend && <SpendMessage message={spend.message} isAdmin={spend.isAdmin} />}
        {editable && (
          <div className={prominent ? "space-y-2 rounded-xl border-2 border-tan bg-tan/20 p-4" : "space-y-2"}>
            {lookupAgeDays !== null && lookupAgeDays < 7 && (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-olive" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} disabled={running} />
                Refresh the planning lookup first (the last one was {lookupAgeDays === 0 ? "today" : `${lookupAgeDays} day${lookupAgeDays === 1 ? "" : "s"} ago`})
              </label>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={`${prominent ? buttonClass.primary : buttonClass.secondary} w-full sm:w-auto`} onClick={run} disabled={pending || running || !hasAddress || !available || !!spend?.blocked} data-testid="run-research">
                {running ? "Researching…" : state.hasResults ? "Run research again" : early ? "Run research early" : "Run research"}
              </button>
              <Note>{RESEARCH_COST}</Note>
            </div>
            {early && !state.hasResults && <Note>Optional for now: it&apos;s needed before {STAGE_LABELS.prior_to_offer}, and most useful once the site is at {STAGE_LABELS.full}.</Note>}
            {state.reasons.length > 0 && !running && <p className="text-sm font-medium">Re-run suggested: {state.reasons.join("; ")}.</p>}
            {!hasAddress && <Note>Add the site&apos;s address on Site &amp; planning first.</Note>}
            {!available && <Note>Claude research isn&apos;t set up on this server.</Note>}
          </div>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {running && polling && (
          <div className="space-y-2" role="status">
            <p className="text-sm">{STATUS_TEXT.running}</p>
            <StepList steps={polling.steps} />
          </div>
        )}
        </div>

        {state.failed && v && v.status !== "failed" && !running && !message && (
          <Notice tone="error">
            {failedText(state.failed)} What&apos;s below is from the run on {dayOf(state.lastAt)}.
          </Notice>
        )}
        {running && v && <Note>What&apos;s below is from the last run. It stays until the new one finishes.</Note>}

        {!view && !running && <Note>No Claude research on this site yet.</Note>}

        {v && (
          <div className="space-y-5" data-testid="research-run" data-status={v.status}>
            <p className="text-sm">
              Researched {when(v.finishedAt ?? v.startedAt)}. {STATUS_TEXT[v.status]}
            </p>
            {v.error && <Notice tone="error">{v.error}</Notice>}
            <StepList steps={v.steps} />
            {v.fallbackModel && <Note>Part of this answer came from the fallback model ({v.fallbackModel}) after the main model declined.</Note>}

            {v.summary && (
              <div className="space-y-1">
                <h3 className="font-semibold">Summary</h3>
                <p className="whitespace-pre-line text-sm leading-relaxed">{v.summary}</p>
              </div>
            )}

            {v.pending.length > 0 && (
              <div id="differences" className="scroll-mt-4 space-y-2" data-testid="research-differences">
                <h3 className="font-semibold">Differences to review</h3>
                <ul className="space-y-2">
                  {v.pending.map((p) => (
                    <li key={p.field} className="space-y-2 rounded-lg border-2 border-tan/40 bg-white/60 p-3 text-sm" data-field={p.field}>
                      <p className="font-medium">{p.label}</p>
                      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
                        <dt className="text-olive/70">On the site</dt>
                        <dd>{p.current || "—"}</dd>
                        <dt className="text-olive/70">Research found</dt>
                        <dd className="font-medium">{p.display}</dd>
                        <dt className="text-olive/70">Source</dt>
                        <dd>
                          {sourceText(p.source, p.sourceUrl)} <SourceLink url={p.sourceUrl} />
                        </dd>
                      </dl>
                      {p.note && <p className="font-medium text-[#8f3a25]">{p.note}</p>}
                      {editable && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => decide(p, "accept")}>
                            {busyField === p.field ? "Saving…" : p.field.startsWith("sale:") ? "Accept" : "Accept (unconfirmed)"}
                          </button>
                          <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => decide(p, "reject")}>
                            Reject
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {v.filled.length > 0 && (
              <div className="space-y-1 text-sm" data-testid="research-filled">
                <h3 className="font-semibold">Filled in (unconfirmed)</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.filled.map((p) => (
                    <li key={p.field}>
                      {p.label}: {p.display} — {sourceText(p.source, p.sourceUrl)} <SourceLink url={p.sourceUrl} />
                    </li>
                  ))}
                </ul>
                <Note>Tick Confirmed on Site &amp; planning once you&apos;ve checked each one.</Note>
              </div>
            )}

            {(v.salesAdded > 0 || v.salesSkipped > 0) && (
              <p className="text-sm" data-testid="research-sales">
                {v.salesAdded} comparable sale{v.salesAdded === 1 ? "" : "s"} added to Sales, unconfirmed and not used in the price
                {v.salesSkipped > 0 && ` (${v.salesSkipped} already on file or repeated, not added)`}. Confirm each against its source before using it.
                {v.salesMerged > 0 && ` Links added to ${v.salesMerged} sale${v.salesMerged === 1 ? "" : "s"} already on file.`}
              </p>
            )}

            {v.listing && (
              <div className="space-y-1 text-sm" data-testid="research-listing">
                <h3 className="font-semibold">The site&apos;s listing</h3>
                <p>
                  {v.listing.status && <span className="capitalize">{v.listing.status}</span>}
                  {v.listing.priceGuide && <> · Price guide {v.listing.priceGuide}</>}
                  {v.listing.salePrice !== null && <> · Sold for ${v.listing.salePrice.toLocaleString("en-AU")}</>}
                  {v.listing.saleDate && <> on {v.listing.saleDate}</>}
                </p>
                {v.listing.description && <p className="text-olive/80">{v.listing.description}</p>}
                <p className="text-xs text-olive/70">
                  For context only: never used as the purchase price.
                </p>
                <SourceLinks urls={v.listing.links} />
              </div>
            )}

            {v.values.length > 0 && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Planning values found</h3>
                <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
                  {v.values.map((x) => (
                    <li key={x.label} className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                      <span className="font-medium">{x.label}</span>
                      <span>
                        {x.value}
                        {x.clause && <span className="text-olive/70"> · {x.clause}</span>}
                        {x.matchesPortal ? (
                          <span className="ml-2 rounded bg-olive/10 px-1.5 py-0.5 text-xs" data-testid="matches-portal">
                            Matches Portal
                          </span>
                        ) : (
                          x.url && <> <SourceLink url={x.url} /></>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                <Note>The Planning Portal lookup is the authority for zoning, FSR, height and subdivision lot size; differences are flagged above.</Note>
              </div>
            )}

            {v.context.length > 0 && (
              <div className="space-y-1 text-sm" data-testid="research-context">
                <h3 className="font-semibold">Other sales, for context only</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.context.map((c, i) => (
                    <li key={i}>
                      {c.address}: ${c.price.toLocaleString("en-AU")}
                      {c.date && <>, {c.date}</>}
                      {c.buildYear !== null && <>, built {c.buildYear}</>}
                      {c.why && <span className="text-olive/70"> ({c.why})</span>}
                      {c.url && <> <SourceLink url={c.url} /></>}
                      {c.linkDropped && <span className="text-olive/70"> (no link: {LINK_MISMATCH})</span>}
                    </li>
                  ))}
                </ul>
                <Note>Established or older stock: not comparables, not added to Sales, never used in the price.</Note>
              </div>
            )}

            {v.nearMisses.length > 0 && (
              <div className="space-y-1 text-sm" data-testid="research-near-misses">
                <h3 className="font-semibold">Near misses ({v.nearMisses.length})</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.nearMisses.map((m, i) => (
                    <li key={i} data-near-miss-sale={m.sale?.saleId}>
                      {m.address}
                      <span className="text-olive/70"> ({NEAR_MISS_TEXT[m.reason]}{m.note && m.note !== NEAR_MISS_TEXT[m.reason] ? `: ${m.note}` : ""})</span>
                      {m.url && <> <SourceLink url={m.url} /></>}
                      {m.linkDropped && <span className="text-olive/70"> (no link: {LINK_MISMATCH})</span>}
                      {m.sale && (
                        <>
                          {" "}
                          <Link className="inline-flex min-h-11 items-center font-medium underline sm:min-h-0" href={fullHref(siteId, "sales", `sale-${m.sale.saleId}`)}>
                            {m.sale.added ? "Added as sale" : "Already in Sales"}
                          </Link>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                {v.nearMisses.some((m) => !m.sale) && <Note>
                  Just outside what a comparable needs, so not added to Sales. {editable ? <Link className="font-medium underline" href={fullHref(siteId, "sales", "near-misses")}>Add one as a sale on the Sales step</Link> : "An editor can add one as a sale on the Sales step"} once you have its price.
                </Note>}
              </div>
            )}

            {v.lmr && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Low and mid-rise housing</h3>
                <p>{v.lmr}</p>
              </div>
            )}

            {v.dcp.length > 0 && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">DCP controls and contributions</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.dcp.map((d, i) => (
                    <li key={i}>
                      {d.control}: {d.value} <SourceLink url={d.url} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {v.constraints.length > 0 && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Constraints</h3>
                <ul className="space-y-1">
                  {v.constraints.map((c) => (
                    <li key={c.item}>
                      <span className="font-medium">{c.item}:</span>{" "}
                      {c.status === "found" ? "Found — needs review" : c.status === "not found" ? (c.from === "lookup" ? "Not found on the maps (confirm via s10.7)" : "Not found by web research (confirm via s10.7)") : "Not checked"}
                      {c.note && <span className="text-olive/80"> · {c.note}</span>} <SourceLink url={c.url} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1 text-sm" data-testid="research-document-checks">
              <h3 className="font-semibold">To check before an offer</h3>
              <ul className="list-disc space-y-1 pl-5">
                {[...(council?.checks ?? []), ...DOCUMENT_CHECKS].map((c) => (
                  <li key={c.item}>
                    {c.item}: {c.answeredBy}.
                  </li>
                ))}
              </ul>
            </div>

            {v.gaps.length > 0 && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Not confirmed, so check these yourself</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.gaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </div>
            )}

            {v.issues.length > 0 && (
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-medium">Left out by the checks ({v.issues.length})</summary>
                <ul className="list-disc space-y-1 pb-2 pl-5">
                  {v.issues.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </details>
            )}

            {(v.queries.length > 0 || v.failedFetches.length > 0 || v.skippedFetches.length > 0 || v.pack || v.placement) && (
              <details className="text-sm" data-testid="research-activity">
                <summary className="min-h-11 cursor-pointer py-2 font-medium">How the research searched</summary>
                <div className="space-y-2 pb-2">
                  {v.placement && (
                    <p>
                      Sales placed on the address register (for distances): {v.placement.placed} of {v.placement.of}.
                      {v.placement.misses.length > 0 && <> Not placed: {v.placement.misses.map((m) => `${m.address} (${PLACE_WORDS[m.why] ?? m.why})`).join("; ")}.</>}
                      {v.placement.approx.length > 0 && <> Measured from {v.placement.approx.map((m) => `the ${m.why === "lot" ? "lot" : "parent lot"} for ${m.address}`).join("; ")} (the address isn&apos;t on the register yet).</>}
                    </p>
                  )}
                  {(
                    [
                      [v.salesQueries.length ? "Planning searches" : "Searches", v.queries],
                      ["Sales searches", v.salesQueries],
                    ] as const
                  ).map(([title, qs]) =>
                    qs.length > 0 ? (
                      <div key={title}>
                        <h4 className="font-medium">
                          {title} ({qs.length})
                        </h4>
                        <ol className="list-decimal space-y-0.5 pl-5">
                          {qs.map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ol>
                      </div>
                    ) : null,
                  )}
                  {v.pack && <p>LEP standards weren&rsquo;t researched: they come from rule pack {v.pack} and the Planning Portal.</p>}
                  {v.suburbs.length > 0 && <p>Suburbs searched for sales, nearest first: {v.suburbs.join(", ")}.</p>}
                  {v.skippedFetches.length > 0 && (
                    <div>
                      <h4 className="font-medium">Skipped ({v.skippedFetches.length})</h4>
                      <p>The research never opens the NSW legislation site or AustLII, because both refuse it.</p>
                      <ul className="space-y-1">
                        {v.skippedFetches.map((url, i) => (
                          <li key={i}>
                            <SourceLink url={url} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {v.failedFetches.length > 0 && (
                    <div>
                      <h4 className="font-medium">Pages it couldn&rsquo;t open ({v.failedFetches.length})</h4>
                      <ul className="space-y-1">
                        {v.failedFetches.map((f, i) => (
                          <li key={i}>
                            <SourceLink url={f.url} /> <span className="text-olive/80">{f.error}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </details>
            )}

            {v.decided.length > 0 && (
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-medium">Decided differences ({v.decided.length})</summary>
                <ul className="space-y-1 pb-2">
                  {v.decided.map((p) => (
                    <li key={p.field}>
                      {p.label}: {p.display} — {p.outcome === "accepted" ? "accepted" : "rejected"}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {v.sources.length > 0 && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Sources</h3>
                <ul className="list-disc space-y-1 pl-5">
                  {v.sources.map((s) => (
                    <li key={s.url}>
                      {s.title && !/^https?:/i.test(s.title) && <span>{s.title} </span>}
                      <SourceLink url={s.url} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {legacy}
      </div>
    </Section>
  );
}
