import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FullResults, SummaryBar } from "@/components/feaso/results";
import { stillToResolve } from "@/lib/sites/flags";
import { fullHref, isFullStep, STEP_LABELS, stepNeighbours } from "@/lib/sites/routes";
import { sydneyDay } from "@/lib/rules/label";
import { approvalsView } from "@/lib/sites/approvals-view";
import { claudeConfigured } from "@/lib/research/client.server";
import { appraisalGroup } from "@/lib/sites/documents-view";
import { DOCUMENT_COLUMNS, type DocumentRow } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppraisalSection } from "../../appraisal-section";
import { StepCloseOut } from "../../live-stage";
import { CostsPanel, FinancePanel, ProductPanel, SalesPanel, SitePanel, type PanelProps } from "../../panels";
import { historyLines } from "@/lib/sites/pathway-history";
import { PathwayStep } from "../../pathway-step";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../../site-chrome";
import { loadSitePage } from "../../site-data";
import { StepRail } from "../../step-rail";
import { SiteWorkspace } from "../../workspace";

export const metadata: Metadata = { title: "Full feasibility · JACulator" };

// Reading an appraisal carries on after its server action returns (after()), for up to 5 minutes.
export const maxDuration = 300;

type Props = { params: Promise<{ id: string; step: string }> };

/**
 * A full feasibility step (Package A2): Site and planning → Pathway → Product →
 * Sales → Costs → Finance and review. The editor for Admins and the site's
 * Analyst owner, read-only for everyone else.
 */
export default function FullStepPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <StepContent params={params} />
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

async function StepContent({ params }: Props) {
  const { id, step } = await params;
  if (!isFullStep(step)) notFound();
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const today = sydneyDay(new Date());
  const pathway = <PathwayStep siteId={id} devType={d.bundle.scenario?.dev_type ?? null} stage={d.stage} author={d.author} adopted={d.adoption?.adopted?.label ?? null} history={historyLines(d.bundle)} approvals={{ view: approvalsView(d.bundle, d.stage.evaluation, today), token: d.token, today, editable: d.editable }} />;
  const panel: PanelProps = { bundle: d.bundle, inputs: d.inputs, proposedHeight: d.proposedHeight, results: d.results };
  // Viewers see neither files nor findings.
  const docs = step === "sales" && d.author ? await (await createSupabaseServerClient()).from("site_documents").select(DOCUMENT_COLUMNS).eq("site_id", id).eq("kind", "appraisal").order("created_at") : null;
  const appraisal = docs && (
    <AppraisalSection siteId={id} token={d.token} bundle={d.bundle} people={d.people} group={docs.error ? null : appraisalGroup(docs.data as unknown as DocumentRow[], d.bundle.documentRuns ?? [], new Date())} editable={d.editable} available={claudeConfigured()} />
  );
  const flags = stillToResolve(d.bundle.site.research_status, d.results, d.inputs);
  const { back, next } = stepNeighbours(step);
  return (
    <SiteFrame data={d} current="full" crumb={STEP_LABELS[step]}>
      {d.editable ? (
        <SiteWorkspace bundle={d.bundle} token={d.token} view="full" step={step} results={d.results} source={d.source} stale={d.stale} planning={null} pathway={pathway} appraisal={appraisal} people={d.people} />
      ) : (
        <div className="space-y-4">
          <SummaryBar results={d.results} stale={d.stale} resultsHref={fullHref(id, "finance", "results")} />
          <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]" data-view="full" data-step={step}>
            <aside className="lg:sticky lg:top-16 lg:self-start">
              <StepRail siteId={id} step={step} />
            </aside>
            <div className="min-w-0 space-y-6">
              <h2 className="text-2xl font-semibold">{STEP_LABELS[step]}</h2>
              <StepCloseOut step={step} />
              {step === "pathway" && pathway}
              {step === "site" && <SitePanel {...panel} />}
              {step === "product" && <ProductPanel {...panel} />}
              {step === "sales" && <SalesPanel {...panel} canSeeLicensed={d.author} people={d.people} />}
              {step === "sales" && appraisal}
              {step === "costs" && <CostsPanel {...panel} />}
              {step === "finance" && (
                <>
                  <FinancePanel {...panel} />
                  <section id="results" aria-label="Results" className="scroll-mt-20">
                    <FullResults results={d.results} source={d.source} exit={String(d.inputs.scenario ?? "")} flags={flags} stale={d.stale} />
                  </section>
                </>
              )}
              <nav aria-label="Step" className="flex flex-wrap justify-between gap-3 border-t-2 border-olive/10 pt-3">
                {back ? (
                  <Link href={fullHref(id, back)} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline" data-testid="step-back">
                    ‹ Back: {STEP_LABELS[back]}
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link href={fullHref(id, next)} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline" data-testid="step-next">
                    Next: {STEP_LABELS[next]} ›
                  </Link>
                )}
              </nav>
            </div>
          </div>
        </div>
      )}
    </SiteFrame>
  );
}
