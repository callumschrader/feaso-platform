"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { verdictLabel } from "@/components/feaso/bits";
import { buttonClass, Notice } from "@/components/ui";
import { ISSUE_HINTS, MAX_RISK_MONTHS, PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import type { PropertyMatch } from "@/lib/documents/validate";
import { acceptAll, type Decision, type Decisions, type ReviewFigures, type ReviewItem } from "@/lib/sites/document-review";
import { SERVICES_ITEM } from "@/lib/sites/default-allowances";
import { numberFromField } from "@/lib/sites/edit";
import { money, pct } from "@/lib/sites/format";
import { priorHref } from "@/lib/sites/routes";
import { RowNumber, RowSelect, RowText } from "../../value-row";
import { applyReviewAction, undoReviewAction } from "../actions";

/**
 * What one document said, against the site (Package C1). Each row saves on
 * its own (D1), with the verdict, margin, max offer and recommended pathway
 * before and after, and Undo, beside it. "Accept all" leaves differences and
 * constraints that need a cost for a person to decide one by one.
 */
const GROUPS: [ReviewItem["group"], string, string][] = [
  ["differs", "Differs from the site", "Choose the document's value, or keep what the site has."],
  ["same", "Same as the site", "Accepting confirms these, with the document as their source."],
  ["new", "New", "The site has no value yet. Accepting fills these, confirmed."],
  ["checklist", "Constraints", "Accepting updates the checklist."],
  ["info", "For information", "Shown only. Nothing here changes the site."],
];

export type Decided = { id: string; label: string; display: string; decision: "applied" | "rejected"; undo: boolean; figures: Change | null };
type Props = { siteId: string; token: string; runId: string; items: ReviewItem[]; decided: Decided[]; start: Decisions; match: PropertyMatch; found: string; editable: boolean; hasScenario: boolean };
type Change = { before: ReviewFigures; after: ReviewFigures };
type Saved = { ok: true } | { ok: false; error: string; errors?: string[] };

export function Review({ siteId, token, runId, items, decided, start, match, found, editable, hasScenario }: Props) {
  const router = useRouter();
  const [decisions, setDecisions] = useState<Decisions>(start);
  const [property, setProperty] = useState(match === "match" || decided.some((d) => d.decision === "applied"));
  const [problem, setProblem] = useState<{ id: string; lines: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = items.filter((i) => i.group !== "info");
  const easy = acceptAll(items);
  const set = useCallback((id: string, patch: Partial<Decision>) => setDecisions((d) => ({ ...d, [id]: { ...(d[id] ?? { accept: true }), ...patch } })), []);

  const run = (id: string, save: () => Promise<Saved>) => {
    setProblem(null);
    setBusy(id);
    startTransition(async () => {
      const r = await save().catch((): Saved => ({ ok: false, error: "Couldn't save. Try again." }));
      setBusy(null);
      if (r.ok) router.refresh();
      else setProblem({ id, lines: r.errors ?? [r.error] });
    });
  };
  const decide = (id: string, accept: boolean) => run(id, () => applyReviewAction(siteId, token, runId, { decisions: { [id]: { ...(decisions[id] ?? {}), accept } }, propertyConfirmed: property }));
  const all = () => run("all", () => applyReviewAction(siteId, token, runId, { decisions: Object.fromEntries(easy.map((i) => [i.id, { ...(decisions[i.id] ?? {}), accept: true }])), propertyConfirmed: property }));
  const wrong = (id: string) =>
    problem?.id === id && (
      <Notice tone="error">
        <ul>
          {problem.lines.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </Notice>
    );

  return (
    <div className="space-y-6" data-testid="document-review" data-left={open.length}>
      {match !== "match" && open.length > 0 && (
        <div data-testid="property-check">
          <Notice tone="error">
            <p>
              <strong>{match === "mismatch" ? "This document looks like it's for another property." : "The document's property couldn't be checked."}</strong> {found}
            </p>
            {editable && (
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5 accent-olive" checked={property} onChange={(e) => setProperty(e.target.checked)} />
                I&apos;ve checked: it&apos;s for this site
              </label>
            )}
          </Notice>
        </div>
      )}
      {editable && open.length > 0 && (
        <section aria-label="Accept all" className="space-y-2 rounded-xl border-2 border-olive/20 bg-white/70 p-4" data-testid="review-apply">
          <p className="text-sm">
            {open.length} left to decide. Each row saves as soon as you choose, and you can undo it.
            {open.length > easy.length && ` Accept all leaves ${open.length - easy.length === 1 ? "one" : open.length - easy.length} for you: differences, and constraints that need a cost or a decision.`}
          </p>
          {!property && <p className="text-sm">Confirm the property at the top first.</p>}
          {wrong("all")}
          {easy.length > 0 && (
            <button type="button" className={buttonClass.primary} disabled={pending || !property} onClick={all} data-testid="apply-review">
              {busy === "all" ? "Saving…" : `Accept all (${easy.length})`}
            </button>
          )}
        </section>
      )}
      {GROUPS.map(([key, title, intro]) => {
        const list = items.filter((i) => i.group === key);
        if (!list.length) return null;
        return (
          <section key={key} aria-label={title} className="space-y-2" data-review-group={key}>
            <h3 className="text-lg font-semibold">{title}</h3>
            <p className="text-sm text-olive/80">{intro}</p>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
              {list.map((i) => (
                <Item key={i.id} i={i} d={decisions[i.id]} editable={editable} set={set} decide={decide} disabled={pending} ready={property} busy={busy === i.id} problem={wrong(i.id)} />
              ))}
            </ul>
          </section>
        );
      })}
      {decided.length > 0 && (
        <section aria-label="Decided" className="space-y-2" data-testid="document-reviewed">
          <h3 className="text-lg font-semibold">Decided ({decided.length})</h3>
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
            {decided.map((i) => (
              <li key={i.id} className="space-y-2 px-3 py-2 text-sm" data-decided={i.id}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span className="min-w-0 break-words">
                    {i.label}: {i.display}
                  </span>
                  <span className="ml-auto flex items-center gap-3">
                    <strong>{i.decision === "applied" ? "Applied" : "Not applied"}</strong>
                    {editable && i.undo && (
                      <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => run(i.id, () => undoReviewAction(siteId, token, runId, i.id))} aria-label={`Undo ${i.label}`}>
                        {busy === i.id ? "Undoing…" : "Undo"}
                      </button>
                    )}
                  </span>
                </div>
                {hasScenario && i.decision === "applied" && i.figures && <ChangeLine {...i.figures} />}
                {wrong(i.id)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Link href={priorHref(siteId)} className={open.length ? buttonClass.quiet : buttonClass.primary}>
        {open.length ? "Back to Prior to offer" : "Done: back to Prior to offer"}
      </Link>
    </div>
  );
}

/** What one decision did to the figures: only what moved, or that nothing did. */
function ChangeLine({ before, after }: Change) {
  const verdict = (f: ReviewFigures) => (f.incomplete ? "Incomplete" : verdictLabel(f.verdict));
  const rows: [string, string, string][] = [
    ["Verdict", verdict(before), verdict(after)],
    ["Margin on cost", pct(before.marginOnCost), pct(after.marginOnCost)],
    ["Max offer", money(before.maxOffer), money(after.maxOffer)],
    ["Recommended pathway", before.pathway ?? "None", after.pathway ?? "None"],
  ];
  const moved = rows.filter(([, was, now]) => was !== now);
  return (
    <p className="text-olive/80 tabular-nums" data-testid="review-change">
      {moved.length ? moved.map(([label, was, now]) => `${label}: ${was} → ${now}`).join(" · ") : `No change to the figures (${rows[0][2]}, max offer ${rows[2][2]})`}
    </p>
  );
}

const typed = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

type ItemProps = {
  i: ReviewItem;
  d: Decision | undefined;
  editable: boolean;
  set: (id: string, patch: Partial<Decision>) => void;
  decide: (id: string, accept: boolean) => void;
  disabled: boolean;
  /** The document is known to be for this site: needed before anything is accepted. */
  ready: boolean;
  busy: boolean;
  problem: React.ReactNode;
};

function Item({ i, d, editable, set, decide, disabled, ready, busy, problem }: ItemProps) {
  const [cost, setCost] = useState(typed(d?.cost));
  const [months, setMonths] = useState(typed(d?.months));
  const id = `review-${i.id.replace(/[^a-z0-9]+/gi, "-")}`;
  const issue = i.check?.action === "issue";
  return (
    <li className="space-y-2 px-3 py-3 text-sm" data-review={i.id}>
      <p className="flex flex-wrap justify-between gap-x-4">
        <span className="font-medium">{i.label}</span>
        <strong className="break-words">{i.display}</strong>
      </p>
      {i.current && i.group !== "info" && <p className="text-olive/80">On the site now: {i.current}</p>}
      {i.why && <p className="text-olive/80">{i.why}.</p>}
      {i.evidence.map((e, n) => (
        <p key={n} className="border-l-2 border-tan/50 pl-3 text-olive/80">
          {e.status && <span className="block font-medium">{e.status}</span>}“{e.quote}”{" "}
          <span className="whitespace-nowrap">
            ({e.part}, p. {e.page})
          </span>
        </p>
      ))}
      {editable && i.check && d && (
        <div className="space-y-3 rounded-lg bg-cream/80 p-3">
          {i.check.action === "note" && <p>Already marked as an issue: your choice and figures stay, and this is added to the note.</p>}
          {issue && (
            <RowSelect
              id={`${id}-severity`}
              label="How serious is it?"
              hint={ISSUE_HINTS[i.check.item]}
              value={d.severity ?? i.check.severity}
              options={[
                ["allow", "Allow for it: add a cost or time"],
                ["stop", "Deal-breaker: No-go"],
              ]}
              onChange={(v) => set(i.id, { severity: v === "stop" ? "stop" : "allow" })}
            />
          )}
          {issue && d.severity !== "stop" && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <RowNumber id={`${id}-cost`} label="Cost allowance (ex GST)" unit="$" value={cost} onChange={(v) => (setCost(v), set(i.id, { cost: numberFromField(v) }))} />
                <RowNumber id={`${id}-months`} label="Time allowance" hint={`Whole months, up to ${MAX_RISK_MONTHS}`} unit="months" value={months} onChange={(v) => (setMonths(v), set(i.id, { months: numberFromField(v) }))} />
                <RowSelect id={`${id}-phase`} label="Phase" value={d.phase ?? i.check.phase} options={RISK_PHASES.map((p) => [p, PHASE_LABELS[p]] as const)} onChange={(v) => set(i.id, { phase: v })} />
              </div>
              {i.check.prefill && <p>Pre-filled from the default allowance: {i.check.prefill.from}.</p>}
              <p>{i.check.needsCost && i.check.item === SERVICES_ITEM ? "A trunk, major or high-pressure asset is in the site: without a cost it's saved as Needs review." : i.check.needsCost ? "Medium hazard (H3–H4, unsafe for people and vehicles): without a cost it's saved as Needs review." : "With no cost or time yet, it's saved as Needs review."}</p>
            </>
          )}
          <RowText id={`${id}-note`} label="Note" hint="Saved on the site, where Viewers can read it. Leave out names." value={d.note ?? ""} onChange={(note) => set(i.id, { note })} />
        </div>
      )}
      {editable && i.group !== "info" && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${i.label}: decision`}>
          <button type="button" className={buttonClass.secondary} disabled={disabled || !ready} onClick={() => decide(i.id, true)}>
            {busy ? "Saving…" : i.group === "differs" ? "Use the document's" : "Accept"}
          </button>
          <button type="button" className={buttonClass.quiet} disabled={disabled} onClick={() => decide(i.id, false)}>
            {i.group === "differs" ? "Keep the site's" : "Leave out"}
          </button>
        </div>
      )}
      {problem}
    </li>
  );
}
