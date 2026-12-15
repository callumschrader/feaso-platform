import type { Metadata } from "next";
import { Suspense } from "react";
import { Note, Section } from "@/components/feaso/bits";
import { pathwayChecks, PRIOR_ITEMS } from "@/lib/sites/prior";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../site-chrome";
import { loadSitePage } from "../site-data";

export const metadata: Metadata = { title: "Prior to offer · JACulator" };

type Props = { params: Promise<{ id: string }> };

/** Prior to offer (A2 placeholder): what due diligence will cover. Package C turns it into the checklist and the offer pack. */
export default function PriorPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <PriorContent params={params} />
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

async function PriorContent({ params }: Props) {
  const { id } = await params;
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  const d = load.data;
  const fromPathway = pathwayChecks(d.stage.evaluation);
  return (
    <SiteFrame data={d} current="prior">
      <div className="space-y-6" data-testid="prior-to-offer">
        <Note>The due diligence checklist, with status and what each item gave the feasibility, and the offer pack come in a later update. Until then this lists what it will cover.</Note>
        {fromPathway && fromPathway.checks.length > 0 && (
          <Section title="To check before an offer" intro={`Left open by the best pathway option, ${fromPathway.option}: no map settles them.`}>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="pathway-checks">
              {fromPathway.checks.map((c) => (
                <Row key={c} text={c} />
              ))}
            </ul>
          </Section>
        )}
        <Section title="Due diligence">
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="prior-items">
            {PRIOR_ITEMS.map((c) => (
              <Row key={c} text={c} />
            ))}
          </ul>
        </Section>
      </div>
    </SiteFrame>
  );
}

function Row({ text }: { text: string }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm">
      <span className="min-w-0 break-words">{text}</span>
      <span className="shrink-0 rounded border border-olive/40 px-1.5 text-xs">To do</span>
    </li>
  );
}
