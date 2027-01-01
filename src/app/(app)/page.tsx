import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { OutOfDatePill, VerdictChip } from "@/components/feaso/bits";
import { SpendNotice } from "@/components/spend-notice";
import { buttonClass, Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { money, pct, quantity } from "@/lib/sites/format";
import { formatUpdated, statusLabel } from "@/lib/sites/labels";
import { ACTIVE_STAGES, listHref, parseListQuery, sortHref, type ListQuery, type PipelineRow, type SortKey, type StageFilter } from "@/lib/sites/list";
import { LIST_LIMIT, type Pipeline } from "@/lib/sites/pipeline";
import { sitesPipeline } from "@/lib/sites/pipeline.server";
import { TwoFactorBanner } from "./account/two-factor-controls";
import { ClickRow } from "./click-row";

export const metadata: Metadata = { title: "Sites · JACulator" };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default function SitesPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-5">
      <Suspense
        fallback={
          <>
            <h1 className="text-3xl font-semibold">Sites</h1>
            <p className="text-olive/70">Loading sites…</p>
          </>
        }
      >
        <SiteList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** The Sites pipeline (Package A3): saved results only, nothing is calculated here. */
async function SiteList({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const query = parseListQuery(await searchParams);
  const { orgId, role } = user.membership;
  let list: Pipeline;
  try {
    list = await sitesPipeline({ orgId, role, userId: user.id }, query);
  } catch (e) {
    console.error("sites list failed:", e instanceof Error ? e.message : "unknown");
    return (
      <>
        <h1 className="text-3xl font-semibold">Sites</h1>
        <Notice tone="error">Couldn&apos;t load sites. Refresh the page to try again.</Notice>
      </>
    );
  }
  const { rows, counts, total } = list;
  return (
    <>
      {role !== "admin" && !user.twoFactor.on && !user.twoFactor.promptDismissed && <TwoFactorBanner />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Sites</h1>
        {role !== "viewer" && (
          <Link href="/sites/new" className={buttonClass.primary}>
            New site
          </Link>
        )}
      </div>
      {role !== "viewer" && <SpendNotice orgId={orgId} isAdmin={role === "admin"} />}
      {total === 0 ? (
        <Notice tone="info">No sites yet.</Notice>
      ) : (
        <>
          <Filters query={query} counts={counts} />
          {total >= LIST_LIMIT && <Notice tone="info">Showing the {LIST_LIMIT} most recently updated sites.</Notice>}
          {rows.length === 0 ? (
            <Notice tone="info">{query.stage === "active" ? "No active sites." : `No sites at ${statusLabel(query.stage)}.`}</Notice>
          ) : (
            <section aria-label="Sites" data-testid="sites-list" data-filter={query.stage}>
              <Cards rows={rows} />
              <Table rows={rows} query={query} viewer={role === "viewer"} />
            </section>
          )}
        </>
      )}
    </>
  );
}

function Filters({ query, counts }: { query: ListQuery; counts: Record<StageFilter, number> }) {
  const chip = (f: StageFilter, label: string) => (
    <li key={f}>
      <Link
        href={listHref({ ...query, stage: f })}
        aria-current={query.stage === f ? "true" : undefined}
        data-filter-chip={f}
        className={`inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-medium ${query.stage === f ? "border-olive bg-olive text-cream" : "border-olive/25 bg-white/50 hover:bg-olive/5"}`}
      >
        {`${label} · ${counts[f]}`}
      </Link>
    </li>
  );
  return (
    <nav aria-label="Filter by stage" className="flex flex-wrap gap-x-6 gap-y-2">
      <ul className="flex flex-wrap gap-2">
        {chip("active", "Active")}
        {ACTIVE_STAGES.map((s) => chip(s, statusLabel(s)))}
      </ul>
      <ul className="flex flex-wrap gap-2" aria-label="Closed">
        {(["acquired", "not_proceeding"] as const).map((s) => chip(s, statusLabel(s)))}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Cells, shared by the cards and the table                             */
/* ------------------------------------------------------------------ */

function Where({ r }: { r: PipelineRow }) {
  const line = [r.address, r.area === null ? null : quantity(r.area, "m²")].filter(Boolean).join(" · ");
  return (
    <>
      {line && <span className="block text-sm font-normal text-olive/75">{line}</span>}
      {r.createdBy && <span className="block text-sm font-normal text-olive/75" data-testid="created-by">{`Created by ${r.createdBy}`}</span>}
      {r.archive && (
        <span className="block text-sm font-normal break-words text-olive/75" data-testid="archive-reason">
          {r.archive.reason}
          {r.archive.at && ` (${formatUpdated(r.archive.at).split(",")[0]})`}
        </span>
      )}
    </>
  );
}

function Pathway({ r }: { r: PipelineRow }) {
  if (!r.pathway) return <>—</>;
  return (
    <>
      {r.pathway.text}
      {r.pathway.mark && <span className={`block text-xs ${r.pathway.mark === "Adopted" ? "font-semibold" : "text-olive/70"}`}>{r.pathway.mark}</span>}
    </>
  );
}

const Council = ({ r }: { r: PipelineRow }) => (
  <>
    {r.council ?? "—"}
    {r.packed && <span className="block text-xs text-olive/70">Rule pack</span>}
  </>
);

function Verdict({ r }: { r: PipelineRow }) {
  return (
    <>
      <VerdictChip verdict={r.verdict} incomplete={r.incomplete} />
      {r.resultsOld && (
        <span className="mt-1 block">
          <OutOfDatePill />
        </span>
      )}
    </>
  );
}

function ToResolve({ r }: { r: PipelineRow }) {
  if (r.toResolve === null) {
    return (
      <>
        —
        {r.listOld && (
          <span data-testid="count-out-of-date" className="mt-1 block text-xs text-olive/75" title="The rules, the site or its research have changed since this was worked out">
            {r.listOld === "open" ? "Open the site to refresh" : "Refreshes when someone who can edit it opens it"}
          </span>
        )}
      </>
    );
  }
  return (
    <>
      <span data-to-resolve={r.toResolve} className={`inline-block min-w-8 rounded-full px-2.5 py-0.5 text-center text-sm font-semibold ${r.toResolve ? "bg-olive text-cream" : "border border-olive/40"}`}>
        {r.toResolve}
      </span>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Phone and tablet: cards. Wide screens: the table.                    */
/* ------------------------------------------------------------------ */

function Cards({ rows }: { rows: PipelineRow[] }) {
  return (
    <ul className="space-y-3 lg:hidden">
      {rows.map((r) => (
        <li key={r.id} className="relative space-y-2 rounded-xl border-2 border-olive/10 bg-white/50 p-4 hover:bg-olive/5" data-testid="site-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {/* The link covers the whole card. */}
              <Link href={r.href} className="font-semibold break-words underline underline-offset-4 after:absolute after:inset-0 after:rounded-xl">
                {r.name}
              </Link>
              <Where r={r} />
            </div>
            <div className="shrink-0 text-right">
              <Verdict r={r} />
            </div>
          </div>
          <p className="text-sm">
            <span className="font-medium">{statusLabel(r.stage)}</span>
            {r.council && <span className="text-olive/75"> · {r.council}</span>}
          </p>
          {r.pathway && (
            <p className="text-sm">
              {r.pathway.mark && <span className="text-olive/75">{r.pathway.mark}: </span>}
              {r.pathway.text}
            </p>
          )}
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <div>
              <dt className="text-olive/70">Margin</dt>
              <dd className="font-semibold tabular-nums">{pct(r.marginOnCost)}</dd>
            </div>
            <div>
              <dt className="text-olive/70">Max offer</dt>
              <dd className="font-semibold tabular-nums">{money(r.maxOffer)}</dd>
            </div>
            <div>
              <dt className="text-olive/70">To resolve</dt>
              <dd>
                <ToResolve r={r} />
              </dd>
            </div>
          </dl>
          <p className="text-xs text-olive/70">Updated {formatUpdated(r.updated)}</p>
        </li>
      ))}
    </ul>
  );
}

const COLUMNS: { key: SortKey; label: string; right?: boolean }[] = [
  { key: "site", label: "Site" },
  { key: "council", label: "Council" },
  { key: "stage", label: "Stage" },
  { key: "pathway", label: "Pathway" },
  { key: "verdict", label: "Verdict" },
  { key: "margin", label: "Margin on cost", right: true },
  { key: "offer", label: "Max offer", right: true },
  { key: "resolve", label: "To resolve", right: true },
  { key: "updated", label: "Last updated" },
];

function Table({ rows, query, viewer }: { rows: PipelineRow[]; query: ListQuery; viewer: boolean }) {
  const cell = "px-3 py-3 align-top";
  return (
    <div className="hidden overflow-x-auto rounded-xl border-2 border-olive/10 bg-white/50 lg:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Sites by stage. Choose a column heading to sort.</caption>
        <thead className="border-b-2 border-olive/10 text-olive/80">
          <tr>
            {COLUMNS.map((c) => {
              const on = query.sort === c.key;
              return (
                <th key={c.key} scope="col" aria-sort={on ? (query.dir === "asc" ? "ascending" : "descending") : undefined} className={`px-3 font-medium ${c.right ? "text-right" : ""}`}>
                  {viewer && c.key === "resolve" ? (
                    c.label
                  ) : (
                    <Link href={sortHref(query, c.key)} scroll={false} className={`inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline ${on ? "font-semibold text-olive" : ""}`}>
                      {c.label}
                      <span aria-hidden>{on ? (query.dir === "asc" ? "▲" : "▼") : ""}</span>
                    </Link>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y-2 divide-olive/10">
          {rows.map((r) => (
            <ClickRow key={r.id} href={r.href}>
              <th scope="row" className={`${cell} min-w-44 font-medium`}>
                <Link href={r.href} className="underline underline-offset-4">
                  {r.name}
                </Link>
                <Where r={r} />
              </th>
              <td className={cell}>
                <Council r={r} />
              </td>
              <td className={`${cell} whitespace-nowrap`}>{statusLabel(r.stage)}</td>
              <td className={cell}>
                <Pathway r={r} />
              </td>
              <td className={`${cell} whitespace-nowrap`}>
                <Verdict r={r} />
              </td>
              <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>{pct(r.marginOnCost)}</td>
              <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>{money(r.maxOffer)}</td>
              <td className={`${cell} text-right`}>
                <ToResolve r={r} />
              </td>
              <td className={cell}>{formatUpdated(r.updated)}</td>
            </ClickRow>
          ))}
        </tbody>
      </table>
    </div>
  );
}
