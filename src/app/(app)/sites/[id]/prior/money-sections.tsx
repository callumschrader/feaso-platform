import { Section } from "@/components/feaso/bits";
import { CHECKLIST_ITEMS } from "@/lib/engine/core/checklist";
import { sydneyDay } from "@/lib/rules/label";
import { currentContrib, readContributions, startingItems, suggestedItems } from "@/lib/sites/contributions";
import { siteAllowances } from "@/lib/sites/engine-request";
import { money } from "@/lib/sites/format";
import { appliedTerms, termsFlags } from "@/lib/sites/lender";
import { readStepDocument } from "@/lib/sites/document-review";
import { appliedQuotes, quoteFlags, quoteLine, readApplied, textList } from "@/lib/sites/quotes";
import type { SiteBundle } from "@/lib/sites/types";
import { ContributionsEditor, HandQuote, HandTerms, UndoButton } from "./money";

type Props = { siteId: string; token: string; bundle: SiteBundle; editable: boolean; author: boolean };

/** Contributions, quotes and lender terms (Package C2a). */
export function MoneySections({ siteId, token, bundle, editable, author }: Props) {
  const today = sydneyDay(new Date());
  if (!bundle.scenario) return null;
  const saved = readContributions(bundle.scenario.contributions);
  return (
    <>
      <Section
        id="contributions"
        title="Contributions"
        intro={saved?.at ? `Itemised ${saved.at.slice(0, 10)}. The total goes into the feasibility.` : "Suggested from the council's rule pack and the Housing and Productivity Contribution. Check each against the council's plan, then save."}
      >
        <ContributionsEditor siteId={siteId} token={token} start={startingItems(bundle, today)} suggestions={suggestedItems(bundle, today)} editable={editable} figure={currentContrib(bundle)} today={today} />
      </Section>
      {author && <Quotes siteId={siteId} token={token} bundle={bundle} editable={editable} today={today} />}
      {author && <Terms siteId={siteId} token={token} bundle={bundle} editable={editable} today={today} />}
    </>
  );
}

function Quotes({ siteId, token, bundle, editable, today }: Omit<Props, "author"> & { today: string }) {
  const applied = appliedQuotes(bundle);
  const flags = quoteFlags(bundle, today);
  const allowances = siteAllowances(bundle).map((a) => a.item);
  return (
    <Section id="quotes" title="Quotes" intro="Upload a quote under Documents to have it read, or enter one by hand. Applying a quote replaces the estimate it covers; Undo puts the estimate back.">
      {applied.length ? (
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="quotes-applied">
          {applied.map((q) => {
            const exclusions = textList(q.exclusions);
            const mine = flags.filter((f) => f.quoteId === q.id);
            // The contractor's business name lives in the reading (owner, 21 Dec 2026).
            const contractor = q.run_id ? readStepDocument((bundle.documentRuns ?? []).find((r) => r.id === q.run_id)?.step_document)?.money?.quote?.contractor : null;
            return (
              <li key={q.id} className="space-y-1 px-3 py-3 text-sm" data-quote={q.id}>
                <p className="font-medium">{quoteLine(q)}</p>
                {contractor && <p data-testid="quote-contractor">From {contractor}</p>}
                {mine.map((f) => (
                  <p key={f.kind} className="text-tan" data-flag="quote">
                    {f.text}
                  </p>
                ))}
                {exclusions.length > 0 && <p className="text-olive/80">Excludes: {exclusions.join("; ")}</p>}
                {editable && <UndoButton siteId={siteId} token={token} kind="quote" quoteId={q.id} />}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm">No quotes applied yet: the feasibility uses its estimates.</p>
      )}
      {editable && <HandQuote siteId={siteId} token={token} items={CHECKLIST_ITEMS} allowances={allowances} />}
    </Section>
  );
}

function Terms({ siteId, token, bundle, editable, today }: Omit<Props, "author"> & { today: string }) {
  const t = appliedTerms(bundle);
  const wrote = t ? readApplied(t.applied)?.wrote.inputs : null;
  const flags = termsFlags(bundle, today);
  return (
    <Section id="lender-terms" title="Lender terms" intro="A lender's term sheet replaces the finance defaults: the largest debt that fits every limit, its rate and its fees.">
      {t ? (
        <div className="space-y-1 rounded-lg border-2 border-olive/10 bg-white/50 px-3 py-3 text-sm" data-testid="terms-applied">
          <p className="font-medium">
            {t.lender ?? "Lender"}: {t.interest_rate_pct}% a year{t.facility_limit ? `, limit ${money(t.facility_limit)}` : ""}
            {t.expires_on ? `, valid until ${t.expires_on}` : ""}
          </p>
          {wrote && typeof wrote.lvr === "number" && (
            <p>
              In the feasibility: debt {wrote.lvr}% of costs at {wrote.rate}%, fees {wrote.estab}% of the debt.
            </p>
          )}
          {flags.map((f) => (
            <p key={f.kind} className="text-tan" data-flag="terms">
              {f.text}
            </p>
          ))}
          {editable && <UndoButton siteId={siteId} token={token} kind="terms" />}
        </div>
      ) : (
        <p className="text-sm">No term sheet applied: the feasibility uses the default finance settings.</p>
      )}
      {editable && <HandTerms siteId={siteId} token={token} label={t ? "Enter new terms by hand" : "Enter terms by hand"} />}
    </Section>
  );
}
