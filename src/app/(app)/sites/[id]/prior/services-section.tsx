import Link from "next/link";
import { Section } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import { allowanceOf } from "@/lib/engine/core/risk";
import { sydneyDay } from "@/lib/rules/label";
import { prefillFor, readDefaultAllowances, SERVICES_ITEM } from "@/lib/sites/default-allowances";
import type { DocumentGroup } from "@/lib/sites/documents-view";
import { readChecks } from "@/lib/sites/engine-request";
import { readPole } from "@/lib/sites/facts";
import { allowanceText, checkText } from "@/lib/sites/format";
import { councilChecks } from "@/lib/sites/pathways";
import { checkAnchor, documentHref, fullHref } from "@/lib/sites/routes";
import { BYDA_ITEM, bydaState, poleReading, serviceRows } from "@/lib/sites/services";
import type { SiteBundle } from "@/lib/sites/types";
import { BydaHint } from "../services-hint";
import { DocumentList } from "./documents";
import { BydaDone, PoleForm } from "./services";

type Props = { siteId: string; token: string; bundle: SiteBundle; editable: boolean; author: boolean; byda: DocumentGroup | null; available: boolean };

/**
 * Everything about services and easements in one place (D4): the BYDA files,
 * what they and the contract show, the checklist item they bear on, and the
 * council's pole check. Readings and quotes are for authors only.
 */
export function ServicesSection({ siteId, token, bundle, editable, author, byda, available }: Props) {
  const checks = readChecks(bundle.site.checks);
  const entry = checks[SERVICES_ITEM];
  const allowance = allowanceOf(SERVICES_ITEM, entry);
  const rows = author ? serviceRows(bundle) : [];
  const state = bydaState(bundle);
  const pole = councilChecks(bundle)?.checks.find((c) => c.byda);
  const itemHref = fullHref(siteId, "site", checkAnchor(SERVICES_ITEM));
  return (
    <Section title="Services and easements" id="services" intro="Sewer, water, stormwater, gas, power and telecoms from a Before You Dig (BYDA) enquiry, beside the contract's sewer diagram and title.">
      <div className="space-y-4 text-sm">
        <div className="space-y-1 rounded-lg border-2 border-olive/10 bg-white/50 p-3" data-testid="services-item">
          <p className="flex flex-wrap justify-between gap-x-4">
            <span className="font-medium">{SERVICES_ITEM}</span>
            <strong>{checkText(entry) || "Not checked"}</strong>
          </p>
          {allowance && (
            <p>
              Allowed for: {allowanceText(allowance)}. {allowance.firm ? "Quote or report received." : "On the Check later list until a quote or report firms it up."}
            </p>
          )}
          {entry?.n && <p className="text-olive/80">{entry.n}</p>}
          <Link href={itemHref} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
            {editable ? "Answer or change it on Site and planning" : "See it on Site and planning"}
          </Link>
        </div>
        {editable && (
          <>
            <BydaHint />
            <p className="text-olive/80">Leave out the cover page or email with your name and enquiry number. Names, contact details and reference numbers are removed from anything Claude reports.</p>
          </>
        )}
        {author && (byda ? <DocumentList siteId={siteId} group={byda} editable={editable} available={available} multiple /> : <Notice tone="error">Couldn&apos;t load the BYDA files. Reload to try again.</Notice>)}
        {author && (
          <div className="space-y-2">
            <h3 className="font-semibold">What the documents show</h3>
            {rows.length ? (
              <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="service-rows">
                {rows.map((r) => (
                  <li key={r.key} className="space-y-1 px-3 py-2" data-on-site={r.onSite || undefined}>
                    <p className="flex flex-wrap justify-between gap-x-4">
                      <span className="min-w-0 font-medium break-words">{r.text}</span>
                      <span className="shrink-0">{r.onSite ? "In the site or on its boundary" : "For information"}</span>
                    </p>
                    <p className="border-l-2 border-tan/50 pl-3 text-olive/80">
                      “{r.quote}” ({r.from}, p. {r.page})
                    </p>
                    <Link href={documentHref(siteId, r.runId)} className="inline-flex min-h-11 items-center underline underline-offset-4">
                      {r.reviewed ? "Reviewed: see the reading" : "To review"}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nothing read yet. The contract&apos;s sewer diagram, title and 88B are uploaded under Documents, and what they show appears here.</p>
            )}
            <p className="text-olive/80">Positions are read from plans and are approximate. Nothing listed doesn&apos;t mean nothing is there.</p>
          </div>
        )}
        {editable && state.read > 0 && checks[BYDA_ITEM]?.s !== "Clear / complies" && <BydaDone siteId={siteId} token={token} open={state.open} />}
        {pole?.byda && (
          <div className="space-y-2" data-testid="pole-check">
            <h3 className="font-semibold">Council check: power pole</h3>
            <p>{pole.item}</p>
            <p>
              <strong>{pole.answer ?? "Not answered yet"}</strong>
            </p>
            {editable && (
              <PoleForm
                key={token}
                siteId={siteId}
                token={token}
                today={sydneyDay(new Date())}
                reading={poleReading(bundle, pole.byda.withinM)}
                allowed={readPole(bundle.site)?.allowed === true}
                prefill={prefillFor(readDefaultAllowances(bundle.orgDefaults), "services:pole")}
              />
            )}
          </div>
        )}
      </div>
    </Section>
  );
}
