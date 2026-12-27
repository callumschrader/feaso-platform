import type { Metadata } from "next";
import { Suspense } from "react";
import { Section } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import { claudeConfigured } from "@/lib/research/client.server";
import { bydaGroup, documentGroups, floodGroup, moneyGroups } from "@/lib/sites/documents-view";
import { DOCUMENT_COLUMNS, type DocumentRow } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DOCUMENT_CHECKS, pathwayChecks, PRIOR_ITEMS } from "@/lib/sites/prior";
import { councilChecks } from "@/lib/sites/pathways";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "../site-chrome";
import { loadSitePage } from "../site-data";
import { DocumentRows } from "./documents";
import { EvidenceSections } from "./evidence-sections";
import { MoneySections } from "./money-sections";
import { OfferSection } from "./offer-section";
import { ServicesSection } from "./services-section";

export const metadata: Metadata = { title: "Prior to offer · JACulator" };

// Reading a document carries on after its server action returns (after()), for up to 5 minutes.
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

/** Prior to offer: documents (C1), money (C2a), site evidence (C2b), the offer pack (C3), and what else due diligence covers. */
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
  const fromPathway = pathwayChecks(d.stage.evaluation, d.adoption?.adopted?.key);
  const council = councilChecks(d.bundle);
  // Viewers see neither files nor findings.
  const docs = d.author ? await (await createSupabaseServerClient()).from("site_documents").select(DOCUMENT_COLUMNS).eq("site_id", id).order("created_at") : null;
  const rows = docs && !docs.error ? (docs.data as unknown as DocumentRow[]) : null;
  const groups = rows ? documentGroups(rows, d.bundle.documentRuns ?? [], new Date()) : null;
  const money = rows ? moneyGroups(rows, d.bundle.documentRuns ?? [], new Date()) : null;
  const flood = rows ? floodGroup(rows, d.bundle.documentRuns ?? [], new Date()) : null;
  const byda = rows ? bydaGroup(rows, d.bundle.documentRuns ?? [], new Date()) : null;
  const ev = d.stage.evaluation;
  const usesPattern = ev?.state === "evaluated" && ev.options.some((o) => o.tests.some((t) => t.pattern));
  return (
    <SiteFrame data={d} current="prior">
      <div className="space-y-6" data-testid="prior-to-offer">
        {d.author && (
          <Section title="Documents" id="documents" intro="Upload the certificate and contract, have Claude read them, then review what they say. Nothing on the site changes until you apply it.">
            {groups ? <DocumentRows siteId={id} groups={groups} editable={d.editable} available={claudeConfigured()} /> : <Notice tone="error">Couldn&apos;t load the documents. Reload to try again.</Notice>}
          </Section>
        )}
        <ServicesSection siteId={id} token={d.token} bundle={d.bundle} editable={d.editable} author={d.author} byda={byda} available={claudeConfigured()} />
        <MoneySections siteId={id} token={d.token} bundle={d.bundle} editable={d.editable} author={d.author} groups={money} available={claudeConfigured()} />
        <EvidenceSections siteId={id} token={d.token} bundle={d.bundle} editable={d.editable} author={d.author} flood={flood} available={claudeConfigured()} usesPattern={usesPattern} />
        {d.author && <OfferSection data={d} />}
        {fromPathway && fromPathway.checks.length > 0 && (
          <Section title="To check before an offer" intro={`Left open by the best pathway option, ${fromPathway.option}: no map settles them.`}>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="pathway-checks">
              {fromPathway.checks.map((c) => (
                <Row key={c} text={c} />
              ))}
            </ul>
          </Section>
        )}
        {council && (
          <Section title={`${council.council}: council checks`} intro="From the council's rule pack.">
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="council-checks">
              {council.checks.map((c) => (
                <Row key={c.item} text={`${c.item}. ${c.byda ? `${c.answer ?? "Record the answer under Services and easements"}.` : `Answered by: ${c.answeredBy}.`}`} done={c.done} />
              ))}
            </ul>
          </Section>
        )}
        <Section title="Constraints to check from documents" intro="Web research can't settle these. Tick them as conditions in the offer pack to carry them into the offer.">
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="document-checks">
            {DOCUMENT_CHECKS.map((c) => (
              <Row key={c.item} text={`${c.item}. Answered by: ${c.answeredBy}.`} />
            ))}
          </ul>
        </Section>
        <Section title="Due diligence" intro="Not tracked: tick them as conditions in the offer pack to carry them into the offer.">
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

function Row({ text, done = false }: { text: string; done?: boolean }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm">
      <span className="min-w-0 break-words">{text}</span>
      <span className="shrink-0 rounded border border-olive/40 px-1.5 text-xs">{done ? "Done" : "To do"}</span>
    </li>
  );
}
