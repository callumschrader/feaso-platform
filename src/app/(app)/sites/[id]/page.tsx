import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { FullResults, QuickResults, type ResultsSource } from "@/components/feaso/results";
import { requireUser } from "@/lib/auth/session";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { statusLabel } from "@/lib/sites/labels";
import { loadSiteBundle } from "@/lib/sites/load";
import { readResearch } from "@/lib/sites/research";
import { evaluateSite, isCurrent, readStoredResults, type StoredResults } from "@/lib/sites/results";
import { money } from "@/lib/sites/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SiteNotFound } from "./site-not-found";
import { CostsPanel, FinancePanel, n, ProductPanel, QuickInputs, ResearchPanel, SalesPanel, SitePanel, type PanelProps } from "./panels";

export const metadata: Metadata = { title: "Site · Initial Feaso" };

const TABS = [
  ["research", "Research"],
  ["site", "Site & planning"],
  ["product", "Product"],
  ["sales", "Sales"],
  ["costs", "Costs"],
  ["finance", "Finance"],
] as const;
type Tab = (typeof TABS)[number][0];

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function SitePage({ params, searchParams }: Props) {
  return (
    <div className="space-y-6">
      <Link href="/" className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline">
        ← Sites
      </Link>
      {/* params are request-time data under cacheComponents, so they're read inside Suspense. */}
      <Suspense fallback={<p className="text-olive/70">Loading site…</p>}>
        <SiteContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SiteContent({ params, searchParams }: Props) {
  // URL data first: the route's shared App Shell is rendered without params,
  // so it stops here, before any session code runs (Supabase reads the clock,
  // which Cache Components refuses during a prerender).
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const role = user.membership.role;
  // Analysts and Admins can read research and licensed sales; Viewers can't (RLS).
  const author = role === "admin" || role === "analyst";

  const supabase = await createSupabaseServerClient();
  let bundle;
  try {
    bundle = await loadSiteBundle(supabase, id, { includeResearch: author });
  } catch (e) {
    console.error("site load failed:", e instanceof Error ? e.message : "unknown");
    return <Notice tone="error">Couldn&apos;t load this site. Refresh the page to try again.</Notice>;
  }
  // RLS returns nothing for a site this person can't read; the org check is belt and braces.
  if (!bundle || bundle.site.org_id !== user.membership.orgId) return <SiteNotFound />;

  // Viewers see the saved results only. Analysts and Admins see the saved
  // results when they're current, otherwise a calculation made now.
  const stored = readStoredResults(bundle.scenario?.results);
  let results: StoredResults | null = stored;
  let source: ResultsSource = "saved";
  if (author && !isCurrent(stored, bundle)) {
    results = evaluateSite(bundle);
    source = "live";
  }

  const req = buildEngineRequest(bundle);
  const panel: PanelProps = { bundle, inputs: req.inputs, proposedHeight: req.site.proposedHeight as number, results };
  const view = bundle.scenario?.mode === "full" ? "full" : "quick";
  const exit = String(req.inputs.scenario ?? "");
  const flags = stillToResolve(bundle.site.research_status, results, req.inputs, n(req.inputs, "priceOverride") ?? 0);
  const s = bundle.site;

  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold">{s.name}</h1>
        {s.address && <p className="text-olive/80">{s.address}</p>}
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Site details">
          <li className="rounded-full bg-olive/10 px-3 py-1">{statusLabel(s.status)}</li>
          <li className="rounded-full bg-olive/10 px-3 py-1">{view === "full" ? "Full analysis" : "Quick screen"}</li>
          <li className="rounded-full bg-olive/10 px-3 py-1">{s.visibility === "organisation" ? "Shared with the organisation" : "Private"}</li>
        </ul>
        {!bundle.scenario && <Notice tone="info">This site has no scenario yet.</Notice>}
      </header>

      {view === "quick" ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="quick">
          <QuickInputs {...panel} />
          <aside aria-label="Quick screen result">
            <QuickResults results={results} source={source} exit={exit} flags={flags} />
          </aside>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="full">
          <FullView panel={panel} tab={readTab(sp.tab)} siteId={s.id} author={author} />
          <aside aria-label="Results" className="lg:sticky lg:top-4 lg:self-start">
            <FullResults results={results} source={source} exit={exit} flags={flags} />
          </aside>
        </div>
      )}
    </article>
  );
}

function readTab(v: string | string[] | undefined): Tab {
  const t = Array.isArray(v) ? v[0] : v;
  return TABS.some(([k]) => k === t) ? (t as Tab) : "research";
}

function FullView({ panel, tab, siteId, author }: { panel: PanelProps; tab: Tab; siteId: string; author: boolean }) {
  return (
    <div className="min-w-0 space-y-6">
      <nav aria-label="Full analysis sections" className="-mx-4 overflow-x-auto px-4">
        <ul className="flex gap-1 border-b-2 border-olive/10">
          {TABS.map(([key, label]) => (
            <li key={key}>
              <Link
                href={`/sites/${siteId}?tab=${key}`}
                aria-current={key === tab ? "page" : undefined}
                className={`inline-flex min-h-11 items-center px-3 font-medium whitespace-nowrap ${
                  key === tab ? "-mb-0.5 border-b-4 border-tan" : "text-olive/75 hover:text-olive"
                }`}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {tab === "research" && (
        <ResearchPanel research={readResearch(panel.bundle.research)} canReadResearch={author} researchStatus={panel.bundle.site.research_status} />
      )}
      {tab === "site" && <SitePanel {...panel} />}
      {tab === "product" && <ProductPanel {...panel} />}
      {tab === "sales" && <SalesPanel {...panel} canSeeLicensed={author} />}
      {tab === "costs" && <CostsPanel {...panel} />}
      {tab === "finance" && <FinancePanel {...panel} />}
    </div>
  );
}

/** Extra "still to resolve" items, as the current tool listed them. */
function stillToResolve(researchStatus: string, results: StoredResults | null, inputs: Record<string, unknown>, priceOverride: number): string[] {
  const flags: string[] = [];
  if (researchStatus !== "done") flags.push("Address not yet researched");
  const a = results?.analysis;
  if (a && !a.comps.n && !priceOverride) flags.push("No sales evidence entered");
  const headroom = results?.summary?.landHeadroom ?? null;
  if (headroom !== null && headroom < 0) flags.push(`Purchase price is ${money(-headroom)} above the residual land value`);
  if (a && inputs.scenario !== "Sell both" && a.shortfall) {
    flags.push(`Retained dwelling: ${money(a.shortfall)} of cost left in it`);
  }
  return flags;
}
