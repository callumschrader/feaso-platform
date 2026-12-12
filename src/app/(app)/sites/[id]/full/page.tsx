import type { Metadata } from "next";
import { Suspense } from "react";
import { FullResults, PhoneSummary } from "@/components/feaso/results";
import { stillToResolve } from "@/lib/sites/flags";
import { readFullTab } from "@/lib/sites/routes";
import { CostsPanel, FinancePanel, ProductPanel, SalesPanel, SitePanel, type PanelProps } from "../panels";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../site-chrome";
import { loadSitePage } from "../site-data";
import { TabBar } from "../tab-bar";
import { SiteWorkspace } from "../workspace";

export const metadata: Metadata = { title: "Full analysis · JACulator" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The full analysis tabs (Package A2 turns them into steps). Editor or read-only, as on the quick screen. */
export default function FullPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <FullContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Loading() {
  return (
    <div className="space-y-2">
      <SitesCrumb />
      <p className="text-olive/70">Loading site…</p>
    </div>
  );
}

async function FullContent({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = readFullTab(sp.tab);
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const panel: PanelProps = { bundle: d.bundle, inputs: d.inputs, proposedHeight: d.proposedHeight, results: d.results };
  const flags = stillToResolve(d.bundle.site.research_status, d.results, d.inputs);
  return (
    <SiteFrame data={d} current="full">
      {d.editable ? (
        <SiteWorkspace bundle={d.bundle} token={d.token} view="full" tab={tab} results={d.results} source={d.source} stale={d.stale} planning={null} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="full">
          <PhoneSummary results={d.results} view="full" stale={d.stale} />
          <div className="min-w-0 space-y-6">
            <TabBar siteId={d.bundle.site.id} tab={tab} />
            {tab === "site" && <SitePanel {...panel} />}
            {tab === "product" && <ProductPanel {...panel} />}
            {tab === "sales" && <SalesPanel {...panel} canSeeLicensed={d.author} />}
            {tab === "costs" && <CostsPanel {...panel} />}
            {tab === "finance" && <FinancePanel {...panel} />}
          </div>
          <aside id="results" aria-label="Results" className="scroll-mt-4 lg:sticky lg:top-4 lg:self-start">
            <FullResults results={d.results} source={d.source} exit={String(d.inputs.scenario ?? "")} flags={flags} stale={d.stale} />
          </aside>
        </div>
      )}
    </SiteFrame>
  );
}
