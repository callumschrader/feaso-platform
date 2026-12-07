"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Note, Section } from "@/components/feaso/bits";
import { buttonClass, Notice } from "@/components/ui";
import type { PlanningView } from "@/lib/sites/planning-view";
import type { Proposal } from "@/lib/sites/proposals";
import { decidePlanningAction, lookUpPlanningAction } from "./actions";

/**
 * Planning lookup (Phase 5a): the latest run's findings, the values it filled
 * in (unconfirmed) and the differences waiting for a decision. Editors can
 * run it again and Accept or Reject each difference; Analysts reading someone
 * else's shared site see it read-only. Viewers never get this panel.
 */

type Props = {
  siteId: string;
  token: string;
  view: PlanningView | null;
  editable: boolean;
  hasAddress: boolean;
};

const STATUS_TEXT: Record<PlanningView["status"], string> = {
  ok: "Every layer was read.",
  partial: "Some layers couldn't be read; try again later for those.",
  failed: "The lookup didn't find the site.",
  running: "Still running.",
};

const LAYER_STATUS: Record<string, string> = { found: "Mapped here", "not found": "Not mapped here", failed: "Couldn't check" };

function dateText(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" });
}

function SourceLink({ p }: { p: Pick<Proposal, "source" | "sourceUrl"> }) {
  return p.sourceUrl ? (
    <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
      {p.source}
    </a>
  ) : (
    <>{p.source}</>
  );
}

export function PlanningPanel({ siteId, token, view, editable, hasAddress }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(null);
  const [busyField, setBusyField] = useState<string | null>(null);

  const lookUp = () => {
    setMessage(null);
    startTransition(async () => {
      const r = await lookUpPlanningAction(siteId);
      if (!r.ok) setMessage({ tone: "error", text: r.error });
      else {
        const parts = [`${r.filled} value${r.filled === 1 ? "" : "s"} filled in (unconfirmed)`, `${r.pending} difference${r.pending === 1 ? "" : "s"} to review`];
        setMessage({ tone: r.status === "failed" ? "error" : "success", text: r.message ?? `Lookup finished: ${parts.join(", ")}.` });
      }
      router.refresh();
    });
  };

  const decide = (field: string, decision: "accept" | "reject") => {
    if (!view) return;
    setMessage(null);
    setBusyField(field);
    startTransition(async () => {
      const r = await decidePlanningAction(siteId, token, view.runId, field, decision);
      setBusyField(null);
      if (!r.ok) setMessage({ tone: "error", text: r.error });
      router.refresh();
    });
  };

  return (
    <Section
      title="Planning lookup"
      intro="Reads the NSW Planning Portal and the NSW cadastre at the site's address (free). What it fills in is marked Unconfirmed until you tick Confirmed on Site & planning. It never changes a value already there: differences wait below for you to accept or reject."
    >
      <div data-testid="planning-panel" className="space-y-4">
        {editable && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonClass.secondary} onClick={lookUp} disabled={pending || !hasAddress}>
              {pending && !busyField ? "Looking up… (about 20 seconds)" : view ? "Look up planning again" : "Look up planning"}
            </button>
            {!hasAddress && <Note>Add the site&apos;s address on Site &amp; planning first.</Note>}
          </div>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}

        {!view ? (
          <Note>No planning lookup on this site yet.</Note>
        ) : (
          <>
            <p className="text-sm">
              Checked {dateText(view.checkedAt)}
              {view.matchedAddress && <> for {view.matchedAddress}</>}. {STATUS_TEXT[view.status]}
            </p>
            {view.error && (
              <Notice tone="error">
                <p>{view.error}</p>
                {view.candidates.length > 0 && <p className="mt-1">Did you mean: {view.candidates.join("; ")}? Correct the address on Site &amp; planning and look up again.</p>}
              </Notice>
            )}

            {view.pending.length > 0 && (
              <div className="space-y-2" data-testid="planning-differences">
                <h3 className="font-semibold">Differences to review</h3>
                <ul className="space-y-2">
                  {view.pending.map((p) => (
                    <li key={p.field} className="space-y-2 rounded-lg border-2 border-tan/40 bg-white/60 p-3 text-sm">
                      <p className="font-medium">{p.label}</p>
                      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
                        <dt className="text-olive/70">On the site</dt>
                        <dd>{p.current || "—"}</dd>
                        <dt className="text-olive/70">Lookup found</dt>
                        <dd className="font-medium">{p.display}</dd>
                        <dt className="text-olive/70">Source</dt>
                        <dd>
                          <SourceLink p={p} />
                        </dd>
                      </dl>
                      {p.note && <p className="text-olive/80">{p.note}</p>}
                      {editable && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => decide(p.field, "accept")}>
                            {busyField === p.field ? "Saving…" : "Accept (unconfirmed)"}
                          </button>
                          <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => decide(p.field, "reject")}>
                            Reject
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {view.filled.length > 0 && (
              <div className="space-y-1">
                <h3 className="font-semibold">Filled in (unconfirmed)</h3>
                <ul className="space-y-1 text-sm">
                  {view.filled.map((p) => (
                    <li key={p.field}>
                      <span className="font-medium">{p.label}:</span> {p.display} <span className="text-olive/70">· <SourceLink p={p} /></span>
                      {p.note && <span className="block text-olive/70">{p.note}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {view.gaps.length > 0 && (
              <div className="space-y-1">
                <h3 className="font-semibold">Not on the map, so check these yourself</h3>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {view.gaps.map((g, i) => (
                    <li key={i}>
                      <span className="font-medium">{g.label}:</span> {g.note}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(view.lmr || view.notes.length > 0) && (
              <div className="space-y-1 text-sm">
                <h3 className="font-semibold">Also worth knowing</h3>
                {view.notes.map((n) => (
                  <p key={n}>{n}</p>
                ))}
                {view.lmr && <p>Low and mid-rise housing: {view.lmr}</p>}
              </div>
            )}

            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer py-2 font-medium">Layers checked ({view.layers.length})</summary>
              <ul className="space-y-1 pb-2">
                {view.layers.map((l) => (
                  <li key={l.label} className="flex flex-wrap justify-between gap-2 border-b border-olive/10 py-1">
                    <span>{l.url ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{l.label}</a> : l.label}</span>
                    <span className={l.status === "failed" ? "font-medium text-[#8f3a25]" : "text-olive/80"}>{LAYER_STATUS[l.status] ?? l.status}</span>
                  </li>
                ))}
              </ul>
            </details>

            {view.decided.length > 0 && (
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-medium">Decided differences ({view.decided.length})</summary>
                <ul className="space-y-1 pb-2">
                  {view.decided.map((p) => (
                    <li key={p.field}>
                      {p.label}: {p.display} — {p.outcome === "accepted" ? "accepted" : "rejected"}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {view.same.length > 0 && <Note>{view.same.length} value{view.same.length === 1 ? "" : "s"} already matched the lookup.</Note>}
            <p className="text-xs text-olive/60">{view.attribution.join(" ")}</p>
          </>
        )}
      </div>
    </Section>
  );
}
