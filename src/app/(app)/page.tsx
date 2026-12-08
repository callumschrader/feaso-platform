import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { OutOfDatePill, VerdictChip } from "@/components/feaso/bits";
import { SpendNotice } from "@/components/spend-notice";
import { buttonClass, Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { money, pct } from "@/lib/sites/format";
import { devTypeLabel, formatUpdated, statusLabel } from "@/lib/sites/labels";
import { listSummary, type ListSummary } from "@/lib/sites/list";
import { storedResultsCurrent } from "@/lib/sites/staleness.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Sites · Initial Feaso" };

export default function SitesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Sites</h1>
      <Suspense fallback={<p className="text-olive/70">Loading sites…</p>}>
        <SiteList />
      </Suspense>
    </div>
  );
}

type SiteRow = { id: string; name: string; address: string | null; status: string; updated_at: string; active_scenario_id: string | null };

async function SiteList() {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  // RLS decides which sites this person can see; the org filter keeps it to their organisation.
  const { data, error } = await supabase
    .from("sites")
    .select("id, name, address, status, updated_at, active_scenario_id")
    .eq("org_id", user.membership.orgId)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (error) {
    console.error("sites list failed:", error.code);
    return <Notice tone="error">Couldn&apos;t load sites. Refresh the page to try again.</Notice>;
  }
  const sites = (data ?? []) as SiteRow[];
  const canAdd = user.membership.role !== "viewer";
  const newSite = canAdd && (
    <div className="space-y-3">
      <SpendNotice orgId={user.membership.orgId} isAdmin={user.membership.role === "admin"} />
      <Link href="/sites/new" className={buttonClass.primary}>
        New site
      </Link>
    </div>
  );
  if (!sites.length) {
    return (
      <div className="space-y-3">
        {newSite}
        <Notice tone="info">No sites yet.</Notice>
      </div>
    );
  }

  // Saved results of each site's active scenario (only the small summary is fetched).
  const scenarioIds = sites.map((s) => s.active_scenario_id).filter((x): x is string => !!x);
  const summaries = new Map<string, ListSummary>();
  const devTypes = new Map<string, string>();
  if (scenarioIds.length) {
    const res = await supabase.from("scenarios").select("id, dev_type, mode, status:results->status, summary:results->summary").in("id", scenarioIds);
    if (res.error) console.error("scenario summaries failed:", res.error.code);
    for (const row of res.data ?? []) {
      summaries.set(row.id as string, listSummary(row));
      devTypes.set(row.id as string, row.dev_type as string);
    }
  }
  const summaryOf = (s: SiteRow) => (s.active_scenario_id ? summaries.get(s.active_scenario_id) : undefined) ?? listSummary(null);
  const typeOf = (s: SiteRow) => devTypeLabel(s.active_scenario_id ? devTypes.get(s.active_scenario_id) : null);

  // Saved results that no longer match the inputs or the engine (booleans only; see staleness.ts).
  const saved = sites.filter((s) => {
    const x = summaryOf(s);
    return x.verdict !== null || x.incomplete || x.profit !== null;
  });
  let current = new Map<string, boolean>();
  try {
    current = await storedResultsCurrent(supabase, saved.map((s) => s.id));
  } catch (e) {
    console.error("results check failed:", e instanceof Error ? e.message : "unknown");
  }
  const outOfDate = (s: SiteRow) => current.get(s.id) === false;

  return (
    <section aria-label="Sites" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-olive/70">
          {sites.length} {sites.length === 1 ? "site" : "sites"}. Verdict and figures are from each site&apos;s last saved results.
        </p>
        {newSite}
      </div>

      {/* Phone: cards */}
      <ul className="divide-y-2 divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 md:hidden">
        {sites.map((s) => (
          <li key={s.id} className="space-y-1 p-4">
            <Link href={`/sites/${s.id}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              {s.name}
            </Link>
            {s.address && <p className="text-sm text-olive/80">{s.address}</p>}
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-sm">
              <dt className="text-olive/70">Type</dt>
              <dd>{typeOf(s)}</dd>
              <dt className="text-olive/70">Status</dt>
              <dd>{statusLabel(s.status)}</dd>
              <dt className="text-olive/70">Verdict</dt>
              <dd>
                <VerdictChip verdict={summaryOf(s).verdict} incomplete={summaryOf(s).incomplete} />
                {outOfDate(s) && <> <OutOfDatePill /></>}
              </dd>
              <dt className="text-olive/70">Profit</dt>
              <dd className="tabular-nums">{money(summaryOf(s).profit)}</dd>
              <dt className="text-olive/70">Margin on cost</dt>
              <dd className="tabular-nums">{pct(summaryOf(s).marginOnCost)}</dd>
              <dt className="text-olive/70">Updated</dt>
              <dd>{formatUpdated(s.updated_at)}</dd>
            </dl>
          </li>
        ))}
      </ul>

      {/* Wider screens: table */}
      <div className="hidden overflow-x-auto rounded-lg border-2 border-olive/10 bg-white/50 md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Sites, most recently updated first</caption>
          <thead className="border-b-2 border-olive/10 text-olive/80">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Address</th>
              <th scope="col" className="px-4 py-3 font-medium">Type</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Verdict</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Profit</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Margin on cost</th>
              <th scope="col" className="px-4 py-3 font-medium">Last updated</th>
            </tr>
          </thead>
          <tbody className="divide-y-2 divide-olive/10">
            {sites.map((s) => (
              <tr key={s.id}>
                <th scope="row" className="px-4 py-3 font-medium">
                  <Link href={`/sites/${s.id}`} className="underline underline-offset-4">
                    {s.name}
                  </Link>
                </th>
                <td className="px-4 py-3">{s.address ?? "—"}</td>
                <td className="px-4 py-3 whitespace-nowrap">{typeOf(s)}</td>
                <td className="px-4 py-3 whitespace-nowrap">{statusLabel(s.status)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <VerdictChip verdict={summaryOf(s).verdict} incomplete={summaryOf(s).incomplete} />
                {outOfDate(s) && <> <OutOfDatePill /></>}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{money(summaryOf(s).profit)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{pct(summaryOf(s).marginOnCost)}</td>
                <td className="px-4 py-3 whitespace-nowrap">{formatUpdated(s.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
