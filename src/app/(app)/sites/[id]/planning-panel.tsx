"use client";

import { SourceLink } from "@/components/source-link";
import { sourceText } from "@/lib/sites/format";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Note, Section } from "@/components/feaso/bits";
import { buttonClass, Notice } from "@/components/ui";
import { FINDING_STATE_TEXT, type FindingState } from "@/lib/planning/findings";
import { ON_SITE_TEXT, type FindingRow, type PackView, type PlanningView } from "@/lib/sites/planning-view";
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
  partial: "Some layers didn't load: they show Couldn't check below. Look up again.",
  failed: "The lookup didn't find the site.",
  running: "Still running.",
};

/** Every state is written out; none is shown by colour alone, and a missing value never looks clear. */
const STATE_STYLE: Record<FindingState, string> = {
  found: "border-olive bg-olive/10 text-olive",
  clear: "border-olive/40 bg-white/70 text-olive",
  unmapped: "border-dashed border-[#8f3a25] bg-[#a9472f]/10 text-[#8f3a25]",
  // Solid and filled, unlike every other state: nothing was learned, so it must stand out.
  unread: "border-[#8f3a25] bg-[#8f3a25] text-cream",
};

function StateLabel({ state, text }: { state: FindingState; text?: string }) {
  return (
    <span className={`inline-block rounded-md border-2 px-2 py-0.5 text-sm font-semibold ${STATE_STYLE[state]}`} data-state={state}>
      {state === "unread" && (
        <span aria-hidden="true" className="mr-1">
          ⚠
        </span>
      )}
      {text ?? FINDING_STATE_TEXT[state]}
    </span>
  );
}

function FindingsTable({ title, rows }: { title: string; rows: FindingRow[] }) {
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">{title}</h4>
      <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
        {rows.map((f) => (
          <li key={f.field} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]" data-finding={f.field}>
            <span className="font-medium">{f.label}</span>
            <span className="space-y-1">
              <span className="flex flex-wrap items-center gap-2">
                <StateLabel state={f.state} text={f.stateText} />
                {f.value && <span className="font-semibold">{f.value}</span>}
              </span>
              {f.detail && <span className="block text-olive/80">{f.detail}</span>}
              <span className="block text-xs text-olive/70">
                {f.url && <SourceLink url={f.url} label="Map layer" />}
                {f.url && f.onSite && " · "}
                {f.onSite && ON_SITE_TEXT[f.onSite]}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The council and state rules that could apply here (rule packs, P2). Anything unconfirmed says so. */
function RulePackSection({ pack }: { pack: PackView }) {
  if (pack.name === null) {
    return (
      <div className="space-y-1" data-testid="rule-pack">
        <h3 className="font-semibold">Council rules</h3>
        <Note>{pack.reason}</Note>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-testid="rule-pack">
      <h3 className="font-semibold">Council rules: {pack.name}</h3>
      <p className="text-sm">
        Rule pack {pack.id}, checked {pack.checked}.{pack.areas && <> This site: {pack.areas}.</>}
      </p>
      {pack.note && <Notice tone="info">{pack.note}</Notice>}
      {pack.groups.map((g) => (
        <details key={g.title} open={g.open} className="rounded-lg border-2 border-olive/10 bg-white/50 px-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-2 font-medium">{g.title}</summary>
          <ul className="divide-y divide-olive/10 pb-2">
            {g.rows.map((r) => (
              <li key={r.id} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]" data-rule={r.id}>
                <span className="font-medium">{r.label}</span>
                <span className="space-y-1">
                  {r.here && <span className="block font-semibold">{r.here}</span>}
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={r.here ? "" : "font-semibold"}>{r.text}</span>
                    {!r.confirmed && <span className="rounded border border-[#8f3a25] px-1.5 text-xs text-[#8f3a25]">Unconfirmed</span>}
                  </span>
                  {r.note && <span className="block text-olive/80">{r.note}</span>}
                  {r.url && <SourceLink url={r.url} />}
                  <span className="block text-xs text-olive/70">
                    {r.clause && <>{r.clause}, </>}checked {r.checked}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {pack.gaps.length > 0 && <Note>Not covered yet: {pack.gaps.join("; ")}.</Note>}
      {pack.recheck && <Note>{pack.recheck}</Note>}
    </div>
  );
}

function dateText(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" });
}

/** A proposal's source: its description, then a link named after the website. */
function ProposalSource({ p }: { p: Pick<Proposal, "source" | "sourceUrl"> }) {
  return (
    <>
      {sourceText(p.source, p.sourceUrl)} <SourceLink url={p.sourceUrl} />
    </>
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
        const parts = [`${r.filled} value${r.filled === 1 ? "" : "s"} filled in`, `${r.pending} difference${r.pending === 1 ? "" : "s"} to review`];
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
      id="planning"
      title="Planning lookup"
      intro="Reads the NSW Planning Portal and the NSW cadastre at the site's address (free). Zone, council, Lot/DP and the mapped height, FSR and lot size arrive Confirmed with their source, unless the map says another clause may change the number. Site area, frontage, location and hazards stay Unconfirmed until you check them. It never changes a value already there: differences wait below for you to accept or reject."
    >
      <div data-testid="planning-panel" className="space-y-4">
        {editable && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonClass.secondary} onClick={lookUp} disabled={pending || !hasAddress}>
              {pending && !busyField ? "Looking up… (about 20 seconds)" : view ? "Look up planning again" : "Look up planning"}
            </button>
            {!hasAddress && <Note>Add the site&apos;s address first.</Note>}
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
                {view.candidates.length > 0 && <p className="mt-1">Did you mean: {view.candidates.join("; ")}? Correct the address and look up again.</p>}
              </Notice>
            )}

            {view.pending.length > 0 && (
              <div id="planning-differences" className="scroll-mt-4 space-y-2" data-testid="planning-differences">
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
                          <ProposalSource p={p} />
                        </dd>
                      </dl>
                      {p.note && <p className="text-olive/80">{p.note}</p>}
                      {editable && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => decide(p.field, "accept")}>
                            {busyField === p.field ? "Saving…" : p.confirmed ? "Accept (confirmed)" : "Accept (unconfirmed)"}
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

            {view.findings.length > 0 && (
              <div id="planning-findings" className="scroll-mt-4 space-y-4" data-testid="planning-findings">
                <h3 className="font-semibold">What the map says</h3>
                <FindingsTable title="Planning controls and the lot" rows={view.findings.filter((f) => f.group === "controls")} />
                <FindingsTable title="Hazards and constraints" rows={view.findings.filter((f) => f.group === "hazards")} />
                <Note>
                  &quot;Not affected per map&quot; means the layer was read and nothing is mapped at the site. It isn&apos;t a clearance: confirm it on the
                  s10.7 planning certificate. &quot;Couldn&apos;t check&quot; means nothing is known about that item yet. Frontage, width and site area come
                  from the cadastre, not a survey: a deposited plan or survey value outranks them.
                </Note>
              </div>
            )}

            {view.pack && <RulePackSection pack={view.pack} />}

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
            <p className="text-xs text-olive/60">{view.attribution.join(" ")}</p>
          </>
        )}
      </div>
    </Section>
  );
}
