import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { STALE_RESERVATION_MINUTES } from "@/lib/spend/budget";
import { loadSpendOverview, type LogEntry } from "@/lib/spend/ledger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";

export const metadata: Metadata = { title: "Spend · Admin · Initial Feaso" };

export default function AdminSpendPage() {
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
        <Spend />
      </Suspense>
    </div>
  );
}

const aud = (n: number) => `A$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (n: number) => `US$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
const int = (n: number) => n.toLocaleString("en-AU");
const when = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });
const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const KIND = { research: "Research", paste_sales: "Paste extraction" } as const;

function statusText(e: LogEntry) {
  if (e.status === "settled") return e.overEstimate ? "Settled, over the estimate" : "Settled";
  if (e.status === "released") return "Released (no call made)";
  return e.notSettled ? "Not settled" : "Running";
}

async function Spend() {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  const overview = await loadSpendOverview(supabase, me.membership.orgId, now);
  if (!overview) return <Notice tone="error">Couldn&apos;t load spend. Reload to try again.</Notice>;
  const { summary: s, rate, log } = overview;
  const pctUsed = Math.min(100, Math.round(s.fraction * 100));

  return (
    <>
      <section aria-labelledby="month" className="space-y-4" data-testid="spend-panel">
        <h2 id="month" className="text-xl font-semibold">
          {monthName.format(now)}
        </h2>
        <p className="text-olive/85">
          <strong>{aud(s.totalAud)}</strong> of the <strong>{aud(s.capAud)}</strong> monthly research budget ({pctUsed}%).{" "}
          {aud(s.remainingAud)} left.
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
          <dt className="text-olive/70">Exchange rate</dt>
          <dd>A${rate} per US$</dd>
        </dl>
        {s.notSettled > 0 && (
          <Notice tone="info">
            {s.notSettled} run{s.notSettled === 1 ? "" : "s"} didn&apos;t finish settling (open more than {STALE_RESERVATION_MINUTES} minutes). Each still counts
            at its full reservation.
          </Notice>
        )}
        <p className="text-sm text-olive/70">
          Each run reserves its worst case first (A$12 for research, A$1 for a paste extraction) and is refused if that would pass the budget; the
          reservation is then replaced by the actual cost. Change the budget and rate on{" "}
          <Link href="/admin/settings" className="underline underline-offset-4">
            Settings
          </Link>
          . The Anthropic Console&apos;s own monthly limit is the backstop.
        </p>
      </section>

      <section aria-labelledby="log" className="space-y-4" data-testid="spend-log">
        <h2 id="log" className="text-xl font-semibold">
          Run log
        </h2>
        {!log.length ? (
          <Notice tone="info">No paid calls yet.</Notice>
        ) : (
          <ul className="divide-y-2 divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
            {log.map((e) => (
              <li key={e.id} className="grid gap-1 p-4 text-sm md:grid-cols-[1fr_auto]">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">
                    {KIND[e.kind]} ·{" "}
                    {e.siteId ? (
                      <Link href={`/sites/${e.siteId}`} className="underline underline-offset-4">
                        {e.siteName ?? "Site"}
                      </Link>
                    ) : (
                      "Site deleted"
                    )}
                  </p>
                  <p className="text-olive/70">
                    {when.format(new Date(e.createdAt))}
                    {e.by ? ` · ${e.by}` : ""}
                    {e.model ? ` · ${e.model}` : ""}
                  </p>
                  {e.status === "settled" && (
                    <p className="text-olive/70">
                      {int(e.usage.inputTokens)} input, {int(e.usage.cacheReadTokens)} cached, {int(e.usage.cacheWriteTokens)} cache-write, {int(e.usage.outputTokens)}{" "}
                      output tokens · {int(e.usage.searches)} searches · {int(e.usage.fetches)} fetches
                      {e.usage.models.length > 1 ? ` · served by ${e.usage.models.join(", ")}` : ""}
                    </p>
                  )}
                  {e.usage.unpriced.length > 0 && <p className="text-olive/70">Not in the price list, charged at the dearest rates: {e.usage.unpriced.join(", ")}</p>}
                </div>
                <div className="md:text-right">
                  <p className="font-medium">{e.costAud !== null ? aud(e.costAud) : `${aud(e.reservedAud)} reserved`}</p>
                  {e.costUsd !== null && <p className="text-olive/70">{usd(e.costUsd)}</p>}
                  <p className={e.overEstimate || e.notSettled ? "font-medium text-tan" : "text-olive/70"}>{statusText(e)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
