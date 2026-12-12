import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { STALE_RESERVATION_MINUTES } from "@/lib/spend/budget";
import { loadSpendOverview } from "@/lib/spend/ledger";
import { KIND_LABEL, REPORT_LABEL, fyLabel, fyOptions, parseFy, siteLabel, statusLabel, yearTotals, type ReportRow } from "@/lib/spend/report";
import { loadUsageReport } from "@/lib/spend/report.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";

export const metadata: Metadata = { title: "Spend · Admin · JACulator" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function AdminSpendPage({ searchParams }: Props) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-tan">Admin</p>
          <h1 className="text-3xl font-semibold">Spend</h1>
        </div>
        <AdminNav current="spend" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading spend…</p>}>
        <Spend searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const aud = (n: number) => `A$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (n: number) => `US$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usdFine = (n: number) => `US$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
const int = (n: number) => n.toLocaleString("en-AU");
const when = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });
const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "Australia/Sydney" });

async function Spend({ searchParams }: Props) {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  const sp = await searchParams;
  const fy = parseFy(sp.fy, now);
  const orgId = me.membership.orgId;
  const [overview, rows] = await Promise.all([loadSpendOverview(supabase, orgId, now), loadUsageReport(supabase, orgId, fy, now)]);
  if (!overview || !rows) return <Notice tone="error">Couldn&apos;t load spend. Reload to try again.</Notice>;
  const { summary: s, rate } = overview;
  const pctUsed = Math.min(100, Math.round(s.fraction * 100));
  const totals = yearTotals(rows, fy);

  return (
    <>
      <section aria-labelledby="month" className="space-y-4" data-testid="spend-panel">
        <h2 id="month" className="text-xl font-semibold">
          {`This month: ${monthName.format(now)}`}
        </h2>
        <p className="text-olive/85">
          <strong>{aud(s.totalAud)}</strong> of the <strong>{aud(s.capAud)}</strong> monthly research budget ({pctUsed}%). {aud(s.remainingAud)} left.
        </p>
        <div
          className="h-3 w-full max-w-xl overflow-hidden rounded-full bg-olive/10"
          role="meter"
          aria-label="Research budget used this month"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pctUsed}
        >
          <div className={`h-full ${s.band === "ok" ? "bg-olive" : "bg-tan"}`} style={{ width: `${pctUsed}%` }} />
        </div>
        {s.band === "near" && <Notice tone="info">Over 80% of this month&apos;s budget. Research is refused once a run&apos;s reservation no longer fits.</Notice>}
        {s.band === "used" && <Notice tone="error">This month&apos;s budget is used. Research is refused until next month or until the budget is raised.</Notice>}
        <dl className="grid max-w-xl grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-olive/70">Settled</dt>
          <dd>{aud(s.settledAud)}</dd>
          <dt className="text-olive/70">Reserved by runs in progress</dt>
          <dd>{aud(s.reservedAud)}</dd>
          <dt className="text-olive/70">Paid calls this month</dt>
          <dd>{int(s.runs)}</dd>
          <dt className="text-olive/70">Exchange rate now</dt>
          <dd>A${rate} per US$</dd>
        </dl>
        {s.notSettled > 0 && (
          <Notice tone="info">
            {s.notSettled} run{s.notSettled === 1 ? "" : "s"} didn&apos;t finish settling (open more than {STALE_RESERVATION_MINUTES} minutes). Each still counts at
            its full reservation.
          </Notice>
        )}
        <p className="text-sm text-olive/70">
          Each run reserves its worst case first (A$12 for research, A$1 for a paste extraction) and is refused if that would pass the budget; the reservation
          is then replaced by the actual cost. Change the budget and rate on{" "}
          <Link href="/admin/settings" className="underline underline-offset-4">
            Settings
          </Link>
          . The Anthropic Console&apos;s own monthly limit is the backstop.
        </p>
      </section>

      <section aria-labelledby="report" className="space-y-4" data-testid="spend-report">
        <h2 id="report" className="text-xl font-semibold">
          {`Usage report: financial year ${fyLabel(fy)}`}
        </h2>
        <p className="max-w-prose rounded-md border-2 border-tan bg-tan/10 px-4 py-3 text-sm" data-testid="report-label">
          {REPORT_LABEL}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="fy" className="block text-sm font-medium">
                Financial year (1 July to 30 June)
              </label>
              <select id="fy" name="fy" defaultValue={String(fy)} className={`${inputClass} w-auto`}>
                {fyOptions(now).map((y) => (
                  <option key={y} value={y}>
                    {fyLabel(y)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={buttonClass.secondary}>
              Show
            </button>
          </form>
          {/* A route handler, not a page: a plain link, so the browser downloads the file. */}
          <a href={`/admin/spend/export?fy=${fy}`} download className={buttonClass.primary} data-testid="export-csv">
            Export CSV
          </a>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full max-w-2xl text-sm" data-testid="fy-months">
            <caption className="sr-only">Costs by month, financial year {fyLabel(fy)}</caption>
            <thead>
              <tr className="border-b-2 border-olive/10 text-left">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Month
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Paid calls
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  US$
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  A$
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  A$ reserved, not settled
                </th>
              </tr>
            </thead>
            <tbody>
              {totals.months.map((t) => (
                <tr key={t.month} className="border-b border-olive/10">
                  <th scope="row" className="py-1.5 pr-4 text-left font-normal">
                    {t.label}
                  </th>
                  <td className="py-1.5 pr-4 text-right">{int(t.calls)}</td>
                  <td className="py-1.5 pr-4 text-right">{usd(t.usd)}</td>
                  <td className="py-1.5 pr-4 text-right">{aud(t.aud)}</td>
                  <td className="py-1.5 text-right">{t.reservedAud ? aud(t.reservedAud) : "–"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-olive/20 font-semibold" data-testid="fy-total">
                <th scope="row" className="py-2 pr-4 text-left">
                  Total {fyLabel(fy)}
                </th>
                <td className="py-2 pr-4 text-right">{int(totals.total.calls)}</td>
                <td className="py-2 pr-4 text-right">{usd(totals.total.usd)}</td>
                <td className="py-2 pr-4 text-right">{aud(totals.total.aud)}</td>
                <td className="py-2 text-right">{totals.total.reservedAud ? aud(totals.total.reservedAud) : "–"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="text-sm text-olive/70">US$ and A$ are settled costs. Each call is converted at the rate stored when it settled.</p>
      </section>

      <section aria-labelledby="log" className="space-y-4" data-testid="spend-log">
        <h2 id="log" className="text-xl font-semibold">
          {`Run log: ${fyLabel(fy)}`}
        </h2>
        {!rows.length ? <Notice tone="info">No paid calls in this financial year.</Notice> : <RunLog rows={rows} />}
      </section>
    </>
  );
}

function RunLog({ rows }: { rows: ReportRow[] }) {
  return (
    <ul className="divide-y-2 divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
      {rows.map((e) => {
        const status = statusLabel(e);
        const flagged = e.notSettled || status.includes("over the estimate");
        return (
          <li key={e.id} className="grid gap-1 p-4 text-sm md:grid-cols-[1fr_auto]">
            <div className="min-w-0 space-y-1">
              <p className="font-medium">
                {KIND_LABEL[e.kind]} ·{" "}
                {e.siteId ? (
                  <Link href={`/sites/${e.siteId}`} className="underline underline-offset-4">
                    {e.siteName ?? "Site"}
                  </Link>
                ) : (
                  siteLabel(e)
                )}
              </p>
              <p className="text-olive/70">
                {when.format(new Date(e.createdAt))}
                {e.by ? ` · ${e.by}` : ""}
                {e.model ? ` · ${e.model}` : ""}
              </p>
              {e.status === "settled" && (
                <p className="text-olive/70">
                  {int(e.inputTokens)} input, {int(e.cacheReadTokens)} cached, {int(e.cacheWriteTokens)} cache-write, {int(e.outputTokens)} output tokens ·{" "}
                  {int(e.searches)} searches · {int(e.fetches)} fetches
                  {e.models.length > 1 ? ` · served by ${e.models.join(", ")}` : ""}
                </p>
              )}
              {e.unpriced.length > 0 && <p className="text-olive/70">Not in the price list, charged at the dearest rates: {e.unpriced.join(", ")}</p>}
            </div>
            <div className="md:text-right">
              <p className="font-medium">{e.costAud !== null ? aud(e.costAud) : `${aud(e.reservedAud)} reserved`}</p>
              {e.costUsd !== null && (
                <p className="text-olive/70">
                  {usdFine(e.costUsd)} at A${e.rate}
                </p>
              )}
              <p className={flagged ? "font-medium text-tan" : "text-olive/70"}>{status}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
