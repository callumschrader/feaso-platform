import type { ReactNode } from "react";
import { heatColour, money, monthsText, pct, quantity } from "@/lib/sites/format";
import type { StoredResults } from "@/lib/sites/results";
import { Note, OutOfDatePill, Stat, StatGrid, TAX_NOTE, TestPill, VerdictBanner, VerdictChip } from "./bits";

/**
 * Where the figures on screen come from: the saved results; (for Analysts and
 * Admins, when nothing current is saved) a calculation made just now; or a
 * preview of unsaved edits.
 */
export type ResultsSource = "saved" | "live" | "preview";

type Props = {
  results: StoredResults | null;
  source: ResultsSource;
  exit: string;
  /** Extra items for "Still to resolve" (e.g. no research yet). */
  flags?: string[];
  /** Saved results exist but no longer match the inputs or the engine version. */
  stale?: boolean;
};

function SourceLine({ results, source, stale }: { results: StoredResults; source: ResultsSource; stale?: boolean }) {
  const when = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" }).format(
    new Date(results.computedAt),
  );
  const text = {
    saved: stale
      ? `Saved results, calculated ${when}. The inputs or the calculation have changed since, so these figures may not reflect the site as it stands.`
      : `Saved results, calculated ${when}.`,
    live: stale
      ? "The saved results don't match the current inputs. Showing a calculation made just now; the saved results update when the site is next saved."
      : "Calculated just now from the current inputs. Saved results update when the site is next saved.",
    preview: "Preview of your unsaved changes. Save to keep them.",
  }[source];
  return (
    <div className="space-y-1" data-results-source={source}>
      {stale && source !== "preview" && <OutOfDatePill />}
      <p className="text-xs text-olive/70">{text}</p>
    </div>
  );
}

function NotCalculated() {
  return (
    <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
      <p className="text-lg font-semibold">Not calculated yet</p>
      <Note>Results are worked out when the site is saved.</Note>
    </div>
  );
}

function Issues({ issues }: { issues: string[] }) {
  if (!issues.length) return null;
  return (
    <div className="rounded-md border-2 border-tan bg-tan/10 px-3 py-2 text-sm">
      <p className="font-medium">Can&apos;t give a verdict yet. Missing or invalid:</p>
      <ul className="mt-1 list-disc pl-5">
        {issues.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

function StillToResolve({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <h3 className="font-semibold">Still to resolve</h3>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">
        {items.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

function headroomStat(rlv: number | null, headroom: number | null): ReactNode {
  if (headroom === null) return <Stat label="Headroom" value="—" />;
  return <Stat label={headroom >= 0 ? "Headroom under that" : "Over that by"} value={money(Math.abs(headroom))} note={`vs ${money(rlv)}`} />;
}

/** Results for the quick screen (requirements 4.4). */
export function QuickResults({ results, source, flags = [], stale }: Props) {
  if (!results) return <NotCalculated />;
  const s = results.summary;
  const a = results.analysis;
  return (
    <div className="space-y-4">
      <SourceLine results={results} source={source} stale={stale} />
      <VerdictBanner verdict={results.quick?.verdict ?? null} view="quick" />
      <Issues issues={results.issues} />
      {s && (
        <>
          <div>
            <p className="text-sm text-olive/75">Profit before tax</p>
            <p className="text-4xl font-bold tabular-nums" data-testid="profit">
              {money(s.profit)}
            </p>
          </div>
          <StatGrid>
            <Stat label={`Margin on cost (target ${s.targetPct}%)`} value={pct(s.marginOnCost)} />
            <Stat label="Equity IRR" value={pct(s.equityIRR)} />
            <Stat label="Most you can pay for the site" value={money(s.residualLandValue)} />
            {headroomStat(s.residualLandValue, s.landHeadroom)}
            <Stat label="Break-even sale price / dwelling" value={money(s.breakEvenPrice)} />
            <Stat label="Equity required" value={money(s.equity)} />
          </StatGrid>
        </>
      )}
      {results.quickChecks && (
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" aria-label="Quick checks">
          {results.quickChecks.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>{t.label}</span>
              <TestPill status={t.status} unconfirmed={!!t.unconfirmed?.length} />
            </li>
          ))}
        </ul>
      )}
      <StillToResolve items={[...(results.quick?.reasons ?? []), ...flags]} />
      {a && (
        <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-3 py-2">
          <summary className="min-h-11 cursor-pointer py-2 font-medium">Assumptions used</summary>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-olive/10">
              {(
                [
                  ["Floor area", `${a.dwellings} × ${quantity(a.gfa !== null && a.dwellings ? a.gfa / a.dwellings : null, "m²")}`],
                  ["Construction incl. demolition, warranty, contingency", money(a.hardCosts)],
                  ["Consultants, fees, contributions", money(a.softCosts)],
                  ...(a.risk ? [[riskLabel(a.risk), money(a.risk.cost)]] : []),
                  ["Transfer duty", money(a.transferDuty)],
                  ["Programme", `${a.months} months`],
                  ["Interest & fees", money(a.financeTotal)],
                  ["GST (margin scheme)", money(a.gstMarginScheme)],
                  ["Selling costs", money(a.sellingCosts)],
                ] as [string, string][]
              ).map(([k, v]) => (
                <tr key={k}>
                  <td className="py-1.5 pr-3">{k}</td>
                  <td className="py-1.5 text-right tabular-nums">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <Note>{TAX_NOTE}</Note>
    </div>
  );
}

const COST_PARTS = [
  ["Land & duty", "landCost", "#313d2a"],
  ["Consultants & fees", "softCosts", "#6b7f52"],
  ["Construction", "hardCosts", "#9c8462"],
  ["Holding", "holding", "#d6c49d"],
  ["Finance", "financeTotal", "#a9472f"],
] as const;

type StoredRisk = NonNullable<NonNullable<StoredResults["analysis"]>["risk"]>;

/** "Risk allowances (+2 months)". */
function riskLabel(r: StoredRisk): string {
  const months = (r.approvalMonths ?? 0) + (r.constructionMonths ?? 0);
  return `Risk allowances${months ? ` (+${monthsText(months)})` : ""}`;
}

/** Persistent results panel for the full feasibility (requirements 4.5). */
export function FullResults({ results, source, exit, flags = [], stale }: Props) {
  if (!results) return <NotCalculated />;
  const s = results.summary;
  const a = results.analysis;
  const tdc = a?.totalDevelopmentCost ?? 0;
  const parts: [label: string, value: number | null, colour: string][] = COST_PARTS.map(([label, key, colour]) => [label, a?.[key] ?? null, colour]);
  if (a?.risk?.cost) parts.splice(3, 0, ["Risk allowances", a.risk.cost, "#5b4a7a"]);
  return (
    <div className="space-y-4">
      <SourceLine results={results} source={source} stale={stale} />
      <VerdictBanner verdict={results.full?.verdict ?? null} view="full" />
      <Issues issues={results.issues} />
      {s && a && (
        <>
          <div>
            <p className="text-sm text-olive/75">
              {exit === "Sell both" || exit === "Sell all"
                ? "Development profit before tax"
                : exit === "Sell one, keep one"
                  ? "Profit before tax, incl. retained dwelling at value"
                  : "Profit before tax, incl. retained dwellings at value"}
            </p>
            {a.staged && (
              <p className="text-sm text-olive/75" data-testid="staged-note">
                Sales staged over the sales period
                {a.staged.interestSaved !== null ? `: settlements repay the loan early, saving ${money(a.staged.interestSaved)} of interest` : ""}.
              </p>
            )}
            <p className="text-4xl font-bold tabular-nums" data-testid="profit">
              {money(s.profit)}
            </p>
          </div>
          <StatGrid>
            <Stat label={`Margin on cost (target ${s.targetPct}%)`} value={pct(s.marginOnCost)} />
            <Stat label="Margin on revenue" value={pct(s.marginOnRevenue)} />
            <Stat label="Project IRR (unlevered)" value={pct(s.projectIRR)} />
            <Stat label="Equity IRR" value={pct(s.equityIRR)} />
            <Stat label={`Residual land value @ ${s.targetPct}%`} value={money(s.residualLandValue)} />
            <Stat label="Break-even price / dwelling" value={money(s.breakEvenPrice)} />
            <Stat label={`Gross revenue (${a.dwellings} × ${money(a.pricePerDwelling)})`} value={money(s.grossRevenue)} />
            <Stat label="Total development cost" value={money(s.totalDevelopmentCost)} />
            <Stat label="Equity required" value={money(s.equity)} />
            <Stat label={`Return on equity (${a.months} mths)`} value={pct(a.returnOnEquity)} />
          </StatGrid>

          {tdc > 0 && (
            <figure className="space-y-2">
              <figcaption className="sr-only">Cost breakdown</figcaption>
              <div className="flex h-4 overflow-hidden rounded-full" aria-hidden="true">
                {parts.map(([label, value, colour]) => (
                  <span key={label} style={{ width: `${Math.max(0, ((value ?? 0) / tdc) * 100)}%`, background: colour }} />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {parts.map(([label, value, colour]) => (
                  <li key={label} className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm" style={{ background: colour }} aria-hidden="true" />
                    {label} {money(value)}
                  </li>
                ))}
              </ul>
            </figure>
          )}

          <SensitivityGrid grid={a.sensitivityMarginOnCost} targetPct={s.targetPct} />

          <div className="space-y-1">
            <h3 className="font-semibold">Cost detail</h3>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-olive/10">
                {(
                  [
                    ["Purchase", a.purchase],
                    ["Transfer duty", a.transferDuty],
                    ["Consultants, fees, contributions", a.softCosts],
                    ["Demolition & construction", a.buildNet],
                    ["HBCF, LSL, contingency", (a.hbcf ?? 0) + (a.lsl ?? 0) + (a.contingency ?? 0)],
                    ...(a.risk ? [[riskLabel(a.risk), a.risk.cost]] : []),
                    [`Holding (${a.months} mths)`, a.holding],
                    ["Interest & fees", a.financeTotal],
                    ["Selling costs", a.sellingCosts],
                    ["GST (margin scheme)", a.gstMarginScheme],
                  ] as [string, number | null][]
                ).map(([k, v]) => (
                  <tr key={k}>
                    <td className="py-1.5 pr-3">{k}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <StillToResolve items={[...(results.full?.reasons ?? []), ...flags]} />
      <Note>{TAX_NOTE}</Note>
    </div>
  );
}

/** 5×5 margin on cost: build cost (rows) × sale price (columns). Values are in the cells as text. */
export function SensitivityGrid({
  grid,
  targetPct,
}: {
  grid: { rows_buildCostChange: (number | null)[]; cols_salePriceChange: (number | null)[]; grid: (number | null)[][] };
  targetPct: number;
}) {
  const label = (p: number | null) => (p === null ? "—" : `${p > 0 ? "+" : ""}${Math.round(p * 100)}%`);
  return (
    <div className="space-y-1">
      <h3 className="font-semibold">Sensitivity: margin on cost</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[18rem] border-separate border-spacing-0.5 text-center text-xs tabular-nums sm:text-sm">
          <caption className="sr-only">Margin on cost by build-cost change (rows) and sale-price change (columns)</caption>
          <thead>
            <tr>
              <th scope="col" className="px-1 py-1 text-xs font-medium text-olive/75">
                Build ↓ Sale →
              </th>
              {grid.cols_salePriceChange.map((p) => (
                <th key={p} scope="col" className="px-1 py-1 text-xs font-medium">
                  {label(p)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows_buildCostChange.map((b, i) => (
              <tr key={b}>
                <th scope="row" className="px-1 py-1 text-xs font-medium">
                  {label(b)}
                </th>
                {grid.cols_salePriceChange.map((p, j) => {
                  const m = grid.grid[i]?.[j] ?? null;
                  const base = b === 0 && p === 0;
                  return (
                    <td
                      key={p}
                      style={heatColour(m, targetPct)}
                      className={`rounded px-1 py-2 font-semibold ${base ? "outline outline-2 -outline-offset-2 outline-olive" : ""}`}
                    >
                      {pct(m, 0)}
                      {base && <span className="sr-only"> (current)</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex justify-between text-xs text-olive/70">
        <span>Loss</span>
        <span>Target {targetPct}%+</span>
      </p>
    </div>
  );
}

/**
 * Phone only (hidden from lg up, where the results sit alongside): the verdict,
 * profit and margin at the top of the page, linking down to the full results.
 */
export function PhoneSummary({ results, view, stale, preview }: { results: StoredResults | null; view: "quick" | "full"; stale?: boolean; preview?: boolean }) {
  const verdict = results ? (view === "quick" ? results.quick?.verdict : results.full?.verdict) : null;
  const s = results?.summary;
  return (
    <a
      href="#results"
      className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border-2 border-olive/15 bg-white/60 px-3 py-2 lg:hidden"
      data-testid="phone-summary"
    >
      <VerdictChip verdict={verdict ?? null} incomplete={!!results && !verdict} />
      {s && (
        <span className="text-sm tabular-nums">
          <strong>{money(s.profit)}</strong> profit · {pct(s.marginOnCost)} on cost
        </span>
      )}
      {preview ? <span className="text-xs text-olive/70">(unsaved preview)</span> : stale ? <span className="text-xs text-olive/70">(out of date)</span> : null}
      <span className="ml-auto text-sm font-medium underline">Results ↓</span>
    </a>
  );
}

/**
 * The step view's slim summary bar (A2): verdict, profit, margin and max offer,
 * kept in view while working a step and updated live by the preview.
 */
export function SummaryBar({ results, stale, preview, resultsHref }: { results: StoredResults | null; stale?: boolean; preview?: boolean; resultsHref: string }) {
  const verdict = results?.full?.verdict ?? null;
  const s = results?.summary;
  const target = s?.targetPct ?? null;
  return (
    <div
      className="sticky top-0 z-10 -mx-4 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b-2 border-olive/10 bg-cream/95 px-4 py-2 backdrop-blur"
      data-testid="summary-bar"
    >
      <VerdictChip verdict={verdict} incomplete={!!results && !verdict} />
      {s && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
          <div className="flex gap-1">
            <dt className="text-olive/75">Profit</dt>
            <dd className="font-semibold">{money(s.profit)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-olive/75">Margin</dt>
            <dd className="font-semibold">{pct(s.marginOnCost)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-olive/75">{target !== null ? `Max offer at ${target}%` : "Max offer"}</dt>
            <dd className="font-semibold">{money(s.residualLandValue)}</dd>
          </div>
        </dl>
      )}
      {preview ? <span className="text-xs text-olive/70">(unsaved preview)</span> : stale ? <span className="text-xs text-olive/70">(out of date)</span> : null}
      <a href={resultsHref} className="ml-auto inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
        Full results
      </a>
    </div>
  );
}
