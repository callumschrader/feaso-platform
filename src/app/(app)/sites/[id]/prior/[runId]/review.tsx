"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { verdictLabel } from "@/components/feaso/bits";
import { buttonClass, Notice } from "@/components/ui";
import { ISSUE_HINTS, MAX_RISK_MONTHS, PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import type { PropertyMatch } from "@/lib/documents/validate";
import type { Decision, Decisions, ReviewItem } from "@/lib/sites/document-review";
import type { Figures } from "@/lib/sites/document-run";
import { numberFromField } from "@/lib/sites/edit";
import { money, pct } from "@/lib/sites/format";
import { priorHref } from "@/lib/sites/routes";
import { RowNumber, RowSelect, RowText } from "../../value-row";
import { applyReviewAction, previewReviewAction } from "../actions";

/**
 * What one document said, against the site (Package C1). Nothing is written
 * until Apply, which needs a decision on every difference and shows the
 * verdict, margin, max offer and recommended pathway before and after.
 */
const GROUPS: [ReviewItem["group"], string, string][] = [
  ["differs", "Differs from the site", "Choose the document's value, or keep what the site has."],
  ["same", "Same as the site", "Apply confirms these, with the document as their source."],
  ["new", "New", "The site has no value yet. Apply fills these, confirmed."],
  ["checklist", "Constraints", "Apply updates the checklist."],
  ["info", "For information", "Shown only. Nothing here changes the site."],
];

type Props = { siteId: string; token: string; runId: string; items: ReviewItem[]; start: Decisions; match: PropertyMatch; found: string; editable: boolean; hasScenario: boolean };
type Change = { before: Figures; after: Figures };

export function Review({ siteId, token, runId, items, start, match, found, editable, hasScenario }: Props) {
  const router = useRouter();
  const [decisions, setDecisions] = useState<Decisions>(start);
  const [property, setProperty] = useState(match === "match");
  const [preview, setPreview] = useState<Change | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const latest = useRef(0);

  const undecided = items.filter((i) => i.group !== "info" && !decisions[i.id]);
  const anything = items.some((i) => decisions[i.id]?.accept);
  const ready = editable && undecided.length === 0 && (property || !anything);

  // The figures always belong to the decisions on screen: any change clears them first.
  const changed = useCallback(() => {
    latest.current++;
    setPreview(null);
    setProblems([]);
  }, []);
  const set = useCallback(
    (id: string, patch: Partial<Decision>) => {
      changed();
      setDecisions((d) => ({ ...d, [id]: { ...(d[id] ?? { accept: true }), ...patch } }));
    },
    [changed],
  );

  useEffect(() => {
    if (!ready) return;
    const mine = ++latest.current;
    const timer = setTimeout(async () => {
      const r = await previewReviewAction(siteId, token, runId, { decisions, propertyConfirmed: property }).catch(() => ({ ok: false as const, error: "Couldn't work out the change. Try again.", errors: undefined }));
      if (latest.current !== mine) return;
      setProblems(r.ok ? [] : (r.errors ?? [r.error]));
      setPreview(r.ok ? { before: r.before, after: r.after } : null);
    }, 500);
    return () => clearTimeout(timer);
  }, [ready, decisions, property, siteId, token, runId]);

  const apply = () =>
    startTransition(async () => {
      const r = await applyReviewAction(siteId, token, runId, { decisions, propertyConfirmed: property }).catch(() => ({ ok: false as const, error: "Couldn't save. Try again.", errors: undefined }));
      if (r.ok) router.push(priorHref(siteId));
      else setProblems(r.errors ?? [r.error]);
    });

  return (
    <div className="space-y-6" data-testid="document-review">
      {match !== "match" && (
        <div data-testid="property-check">
          <Notice tone="error">
            <p>
              <strong>{match === "mismatch" ? "This document looks like it's for another property." : "The document's property couldn't be checked."}</strong> {found}
            </p>
            {editable && (
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 accent-olive"
                  checked={property}
                  onChange={(e) => {
                    changed();
                    setProperty(e.target.checked);
                  }}
                />
                I&apos;ve checked: it&apos;s for this site
              </label>
            )}
          </Notice>
        </div>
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
                <Item key={i.id} i={i} d={decisions[i.id]} editable={editable} set={set} />
              ))}
            </ul>
          </section>
        );
      })}
      {editable && (
        <section aria-label="Apply" className="space-y-3 rounded-xl border-2 border-olive/20 bg-white/70 p-4" data-testid="review-apply">
          <h3 className="text-lg font-semibold">What Apply changes</h3>
          {undecided.length > 0 && <p className="text-sm">Still to decide: {undecided.map((i) => i.label).join(", ")}.</p>}
          {undecided.length === 0 && !ready && <p className="text-sm">Confirm the property at the top first.</p>}
          {ready && !preview && !problems.length && (
            <p role="status" className="text-sm">
              Working out the change…
            </p>
          )}
          {problems.length > 0 && (
            <Notice tone="error">
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Notice>
          )}
          {ready && preview && (hasScenario ? <ChangeTable {...preview} /> : <p className="text-sm">This site has no feasibility yet, so there are no figures to change.</p>)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} disabled={!ready || !preview || pending} onClick={apply} data-testid="apply-review">
              {pending ? "Applying…" : anything ? "Apply" : "Finish without applying anything"}
            </button>
            <Link href={priorHref(siteId)} className={buttonClass.quiet}>
              Back without applying
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function ChangeTable({ before, after }: Change) {
  const verdict = (f: Figures) => (f.incomplete ? "Incomplete" : verdictLabel(f.verdict));
  const rows: [string, string, string][] = [
    ["Verdict", verdict(before), verdict(after)],
    ["Margin on cost", pct(before.marginOnCost), pct(after.marginOnCost)],
    ["Max offer", money(before.maxOffer), money(after.maxOffer)],
    ["Recommended pathway", before.pathway ?? "None", after.pathway ?? "None"],
  ];
  return (
    <dl className="divide-y divide-olive/10" data-testid="review-change">
      {rows.map(([label, was, now]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm" data-changed={was !== now}>
          <dt>{label}</dt>
          <dd className="tabular-nums">
            {was === now ? (
              <>{now} (no change)</>
            ) : (
              <>
                {was} → <strong>{now}</strong>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const typed = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

function Item({ i, d, editable, set }: { i: ReviewItem; d: Decision | undefined; editable: boolean; set: (id: string, patch: Partial<Decision>) => void }) {
  const [cost, setCost] = useState(typed(d?.cost));
  const [months, setMonths] = useState(typed(d?.months));
  const id = `review-${i.id.replace(/[^a-z0-9]+/gi, "-")}`;
  const choice = (accept: boolean, text: string) => (
    <button type="button" aria-pressed={d?.accept === accept} className={d?.accept === accept ? buttonClass.primary : buttonClass.secondary} onClick={() => set(i.id, { accept })}>
      {text}
    </button>
  );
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
      {editable && i.group !== "info" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={`${i.label}: decision`}>
          {choice(true, i.group === "differs" ? "Use the document's" : "Accept")}
          {choice(false, i.group === "differs" ? "Keep the site's" : "Leave out")}
        </div>
      )}
      {editable && i.check && d?.accept && (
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
              <p>{i.check.needsCost ? "Medium hazard (H3–H4, unsafe for people and vehicles): without a cost it's saved as Needs review." : "With no cost or time yet, it's saved as Needs review."}</p>
            </>
          )}
          <RowText id={`${id}-note`} label="Note" hint="Saved on the site, where Viewers can read it. Leave out names." value={d.note ?? ""} onChange={(note) => set(i.id, { note })} />
        </div>
      )}
    </li>
  );
}
