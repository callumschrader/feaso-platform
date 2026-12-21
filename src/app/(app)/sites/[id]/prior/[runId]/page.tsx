import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Section } from "@/components/feaso/bits";
import { buttonClass, Notice } from "@/components/ui";
import { KIND_LABELS, pagesText } from "@/lib/documents/files";
import { readStepDocument, reviewOf, startingDecisions } from "@/lib/sites/document-review";
import { priorHref } from "@/lib/sites/routes";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../../site-chrome";
import { loadSitePage } from "../../site-data";
import { MoneyReview } from "./money-review";
import { Review } from "./review";

export const metadata: Metadata = { title: "Document findings · JACulator" };

type Props = { params: Promise<{ id: string; runId: string }> };

/** One document's findings (Package C1). Viewers can't read runs, so they get "no findings here". */
export default function DocumentPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="space-y-2">
          <SitesCrumb />
          <p className="text-olive/70">Loading findings…</p>
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { id, runId } = await params;
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const step = readStepDocument(d.bundle.documentRuns?.find((r) => r.id === runId)?.step_document);
  const back = (
    <Link href={priorHref(id)} className={buttonClass.quiet}>
      ‹ Prior to offer
    </Link>
  );
  if (step?.money && !step.output) {
    return (
      <SiteFrame data={d} current="prior">
        <div className="space-y-5">
          {back}
          <Section title={`${KIND_LABELS[step.kind]}: what it says`} intro={`Claude read page${step.pages.length === 1 ? "" : "s"} ${pagesText(step.pages)}. Names, ABNs and contact details are left out. Check each figure against the document, correct the form, then apply.`}>
            {step.issues.length > 0 && (
              <Notice tone="info">
                <p className="font-semibold">Left out or unclear</p>
                <ul className="list-disc pl-5">
                  {step.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {step.review ? (
              <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="document-reviewed">
                {step.review.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2 text-sm">
                    <span>
                      {i.label}: {i.display}
                    </span>
                    <span className="font-semibold">{i.decision === "applied" ? "Applied" : "Set aside"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <MoneyReview key={d.token} siteId={id} token={d.token} runId={runId} money={step.money} bundle={d.bundle} editable={d.editable} />
            )}
          </Section>
        </div>
      </SiteFrame>
    );
  }
  if (!step?.output) {
    return (
      <SiteFrame data={d} current="prior">
        {back}
        <Notice tone="info">There are no findings here.</Notice>
      </SiteFrame>
    );
  }
  const review = reviewOf(d.bundle, step.output);
  const property = [...new Set(step.output.property.flatMap((p) => [p.lotDp, p.address].filter(Boolean)))].join(", ");
  const site = [d.bundle.site.lot_dp, d.bundle.site.address].filter(Boolean).join(", ");
  return (
    <SiteFrame data={d} current="prior">
      <div className="space-y-5">
        {back}
        <Section
          title={`${KIND_LABELS[step.kind]}: findings`}
          intro={`Claude read page${step.pages.length === 1 ? "" : "s"} ${pagesText(step.pages)}. Check each finding against the document. Anything not listed here wasn't found: that doesn't mean it's clear.`}
        >
          {step.issues.length > 0 && (
            <Notice tone="info">
              <p className="font-semibold">Left out or unclear</p>
              <ul className="list-disc pl-5">
                {step.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </Notice>
          )}
          {step.review ? (
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="document-reviewed">
              {step.review.items.map((i) => (
                <li key={i.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2 text-sm">
                  <span>
                    {i.label}: {i.display}
                  </span>
                  <span className="font-semibold">{i.decision === "applied" ? "Applied" : "Not applied"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Review
              key={d.token}
              siteId={id}
              token={d.token}
              runId={runId}
              items={review.items}
              start={startingDecisions(review.items)}
              match={review.match}
              found={`It names ${property || "no property"}. The site is ${site || "not identified yet"}.`}
              editable={d.editable}
              hasScenario={!!d.bundle.scenario}
            />
          )}
        </Section>
      </div>
    </SiteFrame>
  );
}
