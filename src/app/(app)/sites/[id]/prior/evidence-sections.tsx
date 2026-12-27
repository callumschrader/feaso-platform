import Link from "next/link";
import { Section } from "@/components/feaso/bits";
import { SourceLink } from "@/components/source-link";
import { Notice } from "@/components/ui";
import { isOwnApproval, lotsText, OUTCOME_LABELS, PATHWAY_LABELS, ROUTE_LABELS, streetText, type Precedent } from "@/lib/precedents/precedents";
import { precedentsInStreet } from "@/lib/precedents/store";
import { sydneyDay } from "@/lib/rules/label";
import type { DocumentGroup } from "@/lib/sites/documents-view";
import { prefillFor, readDefaultAllowances } from "@/lib/sites/default-allowances";
import { FLOOD_ITEM, floodLayerStatus, floodLines, readProposedLots, readStreetLots, siteStreetKey } from "@/lib/sites/site-evidence";
import type { SiteBundle } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentRows } from "./documents";
import { FloodLines, FloodMapForm, ProposedLotsForm, StreetSurvey } from "./evidence";

type Props = { siteId: string; token: string; bundle: SiteBundle; editable: boolean; author: boolean; flood: DocumentGroup | null; available: boolean; usesPattern: boolean };

/** Site evidence on Prior to offer (C2b): precedents in the street, the street lot survey and proposed lots, flood. */
export async function EvidenceSections({ siteId, token, bundle, editable, author, flood, available, usesPattern }: Props) {
  const key = siteStreetKey(bundle);
  const precedents = await precedentsInStreet(await createSupabaseServerClient(), key);
  const survey = readStreetLots(bundle);
  const lots = readProposedLots(bundle);
  const fl = floodLines(bundle, floodLayerStatus(bundle));
  const approved = (precedents ?? []).filter((p) => p.outcome === "approved" && p.lots.some((l) => l.area_m2 !== null || l.frontage_m !== null));
  return (
    <>
      <Section title="Precedents in the street" id="precedents" intro={key ? `Approvals the organisation has logged in ${streetText(key)}.` : undefined}>
        {precedents === null ? (
          <Notice tone="error">Couldn&apos;t load the precedents. Reload to try again.</Notice>
        ) : !key ? (
          <p className="text-sm">The site&apos;s street isn&apos;t known yet: check the address.</p>
        ) : precedents.length === 0 ? (
          <p className="text-sm">None logged in this street yet.</p>
        ) : (
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="street-precedents">
            {precedents.map((p) => (
              <PrecedentRow key={p.id} p={p} own={isOwnApproval(p, bundle.site.address)} />
            ))}
          </ul>
        )}
        <p className="text-sm">
          <Link className="underline underline-offset-4" href="/precedents">
            All precedents
          </Link>
        </p>
      </Section>

      <Section
        title="Street lot survey"
        id="street-survey"
        intro={
          usesPattern
            ? "The semi-detached lot pattern tests compare the proposed lots with the street's. The limit is the smallest lot counted; if only one or two lots are as small as yours, the test is Unconfirmed."
            : "No pathway option for this site tests the street's lot pattern, so a survey here is for information."
        }
      >
        <StreetSurvey
          siteId={siteId}
          token={token}
          editable={editable && !!bundle.planning}
          saved={survey?.value ?? null}
          source={survey?.entry.source ?? null}
          precedents={approved.map((p) => ({ label: p.address, lots: p.lots }))}
        />
        {editable && !bundle.planning && <p className="text-sm">Look up planning first: the survey starts from the site&apos;s boundary and street.</p>}
        <ProposedLotsForm siteId={siteId} token={token} editable={editable} saved={lots?.value ?? null} siteArea={bundle.site.site_area_m2} frontage={bundle.site.frontage_m} />
      </Section>

      <Section title="Flood and overland flow" id="flood" intro="Council flood and overland flow mapping isn't on the Planning Portal. A council flood certificate outranks the s10.7 for flood.">
        <FloodLines lines={fl.lines} />
        {!fl.done && <p className="text-sm font-medium">To do before an offer.</p>}
        {author && flood && <DocumentRows siteId={siteId} groups={[flood]} editable={editable} available={available} />}
        {editable && <FloodMapForm siteId={siteId} token={token} today={sydneyDay(new Date())} prefill={prefillFor(readDefaultAllowances(bundle.orgDefaults), FLOOD_ITEM)} />}
      </Section>
    </>
  );
}

function PrecedentRow({ p, own }: { p: Precedent; own: boolean }) {
  return (
    <li className="space-y-1 px-3 py-2 text-sm" data-own={own || undefined}>
      <p className="font-medium">
        {p.address}
        {own && " (this site)"} · {ROUTE_LABELS[p.route]} {p.da_number} · {OUTCOME_LABELS[p.outcome]}
        {p.decided && ` ${p.decided}`}
      </p>
      <p className="tabular-nums">
        {p.pathway ? `${PATHWAY_LABELS[p.pathway]} · ` : ""}lots {lotsText(p)}
        {p.fsr !== null && ` · FSR ${p.fsr}:1`}
        {p.months_to_decide !== null && ` · ${p.months_to_decide} months to decide`}
        {p.approx && " · approximate"} {p.source_url && <SourceLink url={p.source_url} />}
      </p>
    </li>
  );
}
