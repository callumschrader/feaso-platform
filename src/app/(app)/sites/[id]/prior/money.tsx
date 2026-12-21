"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { verdictLabel } from "@/components/feaso/bits";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import {
  BASES,
  BASIS_LABELS,
  type ContributionItem,
  type Suggestion,
} from "@/lib/sites/contributions";
import { numberFromField } from "@/lib/sites/edit";
import { money, pct } from "@/lib/sites/format";
import {
  BINDING_TEXT,
  LCR_BASES,
  LCR_LABELS,
  LVR_BASES,
  LVR_LABELS,
  type Solved,
  type TermsDraft,
} from "@/lib/sites/lender";
import type { MoneyFigures } from "@/lib/sites/money-run";
import {
  CHOICE_LABELS,
  CHOICES,
  HAZMAT_ITEM,
  INCLUDE_LABELS,
  INCLUDES,
  SCOPE_LABELS,
  SCOPES,
  type QuoteDraft,
} from "@/lib/sites/quotes";
import { RowNumber, RowSelect, RowText } from "../value-row";
import {
  applyQuoteAction,
  applyTermsAction,
  previewContributionsAction,
  previewQuoteAction,
  previewTermsAction,
  saveContributionsAction,
  setAsideAction,
  undoContributionsAction,
  undoQuoteAction,
  undoTermsAction,
} from "./actions";

type Failed = { ok: false; error: string; errors?: string[] };
const text = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v) ? String(v) : "";
const problemsOf = (r: Failed) => r.errors ?? [r.error];

/** Before and after, as C1 shows them, with equity and total cost. */
export function Change({
  before,
  after,
  notes = [],
}: {
  before: MoneyFigures;
  after: MoneyFigures;
  notes?: string[];
}) {
  const verdict = (f: MoneyFigures) =>
    f.incomplete ? "Incomplete" : verdictLabel(f.verdict);
  const rows: [string, string, string][] = [
    ["Verdict", verdict(before), verdict(after)],
    ["Margin on cost", pct(before.marginOnCost), pct(after.marginOnCost)],
    ["Max offer", money(before.maxOffer), money(after.maxOffer)],
    ["Total cost", money(before.totalCost), money(after.totalCost)],
    ["Your equity", money(before.equity), money(after.equity)],
    ["Recommended pathway", before.pathway ?? "None", after.pathway ?? "None"],
  ];
  return (
    <div className="space-y-2">
      <dl className="divide-y divide-olive/10" data-testid="money-change">
        {rows.map(([label, was, now]) => (
          <div
            key={label}
            className="flex flex-wrap justify-between gap-x-4 py-2 text-sm"
            data-changed={was !== now}
          >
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
      {notes.map((n) => (
        <p key={n} className="text-sm">
          {n}
        </p>
      ))}
    </div>
  );
}

function Problems({ list }: { list: string[] }) {
  return list.length ? (
    <Notice tone="error">
      <ul>
        {list.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </Notice>
  ) : null;
}

/**
 * Asks for the before and after whenever the form changes (after a pause),
 * and only lets Apply go with figures that belong to what's on screen.
 */
function usePreview<P extends { ok: true }>(
  request: unknown,
  ask: (r: unknown) => Promise<P | Failed>,
  enabled: boolean,
) {
  // Each answer is kept with the form it belongs to, so an older one never shows against a newer form.
  const [answer, setAnswer] = useState<{
    key: string;
    preview: P | null;
    problems: string[];
  } | null>(null);
  const key = JSON.stringify(request);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const timer = setTimeout(async () => {
      const r = await ask(JSON.parse(key)).catch((): Failed => ({
        ok: false,
        error: "Couldn't work out the change. Try again.",
      }));
      if (live)
        setAnswer(
          r.ok
            ? { key, preview: r, problems: [] }
            : { key, preview: null, problems: problemsOf(r) },
        );
    }, 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, enabled, ask]);
  const current = answer?.key === key ? answer : null;
  const setProblems = (problems: string[]) =>
    setAnswer({ key, preview: null, problems });
  return {
    preview: current?.preview ?? null,
    problems: current?.problems ?? [],
    setProblems,
  };
}

/* ---------------- Contributions ---------------- */

type Row = Omit<ContributionItem, "amount"> & { amount: string };
const rowOf = (i: ContributionItem): Row => ({ ...i, amount: text(i.amount) });

/** One version of an item, for its history. */
export type HistoryEntry = {
  who: string;
  when: string;
  changes: string[];
  edited?: boolean;
};

export function History({
  entries,
  testId,
}: {
  entries: HistoryEntry[];
  testId: string;
}) {
  if (!entries.length) return null;
  return (
    <details className="text-sm" data-testid={testId}>
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">
        History ({entries.length})
      </summary>
      <ol className="space-y-1 border-l-2 border-olive/15 pl-3">
        {entries.map((e, n) => (
          <li key={n}>
            <span className="text-olive/75">
              {e.when}, {e.who}
              {n === 0 ? " (current)" : ""}:
            </span>{" "}
            {e.changes.join("; ") || "Applied"}
            {e.edited ? " (edited after reading)" : ""}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function ContributionsEditor({
  siteId,
  token,
  start,
  suggestions,
  editable,
  figure,
  today,
  saved,
  history = [],
  undoable = false,
}: {
  siteId: string;
  token: string;
  start: ContributionItem[];
  suggestions: Suggestion[];
  editable: boolean;
  figure: number | null;
  today: string;
  /** A list has been saved: it shows read-only, with Amend. */
  saved: boolean;
  history?: HistoryEntry[];
  undoable?: boolean;
}) {
  const [editing, setEditing] = useState(!saved);
  if (!editable || (saved && !editing)) {
    return (
      <div className="space-y-3" data-testid="contributions">
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
          {start.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap justify-between gap-x-4 px-3 py-3 text-sm"
              data-contribution={i.id}
            >
              <span>
                {i.label}
                {i.basis === "bond" && " (refundable, not a cost)"}
                <span className="block text-olive/75">
                  {i.source}, checked {i.checked}
                </span>
              </span>
              <strong className="tabular-nums">{money(i.amount)}</strong>
            </li>
          ))}
        </ul>
        <p className="text-sm">
          <strong>
            Total in the feasibility:{" "}
            {money(
              start
                .filter((i) => i.basis !== "bond")
                .reduce((t, i) => t + i.amount, 0),
            )}
          </strong>
        </p>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => setEditing(true)}
              data-testid="amend-contributions"
            >
              Amend
            </button>
            {undoable && (
              <UndoButton siteId={siteId} token={token} kind="contributions" />
            )}
          </div>
        )}
        <History entries={history} testId="contributions-history" />
      </div>
    );
  }
  return (
    <ContributionsForm
      siteId={siteId}
      token={token}
      start={start}
      suggestions={suggestions}
      figure={figure}
      today={today}
      onCancel={saved ? () => setEditing(false) : undefined}
    />
  );
}

function ContributionsForm({
  siteId,
  token,
  start,
  suggestions,
  figure,
  today,
  onCancel,
}: {
  siteId: string;
  token: string;
  start: ContributionItem[];
  suggestions: Suggestion[];
  figure: number | null;
  today: string;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(start.map(rowOf));
  const [pending, startTransition] = useTransition();
  const total = rows
    .filter((r) => r.basis !== "bond")
    .reduce((t, r) => t + (numberFromField(r.amount) ?? 0), 0);
  const set = (n: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const request = {
    items: rows.map((r) => ({
      ...r,
      amount: numberFromField(r.amount),
      sourceUrl: r.sourceUrl || null,
    })),
  };
  const { preview, problems, setProblems } = usePreview(
    request,
    useCallback(
      (r: unknown) => previewContributionsAction(siteId, token, r),
      [siteId, token],
    ),
    true,
  );
  const apply = () =>
    startTransition(async () => {
      const r = await saveContributionsAction(siteId, token, request).catch(
        (): Failed => ({ ok: false, error: "Couldn't save. Try again." }),
      );
      if (!r.ok) return setProblems(problemsOf(r));
      onCancel?.();
      router.refresh();
    });
  const hpc = suggestions.find((s) => s.id === "hpc");
  return (
    <div className="space-y-3" data-testid="contributions">
      <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
        {rows.map((r, n) => {
          const s = suggestions.find((x) => x.id === r.id);
          const id = `contrib-${n}`;
          return (
            <li
              key={n}
              className="space-y-2 px-3 py-3 text-sm"
              data-contribution={r.id}
            >
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                <RowText
                  id={`${id}-label`}
                  label="Item"
                  value={r.label}
                  onChange={(label) => set(n, { label })}
                />
                <RowNumber
                  id={`${id}-amount`}
                  label="Amount"
                  unit="$"
                  value={r.amount}
                  onChange={(amount) => set(n, { amount })}
                />
                <RowSelect
                  id={`${id}-basis`}
                  label="Kind"
                  value={r.basis}
                  options={BASES.map((b) => [b, BASIS_LABELS[b]] as const)}
                  onChange={(v) => set(n, { basis: v as Row["basis"] })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <RowText
                  id={`${id}-source`}
                  label="Source"
                  hint="Where the amount comes from: the plan, a consent, a council letter."
                  value={r.source}
                  onChange={(source) => set(n, { source })}
                />
                <RowText
                  id={`${id}-checked`}
                  label="Checked on"
                  type="date"
                  value={r.checked}
                  onChange={(checked) => set(n, { checked })}
                />
              </div>
              <RowText
                id={`${id}-url`}
                label="Link (optional)"
                hint="https:// only"
                value={r.sourceUrl ?? ""}
                onChange={(sourceUrl) => set(n, { sourceUrl })}
              />
              {s?.status === "VERIFY" && (
                <p className="text-olive/80">Unconfirmed (VERIFY). {s.note}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {r.id === "hpc" && hpc?.alternative && (
                  <button
                    type="button"
                    className={buttonClass.quiet}
                    onClick={() =>
                      set(n, {
                        amount: text(
                          numberFromField(r.amount) === hpc.amount
                            ? hpc.alternative!.amount
                            : hpc.amount,
                        ),
                      })
                    }
                  >
                    {numberFromField(r.amount) === hpc.amount
                      ? `Use the ${hpc.alternative.label.toLowerCase()} (${money(hpc.alternative.amount)})`
                      : `Use the ${(hpc.rateLabel ?? "suggested rate").toLowerCase()} (${money(hpc.amount)})`}
                  </button>
                )}
                <button
                  type="button"
                  className={buttonClass.quiet}
                  onClick={() => setRows((rs) => rs.filter((_, i) => i !== n))}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        <strong>Total in the feasibility: {money(total)}</strong>
        {figure !== null && Math.abs(figure - total) >= 1 && (
          <> (it has {money(figure)} now)</>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() =>
            setRows((rs) => [
              ...rs,
              {
                id: `item${rs.length + 1}`,
                label: "",
                amount: "",
                basis: "fixed",
                source: "",
                sourceUrl: null,
                checked: today,
              },
            ])
          }
        >
          Add an item
        </button>
      </div>
      <section
        aria-label="Apply"
        className="space-y-3 rounded-xl border-2 border-olive/20 bg-white/70 p-4"
        data-testid="money-apply"
      >
        <h3 className="text-lg font-semibold">What Apply changes</h3>
        <Problems list={problems} />
        {!preview && !problems.length && (
          <p role="status" className="text-sm">
            Working out the change…
          </p>
        )}
        {preview && <Change {...preview} />}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass.primary}
            disabled={!preview || pending}
            onClick={apply}
            data-testid="save-contributions"
          >
            {pending ? "Applying…" : "Apply"}
          </button>
          {onCancel && (
            <button
              type="button"
              className={buttonClass.quiet}
              onClick={onCancel}
            >
              Cancel
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

/* ---------------- Quotes ---------------- */

export type QuoteStart = Partial<QuoteDraft> & {
  lines?: string[];
  inclusions?: string[];
  exclusions?: string[];
};

export function QuoteForm({
  siteId,
  token,
  start,
  runId = null,
  amends = null,
  fixedScope = null,
  hazmatOnly = false,
  items,
  allowances,
  onDone,
}: {
  siteId: string;
  token: string;
  start: QuoteStart;
  runId?: string | null;
  amends?: string | null;
  fixedScope?: QuoteDraft["scope"] | null;
  /** Amend only the asbestos allowance: the rest of the quote is sent as it is. */ hazmatOnly?: boolean;
  items: readonly string[];
  allowances: string[];
  onDone?: () => void;
}) {
  const [inclusions, setInclusions] = useState(
    (start.inclusions ?? []).join("\n"),
  );
  const [exclusions, setExclusions] = useState(
    (start.exclusions ?? []).join("\n"),
  );
  const router = useRouter();
  const [scope, setScope] = useState<QuoteDraft["scope"]>(
    fixedScope ?? start.scope ?? "build",
  );
  const [amount, setAmount] = useState(text(start.amount));
  const [gst, setGst] = useState<string>(start.gst ?? "");
  const [floorArea, setFloorArea] = useState(text(start.floorArea));
  const [issued, setIssued] = useState(start.issued ?? "");
  const [expires, setExpires] = useState(start.expires ?? "");
  const [includes, setIncludes] = useState<string[]>(start.includes ?? []);
  const [hazmat, setHazmat] = useState<string>(start.hazmat?.mode ?? "");
  const [hazmatValue, setHazmatValue] = useState(
    text(
      start.hazmat?.mode === "allowance"
        ? start.hazmat.cost
        : start.hazmat?.mode === "line"
          ? start.hazmat.amount
          : null,
    ),
  );
  const [hazmatPhase, setHazmatPhase] = useState<string>(
    (start.hazmat?.mode === "allowance" && start.hazmat.phase) ||
      "construction",
  );
  const [hazmatMonths, setHazmatMonths] = useState(
    text(start.hazmat?.mode === "allowance" ? (start.hazmat.months ?? 0) : 0),
  );
  const [item, setItem] = useState(
    start.allowance?.item || allowances[0] || HAZMAT_ITEM,
  );
  const [choice, setChoice] = useState<string>(
    start.allowance?.choice ?? "use",
  );
  const [months, setMonths] = useState(text(start.allowance?.months ?? 0));
  const [phase, setPhase] = useState(start.allowance?.phase || "construction");
  const [note, setNote] = useState(start.allowance?.note ?? "");
  const [pending, startTransition] = useTransition();

  const draft = {
    scope,
    amount: numberFromField(amount),
    gst: gst || null,
    floorArea: numberFromField(floorArea),
    issued: issued || null,
    expires: expires || null,
    includes: scope === "build" ? includes : [],
    hazmat:
      scope !== "demolition"
        ? null
        : hazmat === "included"
          ? { mode: "included" }
          : hazmat === "allowance"
            ? {
                mode: "allowance",
                cost: numberFromField(hazmatValue),
                phase: hazmatPhase,
                months: numberFromField(hazmatMonths),
              }
            : hazmat === "line"
              ? { mode: "line", amount: numberFromField(hazmatValue) }
              : null,
    allowance:
      scope === "allowance"
        ? { item, choice, months: numberFromField(months), phase, note }
        : null,
  };
  const lines = (t: string) =>
    t
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const request = {
    draft,
    runId,
    amends,
    inclusions: lines(inclusions),
    exclusions: lines(exclusions),
  };
  const { preview, problems, setProblems } = usePreview(
    request,
    useCallback(
      (r: unknown) => previewQuoteAction(siteId, token, r),
      [siteId, token],
    ),
    true,
  );
  const apply = () =>
    startTransition(async () => {
      const r = await applyQuoteAction(siteId, token, request).catch(
        (): Failed => ({ ok: false, error: "Couldn't save. Try again." }),
      );
      if (!r.ok) return setProblems(problemsOf(r));
      onDone?.();
      router.refresh();
    });
  const id = `quote-${runId ?? "hand"}`;
  const tick = (k: string, on: boolean) =>
    setIncludes((xs) => (on ? [...xs, k] : xs.filter((x) => x !== k)));
  return (
    <div className="space-y-4" data-testid="quote-form">
      {hazmatOnly ? null : amends ? (
        <p className="text-sm">
          <span className="font-medium">{SCOPE_LABELS[scope]}</span>
          {scope === "allowance" && <> for &ldquo;{item}&rdquo;</>}. To change
          what it&apos;s for, Undo it and enter a new one.
        </p>
      ) : fixedScope ? null : (
        <RowSelect
          id={`${id}-scope`}
          label="What is it?"
          value={scope}
          options={SCOPES.map((s) => [s, SCOPE_LABELS[s]] as const)}
          onChange={(v) => setScope(v as QuoteDraft["scope"])}
        />
      )}
      {!hazmatOnly && (
        <div className="grid gap-3 sm:grid-cols-2">
          <RowNumber
            id={`${id}-amount`}
            label="Amount as quoted"
            unit="$"
            value={amount}
            onChange={setAmount}
            hint={
              scope === "allowance"
                ? "Leave blank for a report with no cost"
                : undefined
            }
          />
          <RowSelect
            id={`${id}-gst`}
            label="GST"
            value={gst}
            options={[
              ["", "Not stated: choose"],
              ["inc", "Includes GST"],
              ["ex", "Excludes GST"],
            ]}
            onChange={setGst}
          />
          <RowText
            id={`${id}-issued`}
            label="Quote date"
            type="date"
            value={issued}
            onChange={setIssued}
          />
          <RowText
            id={`${id}-expires`}
            label="Valid until"
            type="date"
            value={expires}
            onChange={setExpires}
          />
        </div>
      )}
      {scope === "build" && (
        <fieldset className="space-y-2 rounded-lg bg-cream/80 p-3 text-sm">
          <legend className="font-medium">
            What the quote includes (these go to zero, so nothing is counted
            twice)
          </legend>
          {INCLUDES.map((k) => (
            <label key={k} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                className="size-5 accent-olive"
                checked={includes.includes(k)}
                onChange={(e) => tick(k, e.target.checked)}
              />
              {INCLUDE_LABELS[k]}
            </label>
          ))}
          <p>
            Contingency always stays. The build rate is set so the build lines
            equal the quote.
          </p>
          <RowNumber
            id={`${id}-area`}
            label="Floor area the quote is for (optional)"
            unit="m²"
            value={floorArea}
            onChange={setFloorArea}
          />
        </fieldset>
      )}
      {scope === "demolition" && (
        <fieldset className="space-y-2 rounded-lg bg-cream/80 p-3 text-sm">
          <legend className="font-medium">
            Asbestos and hazardous materials
          </legend>
          {!hazmatOnly &&
            (
              [
                ["included", "Included in the price"],
                [
                  "allowance",
                  `Not included: add an allowance on "${HAZMAT_ITEM}"`,
                ],
                ["line", "A line of this quote: firm up the allowance with it"],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name={`${id}-hazmat`}
                  className="size-5 accent-olive"
                  checked={hazmat === v}
                  onChange={() => setHazmat(v)}
                />
                {label}
              </label>
            ))}
          {(hazmat === "allowance" || hazmat === "line") && (
            <RowNumber
              id={`${id}-hazmat-value`}
              label={
                hazmat === "allowance"
                  ? "Allowance (ex GST)"
                  : "The line's amount, as quoted"
              }
              unit="$"
              value={hazmatValue}
              onChange={setHazmatValue}
            />
          )}
          {hazmat === "allowance" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <RowSelect
                id={`${id}-hazmat-phase`}
                label="Phase"
                value={hazmatPhase}
                options={RISK_PHASES.map((p) => [p, PHASE_LABELS[p]] as const)}
                onChange={setHazmatPhase}
              />
              <RowNumber
                id={`${id}-hazmat-months`}
                label="Time allowance"
                unit="months"
                value={hazmatMonths}
                onChange={setHazmatMonths}
              />
            </div>
          )}
          {hazmat === "allowance" && (
            <p>
              It stays flagged until a hazmat survey or removal quote firms it
              up. No contingency goes on it.
            </p>
          )}
        </fieldset>
      )}
      {scope === "allowance" && (
        <fieldset className="space-y-3 rounded-lg bg-cream/80 p-3 text-sm">
          <legend className="font-medium">The allowance it firms up</legend>
          {!amends && (
            <RowSelect
              id={`${id}-item`}
              label="Checklist item"
              value={item}
              options={items.map(
                (i) =>
                  [
                    i,
                    allowances.includes(i) ? `${i} (has an allowance)` : i,
                  ] as const,
              )}
              onChange={setItem}
            />
          )}
          <RowSelect
            id={`${id}-choice`}
            label="What it does"
            value={choice}
            options={CHOICES.map((c) => [c, CHOICE_LABELS[c]] as const)}
            onChange={setChoice}
          />
          {choice === "use" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <RowNumber
                id={`${id}-months`}
                label="Time allowance"
                unit="months"
                value={months}
                onChange={setMonths}
              />
              <RowSelect
                id={`${id}-phase`}
                label="Phase"
                value={phase}
                options={RISK_PHASES.map((p) => [p, PHASE_LABELS[p]] as const)}
                onChange={setPhase}
              />
            </div>
          )}
          <RowText
            id={`${id}-note`}
            label="Note"
            hint="What it found. Saved on the site, where Viewers can read it: leave out names."
            value={note}
            onChange={setNote}
          />
        </fieldset>
      )}
      {!hazmatOnly && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextList
            id={`${id}-inclusions`}
            label="Inclusions"
            value={inclusions}
            onChange={setInclusions}
          />
          <TextList
            id={`${id}-exclusions`}
            label="Exclusions"
            value={exclusions}
            onChange={setExclusions}
          />
        </div>
      )}
      <ApplyBox
        preview={preview}
        problems={problems}
        pending={pending}
        onApply={apply}
        runId={runId}
        siteId={siteId}
        token={token}
      />
    </div>
  );
}

function TextList({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        className={`${inputClass} py-2`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className="text-xs text-olive/70">
        One per line. Leave out people&apos;s names and contact details.
      </p>
    </div>
  );
}

function ApplyBox({
  preview,
  problems,
  pending,
  onApply,
  runId,
  siteId,
  token,
  extra,
}: {
  preview: {
    before: MoneyFigures;
    after: MoneyFigures;
    notes: string[];
  } | null;
  problems: string[];
  pending: boolean;
  onApply: () => void;
  runId: string | null;
  siteId: string;
  token: string;
  extra?: React.ReactNode;
}) {
  const router = useRouter();
  const [aside, startAside] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <section
      aria-label="Apply"
      className="space-y-3 rounded-xl border-2 border-olive/20 bg-white/70 p-4"
      data-testid="money-apply"
    >
      <h3 className="text-lg font-semibold">What Apply changes</h3>
      <Problems list={problems} />
      {!preview && !problems.length && (
        <p role="status" className="text-sm">
          Working out the change…
        </p>
      )}
      {preview && (
        <>
          {extra}
          <Change {...preview} />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.primary}
          disabled={!preview || pending}
          onClick={onApply}
          data-testid="apply-money"
        >
          {pending ? "Applying…" : "Apply"}
        </button>
        {runId && (
          <button
            type="button"
            className={buttonClass.quiet}
            disabled={aside}
            onClick={() =>
              startAside(async () => {
                const r = await setAsideAction(siteId, token, runId).catch(
                  (): Failed => ({
                    ok: false,
                    error: "Couldn't save. Try again.",
                  }),
                );
                if (r.ok) router.refresh();
                else setError(r.error);
              })
            }
          >
            Set aside without applying
          </button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}

/* ---------------- Lender terms ---------------- */

type FeeRow = { label: string; amount: string; percent: string };

export function TermsForm({
  siteId,
  token,
  start,
  runId = null,
  amends = null,
  onDone,
}: {
  siteId: string;
  token: string;
  start: TermsDraft | null;
  runId?: string | null;
  amends?: string | null;
  onDone?: () => void;
}) {
  const router = useRouter();
  const s = start;
  const [lender, setLender] = useState(s?.lender ?? "");
  const [limit, setLimit] = useState(text(s?.limit));
  const [lcr, setLcr] = useState(text(s?.lcr));
  const [lcrBasis, setLcrBasis] = useState<string>(s?.lcrBasis ?? "");
  const [lvr, setLvr] = useState(text(s?.lvr));
  const [lvrBasis, setLvrBasis] = useState<string>(s?.lvrBasis ?? "");
  const [rate, setRate] = useState(text(s?.rate));
  const [estab, setEstab] = useState(text(s?.estabPct));
  const [line, setLine] = useState(text(s?.linePct));
  const [term, setTerm] = useState(text(s?.term));
  const [issued, setIssued] = useState(s?.issued ?? "");
  const [expires, setExpires] = useState(s?.expires ?? "");
  const [fees, setFees] = useState<FeeRow[]>(
    (s?.fees ?? []).map((f) => ({
      label: f.label,
      amount: text(f.amount),
      percent: text(f.percent),
    })),
  );
  const [pending, startTransition] = useTransition();
  const draft = {
    lender: lender || null,
    limit: numberFromField(limit),
    lcr: numberFromField(lcr),
    lcrBasis: lcrBasis || null,
    lvr: numberFromField(lvr),
    lvrBasis: lvrBasis || null,
    rate: numberFromField(rate),
    estabPct: numberFromField(estab),
    linePct: numberFromField(line),
    fees: fees.map((f) => ({
      label: f.label,
      amount: numberFromField(f.amount),
      percent: numberFromField(f.percent),
    })),
    term: numberFromField(term),
    presales: s?.presales ?? null,
    equity: s?.equity ?? null,
    conditions: s?.conditions ?? [],
    issued: issued || null,
    expires: expires || null,
  };
  const request = { draft, runId, amends };
  const { preview, problems, setProblems } = usePreview<{
    ok: true;
    before: MoneyFigures;
    after: MoneyFigures;
    notes: string[];
    solved: Solved;
  }>(
    request,
    useCallback(
      (r: unknown) => previewTermsAction(siteId, token, r),
      [siteId, token],
    ),
    true,
  );
  const apply = () =>
    startTransition(async () => {
      const r = await applyTermsAction(siteId, token, request).catch(
        (): Failed => ({ ok: false, error: "Couldn't save. Try again." }),
      );
      if (!r.ok) return setProblems(problemsOf(r));
      onDone?.();
      router.refresh();
    });
  const id = `terms-${runId ?? "hand"}`;
  const solved = preview?.solved;
  return (
    <div className="space-y-4" data-testid="terms-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <RowText
          id={`${id}-lender`}
          label="Lender"
          hint="The business. No individual's name or contact details."
          value={lender}
          onChange={setLender}
        />
        <RowNumber
          id={`${id}-limit`}
          label="Facility limit"
          unit="$"
          value={limit}
          onChange={setLimit}
        />
        <RowNumber
          id={`${id}-lcr`}
          label="Loan to cost"
          unit="%"
          value={lcr}
          onChange={setLcr}
        />
        <RowSelect
          id={`${id}-lcr-basis`}
          label="Loan to cost is"
          value={lcrBasis}
          options={[
            ["", "Choose"],
            ...LCR_BASES.map((b) => [b, LCR_LABELS[b]] as const),
          ]}
          onChange={setLcrBasis}
        />
        <RowNumber
          id={`${id}-lvr`}
          label="Loan to value"
          unit="%"
          value={lvr}
          onChange={setLvr}
        />
        <RowSelect
          id={`${id}-lvr-basis`}
          label="Loan to value is"
          value={lvrBasis}
          options={[
            ["", "Choose"],
            ...LVR_BASES.map((b) => [b, LVR_LABELS[b]] as const),
          ]}
          onChange={setLvrBasis}
        />
        <RowNumber
          id={`${id}-rate`}
          label="Interest rate (all-in)"
          unit="% a year"
          value={rate}
          onChange={setRate}
        />
        <RowNumber
          id={`${id}-term`}
          label="Term"
          unit="months"
          value={term}
          onChange={setTerm}
        />
        <RowNumber
          id={`${id}-estab`}
          label="Establishment fee"
          unit="% of limit"
          value={estab}
          onChange={setEstab}
        />
        <RowNumber
          id={`${id}-line`}
          label="Line fee"
          unit="% a year"
          value={line}
          onChange={setLine}
        />
        <RowText
          id={`${id}-issued`}
          label="Date"
          type="date"
          value={issued}
          onChange={setIssued}
        />
        <RowText
          id={`${id}-expires`}
          label="Valid until"
          type="date"
          value={expires}
          onChange={setExpires}
        />
      </div>
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium">Other fees</legend>
        {fees.map((f, n) => (
          <div key={n} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <RowText
              id={`${id}-fee-${n}`}
              label="Fee"
              value={f.label}
              onChange={(label) =>
                setFees((fs) =>
                  fs.map((x, i) => (i === n ? { ...x, label } : x)),
                )
              }
            />
            <RowNumber
              id={`${id}-fee-${n}-amount`}
              label="Amount"
              unit="$"
              value={f.amount}
              onChange={(amount) =>
                setFees((fs) =>
                  fs.map((x, i) => (i === n ? { ...x, amount } : x)),
                )
              }
            />
            <RowNumber
              id={`${id}-fee-${n}-pct`}
              label="or % of limit"
              unit="%"
              value={f.percent}
              onChange={(percent) =>
                setFees((fs) =>
                  fs.map((x, i) => (i === n ? { ...x, percent } : x)),
                )
              }
            />
            <button
              type="button"
              className={`${buttonClass.quiet} self-end`}
              onClick={() => setFees((fs) => fs.filter((_, i) => i !== n))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={buttonClass.quiet}
          onClick={() =>
            setFees((fs) => [...fs, { label: "", amount: "", percent: "" }])
          }
        >
          Add a fee
        </button>
      </fieldset>
      {(s?.presales || s?.equity || (s?.conditions.length ?? 0) > 0) && (
        <div className="rounded-lg bg-cream/80 p-3 text-sm">
          <p className="font-medium">
            Conditions (for the offer pack; they don&apos;t change the figures)
          </p>
          <ul className="list-disc pl-5">
            {s?.presales && <li>Pre-sales: {s.presales}</li>}
            {s?.equity && <li>Equity: {s.equity}</li>}
            {s?.conditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <ApplyBox
        preview={preview}
        problems={problems}
        pending={pending}
        onApply={apply}
        runId={runId}
        siteId={siteId}
        token={token}
        extra={
          solved && (
            <p className="text-sm" data-testid="terms-solved">
              Debt: <strong>{solved.share}% of costs</strong> at {solved.rate}%,
              fees {money(solved.fees)} ({solved.estab.toFixed(2)}% of the
              debt). The loan with interest and fees is {money(solved.loan)};{" "}
              {BINDING_TEXT[solved.binding]} is the limit that binds.
            </p>
          )
        }
      />
    </div>
  );
}

/* ---------------- Applied, with Undo ---------------- */

export function UndoButton({
  siteId,
  token,
  kind,
  quoteId,
  label = "Undo",
}: {
  siteId: string;
  token: string;
  kind: "quote" | "terms" | "contributions";
  quoteId?: string;
  label?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  return (
    <>
      <button
        type="button"
        className={buttonClass.quiet}
        disabled={pending}
        data-testid={`undo-${kind}`}
        onClick={() =>
          startTransition(async () => {
            const r = await (
              kind === "quote"
                ? undoQuoteAction(siteId, token, quoteId!)
                : kind === "terms"
                  ? undoTermsAction(siteId, token)
                  : undoContributionsAction(siteId, token)
            ).catch((): Failed => ({
              ok: false,
              error: "Couldn't save. Try again.",
            }));
            if (!r.ok) return setMessage({ tone: "error", text: r.error });
            const kept =
              "kept" in r && r.kept?.length
                ? ` Kept, as changed since: ${r.kept.join(", ")}.`
                : "";
            setMessage({ tone: "success", text: `Undone.${kept}` });
            router.refresh();
          })
        }
      >
        {pending ? "Undoing…" : label}
      </button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </>
  );
}

/** "Enter manually" in a quote section: the same form, for that kind of quote; it replaces the one applied. */
export function EnterQuote({
  siteId,
  token,
  scope,
  items,
  allowances,
}: {
  siteId: string;
  token: string;
  scope: QuoteDraft["scope"];
  items: readonly string[];
  allowances: string[];
}) {
  return (
    <Reveal label="Enter manually" testId={`enter-${scope}`}>
      {(close) => (
        <QuoteForm
          siteId={siteId}
          token={token}
          start={{ scope }}
          fixedScope={scope}
          items={items}
          allowances={allowances}
          onDone={close}
        />
      )}
    </Reveal>
  );
}

/** "Amend": the applied quote's own values in the same form; Apply writes a new version. */
export function AmendQuote({
  siteId,
  token,
  quoteId,
  start,
  items,
  allowances,
}: {
  siteId: string;
  token: string;
  quoteId: string;
  start: QuoteStart;
  items: readonly string[];
  allowances: string[];
}) {
  return (
    <Reveal label="Amend" testId={`amend-quote-${quoteId}`}>
      {(close) => (
        <QuoteForm
          siteId={siteId}
          token={token}
          start={start}
          amends={quoteId}
          items={items}
          allowances={allowances}
          onDone={close}
        />
      )}
    </Reveal>
  );
}

export function AmendTerms({
  siteId,
  token,
  termsId,
  start,
}: {
  siteId: string;
  token: string;
  termsId: string;
  start: TermsDraft;
}) {
  return (
    <Reveal label="Amend" testId="amend-terms">
      {(close) => (
        <TermsForm
          siteId={siteId}
          token={token}
          start={start}
          amends={termsId}
          onDone={close}
        />
      )}
    </Reveal>
  );
}

/** "Enter manually" for lender terms: replaces the terms applied. */
export function EnterTerms({
  siteId,
  token,
}: {
  siteId: string;
  token: string;
}) {
  return (
    <Reveal label="Enter manually" testId="enter-terms">
      {(close) => (
        <TermsForm siteId={siteId} token={token} start={null} onDone={close} />
      )}
    </Reveal>
  );
}

/** A form that opens on demand. Client-only: its children are a function. */
function Reveal({
  label,
  children,
  testId,
}: {
  label: string;
  children: (close: () => void) => React.ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
      {children(() => setOpen(false))}
      <button
        type="button"
        className={buttonClass.quiet}
        onClick={() => setOpen(false)}
      >
        Close
      </button>
    </div>
  ) : (
    <button
      type="button"
      className={buttonClass.secondary}
      onClick={() => setOpen(true)}
      data-testid={testId}
    >
      {label}
    </button>
  );
}

export { inputClass };

/** Amend on a quote's linked allowance: its amount, phase and time, as an amend of the quote. */
export function AmendAllowance({
  siteId,
  token,
  quoteId,
  start,
  items,
  allowances,
}: {
  siteId: string;
  token: string;
  quoteId: string;
  start: QuoteStart;
  items: readonly string[];
  allowances: string[];
}) {
  return (
    <Reveal label="Amend" testId={`amend-allowance-${quoteId}`}>
      {(close) => (
        <QuoteForm
          siteId={siteId}
          token={token}
          start={start}
          amends={quoteId}
          hazmatOnly
          items={items}
          allowances={allowances}
          onDone={close}
        />
      )}
    </Reveal>
  );
}

/** "Firm up": a hazmat survey or removal quote, entered here, or uploaded under allowances. */
export function FirmUp({
  siteId,
  token,
  item,
  phase,
  months,
  items,
  allowances,
}: {
  siteId: string;
  token: string;
  item: string;
  phase: string;
  months: number;
  items: readonly string[];
  allowances: string[];
}) {
  return (
    <Reveal label="Firm up" testId={`firm-up-${item}`}>
      {(close) => (
        <div className="space-y-3">
          <p className="text-sm">
            Enter the survey or removal quote below, or{" "}
            <a className="underline" href="#quotes-allowance">
              upload it under Quotes and reports for allowances
            </a>
            . Applying it replaces the allowance with its figure.
          </p>
          <QuoteForm
            siteId={siteId}
            token={token}
            start={{
              scope: "allowance",
              allowance: { item, choice: "use", months, phase, note: "" },
            }}
            fixedScope="allowance"
            items={items}
            allowances={allowances}
            onDone={close}
          />
        </div>
      )}
    </Reveal>
  );
}
