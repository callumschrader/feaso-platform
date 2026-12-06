import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Notice } from "@/components/ui";
import { FullResults, QuickResults, type ResultsSource } from "@/components/feaso/results";
import { requireUser } from "@/lib/auth/session";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { statusLabel } from "@/lib/sites/labels";
import { loadSiteBundle } from "@/lib/sites/load";
import { versionToken } from "@/lib/sites/edit";
import { stillToResolve } from "@/lib/sites/flags";
import { readResearch } from "@/lib/sites/research";
import { evaluateSite, isCurrent, readStoredResults, type StoredResults } from "@/lib/sites/results";
import { canEdit } from "@/lib/sites/save";
import { storedResultsCurrent } from "@/lib/sites/staleness.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SiteNotFound } from "./site-not-found";
import { CostsPanel, FinancePanel, ProductPanel, QuickInputs, ResearchPanel, SalesPanel, SitePanel, type PanelProps } from "./panels";
import { TABS, type Tab } from "./tabs";
import { SiteWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Site · Initial Feaso" };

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

  // Viewers see the saved results only, marked "Results out of date" when they
  // no longer match (checked server-side; only a yes/no comes back). Analysts
  // and Admins see the saved results when they're current, otherwise a
  // calculation made now.
  const stored = readStoredResults(bundle.scenario?.results);
  let results: StoredResults | null = stored;
  let source: ResultsSource = "saved";
  let stale = false;
  if (author) {
    stale = stored !== null && !isCurrent(stored, bundle);
    if (!isCurrent(stored, bundle)) {
      results = evaluateSite(bundle);
      source = "live";
    }
  } else if (stored) {
    try {
      stale = (await storedResultsCurrent(supabase, [bundle.site.id])).get(bundle.site.id) === false;
    } catch (e) {
      console.error("results check failed:", e instanceof Error ? e.message : "unknown");
    }
  }

  const req = buildEngineRequest(bundle);
  const panel: PanelProps = { bundle, inputs: req.inputs, proposedHeight: req.site.proposedHeight as number, results };
  const view = bundle.scenario?.mode === "full" ? "full" : "quick";
  const exit = String(req.inputs.scenario ?? "");
  const flags = stillToResolve(bundle.site.research_status, results, req.inputs);
  const s = bundle.site;
  const editable = canEdit({ userId: user.id, orgId: user.membership.orgId, role }, s);
  const tab = readTab(sp.tab);
  const research = <ResearchPanel research={readResearch(bundle.research)} canReadResearch={author} researchStatus={s.research_status} />;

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

      {editable ? (
        <SiteWorkspace
          bundle={bundle}
          token={versionToken(bundle)}
          view={view}
          tab={tab}
          results={results}
          source={source}
          stale={stale}
          research={research}
        />
      ) : view === "quick" ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="quick">
          <QuickInputs {...panel} />
          <aside aria-label="Quick screen result">
            <QuickResults results={results} source={source} exit={exit} flags={flags} stale={stale} />
          </aside>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="full">
          <FullView panel={panel} tab={tab} siteId={s.id} author={author} research={research} />
          <aside aria-label="Results" className="lg:sticky lg:top-4 lg:self-start">
            <FullResults results={results} source={source} exit={exit} flags={flags} stale={stale} />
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

function FullView({ panel, tab, siteId, author, research }: { panel: PanelProps; tab: Tab; siteId: string; author: boolean; research: ReactNode }) {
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
      {tab === "research" && research}
      {tab === "site" && <SitePanel {...panel} />}
      {tab === "product" && <ProductPanel {...panel} />}
      {tab === "sales" && <SalesPanel {...panel} canSeeLicensed={author} />}
      {tab === "costs" && <CostsPanel {...panel} />}
      {tab === "finance" && <FinancePanel {...panel} />}
    </div>
  );
}
