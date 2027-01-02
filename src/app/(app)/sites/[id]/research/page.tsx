import { packsOf } from "@/lib/rules/versions";
import type { Metadata } from "next";
import { Suspense } from "react";
import { loadSpendNotice } from "@/components/spend-notice";
import { claudeConfigured } from "@/lib/research/client.server";
import { councilChecks, pathwayEvaluation } from "@/lib/sites/pathways";
import { duplexBeds, readPlanningRun, ruleSiteOf, siteAreaOf } from "@/lib/sites/planning-view";
import { readResearch } from "@/lib/sites/research";
import { readResearchRun } from "@/lib/sites/research-run-view";
import { researchState } from "@/lib/sites/research-state";
import { ResearchPanel } from "../panels";
import { PathwaysPanel } from "../pathways-panel";
import { PlanningPanel } from "../planning-panel";
import { ResearchRunPanel } from "../research-panel";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../site-chrome";
import { loadSitePage } from "../site-data";

export const metadata: Metadata = { title: "Research · JACulator" };

// Claude research carries on after its server action returns (after()), for up to 5 minutes.
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

/**
 * Research (Package A1): the planning lookup, Claude research, the
 * differences to Accept or Reject, and earlier (imported) research. Viewers
 * can't read research runs (RLS), so they get a note only.
 */
export default function ResearchPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <ResearchContent params={params} />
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

async function ResearchContent({ params }: Props) {
  const { id } = await params;
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const s = d.bundle.site;
  if (!d.author) {
    return (
      <SiteFrame data={d} current="research">
        <ResearchPanel research={null} canReadResearch={false} />
      </SiteFrame>
    );
  }
  const lookupAt = d.bundle.planning && ["ok", "partial"].includes(d.bundle.planning.status) ? d.bundle.planning.started_at : null;
  const state = researchState(d.bundle, { author: d.author, editable: d.editable });
  const spend = d.editable ? { ...(await loadSpendNotice(d.user.membership.orgId)), isAdmin: d.role === "admin" } : null;
  return (
    <SiteFrame data={d} current="research">
      <div className="max-w-3xl space-y-8" data-testid="research-page">
        <PlanningPanel siteId={s.id} token={d.token} view={readPlanningRun(d.bundle.planning, packsOf(d.bundle), undefined, siteAreaOf(d.bundle.site), duplexBeds(d.bundle), ruleSiteOf(d.bundle))} editable={d.editable} hasAddress={!!s.address?.trim()} />
        <PathwaysPanel evaluation={pathwayEvaluation(d.bundle)} />
        <ResearchRunPanel
          // A run started elsewhere starts the panel again, so it follows that run.
          key={d.bundle.researchTry?.id ?? d.bundle.researchRun?.id ?? "none"}
          state={state}
          early={s.status === "screening"}
          spend={spend}
          siteId={s.id}
          token={d.token}
          view={readResearchRun(d.bundle.researchRun, d.bundle.sales)}
          editable={d.editable}
          hasAddress={!!s.address?.trim()}
          council={councilChecks(d.bundle)}
          available={claudeConfigured()}
          lookupAgeDays={lookupAt ? daysSince(lookupAt) : null}
          legacy={<ResearchPanel research={readResearch(d.bundle.research)} canReadResearch title="Earlier research (imported)" />}
        />
      </div>
    </SiteFrame>
  );
}

/** Whole days since an ISO time (request-time page, so the clock is read per request). */
function daysSince(iso: string): number {
  return Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
}
