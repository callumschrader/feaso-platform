import { packsOf } from "@/lib/rules/versions";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PhoneSummary, QuickResults } from "@/components/feaso/results";
import { stillToResolve } from "@/lib/sites/flags";
import { duplexBeds, readPlanningRun, ruleSiteOf, siteAreaOf } from "@/lib/sites/planning-view";
import { PlanningPanel } from "../planning-panel";
import { QuickInputs } from "../panels";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../site-chrome";
import { loadSitePage } from "../site-data";
import { SiteWorkspace } from "../workspace";

export const metadata: Metadata = { title: "Quick screen · JACulator" };

// Research started from the banner carries on after its server action returns (after()), for up to 5 minutes.
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

/** The quick screen: the editor for Admins and the site's Analyst owner, read-only for everyone else. */
export default function QuickPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <QuickContent params={params} />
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

async function QuickContent({ params }: Props) {
  const { id } = await params;
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const s = d.bundle.site;
  // Viewers can't read research runs (RLS), so they get no lookup panel.
  const planning = d.author ? (
    <PlanningPanel siteId={s.id} token={d.token} view={readPlanningRun(d.bundle.planning, packsOf(d.bundle), undefined, siteAreaOf(d.bundle.site), duplexBeds(d.bundle), ruleSiteOf(d.bundle))} editable={d.editable} hasAddress={!!s.address?.trim()} />
  ) : null;
  const flags = stillToResolve(s.research_status, d.results, d.inputs);
  return (
    <SiteFrame data={d} current="quick">
      {d.editable ? (
        <SiteWorkspace bundle={d.bundle} token={d.token} view="quick" step="site" results={d.results} source={d.source} stale={d.stale} planning={planning} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="quick">
          <PhoneSummary results={d.results} view="quick" stale={d.stale} />
          <div className="min-w-0 space-y-6">
            {planning}
            <QuickInputs bundle={d.bundle} inputs={d.inputs} proposedHeight={d.proposedHeight} results={d.results} />
          </div>
          <aside id="results" aria-label="Quick screen result" className="scroll-mt-4">
            <QuickResults results={d.results} source={d.source} exit={String(d.inputs.scenario ?? "")} flags={flags} stale={d.stale} />
          </aside>
        </div>
      )}
    </SiteFrame>
  );
}
