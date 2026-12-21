import { Section } from "@/components/feaso/bits";
import { CHECKLIST_ITEMS } from "@/lib/engine/core/checklist";
import { sydneyDay } from "@/lib/rules/label";
import { currentContrib, readContributions, startingItems, suggestedItems } from "@/lib/sites/contributions";
import { readStepDocument } from "@/lib/sites/document-review";
import { siteAllowances } from "@/lib/sites/engine-request";
import { appliedTerms, draftOf, planUndoTerms, termsFlags } from "@/lib/sites/lender";
import { appliedQuotes, draftOfQuote, previousOf, quoteFlags, quoteLine, readApplied, textList, versionsOf, type Version } from "@/lib/sites/quotes";
import type { SiteBundle } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AmendQuote, AmendTerms, ContributionsEditor, HandQuote, HandTerms, History, UndoButton, type HistoryEntry } from "./money";

type Props = { siteId: string; token: string; bundle: SiteBundle; editable: boolean; author: boolean };
type Named = (id: string | null) => string;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" }) : "Before itemising";

/** People's names for the histories: the org's members, as the Admin page shows them. */
async function namesFor(orgId: string): Promise<Named> {
  const r = await (await createSupabaseServerClient()).from("memberships").select("user_id, display_name").eq("org_id", orgId);
  const map = new Map(((r.data ?? []) as { user_id: string; display_name: string | null }[]).map((m) => [m.user_id, m.display_name]));
  return (id) => (id ? (map.get(id) ?? "A former member") : "—");
}

const entriesOf = (versions: Version[], name: Named): HistoryEntry[] => versions.map((v) => ({ who: name(v.by), when: when(v.at), changes: v.changes, edited: v.edited }));

/** Contributions, quotes and lender terms (Package C2a), each with Amend, Undo and its history. */
export async function MoneySections({ siteId, token, bundle, editable, author }: Props) {
  const today = sydneyDay(new Date());
  if (!bundle.scenario) return null;
  const name = await namesFor(bundle.site.org_id);
  const saved = readContributions(bundle.scenario.contributions);
  const history: HistoryEntry[] = saved
    ? [{ who: name(saved.by), when: when(saved.at), changes: saved.changes ?? [] }, ...(saved.history ?? []).filter((h) => h.items).map((h) => ({ who: name(h.by), when: when(h.at), changes: h.changes }))]
    : [];
  return (
    <>
      <Section
        id="contributions"
        title="Contributions"
        intro={saved?.items.length ? "Itemised; the total goes into the feasibility." : "Suggested from the council's rule pack and the Housing and Productivity Contribution. Check each against the council's plan, then apply."}
      >
        <ContributionsEditor
          key={token}
          siteId={siteId}
          token={token}
          start={startingItems(bundle, today)}
          suggestions={suggestedItems(bundle, today)}
          editable={editable}
          figure={currentContrib(bundle)}
          today={today}
          saved={!!saved?.items.length}
          history={history}
          undoable={!!saved?.history?.length}
        />
      </Section>
      {author && <Quotes siteId={siteId} token={token} bundle={bundle} editable={editable} today={today} name={name} />}
      {author && <Terms siteId={siteId} token={token} bundle={bundle} editable={editable} today={today} name={name} />}
    </>
  );
}

function Edited() {
  return (
    <span className="rounded border border-tan px-1.5 text-xs font-medium" data-testid="edited-after-reading">
      Edited after reading
    </span>
  );
}

function Quotes({ siteId, token, bundle, editable, today, name }: Omit<Props, "author"> & { today: string; name: Named }) {
  const applied = appliedQuotes(bundle);
  const flags = quoteFlags(bundle, today);
  const allowances = siteAllowances(bundle).map((a) => a.item);
  return (
    <Section id="quotes" title="Quotes" intro="Upload a quote under Documents to have it read, or enter one by hand. Applying a quote replaces the estimate it covers. Amend changes it; Undo steps back one change.">
      {applied.length ? (
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="quotes-applied">
          {applied.map((q) => {
            const rec = readApplied(q.applied);
            const exclusions = textList(q.exclusions);
            const mine = flags.filter((f) => f.quoteId === q.id);
            // The contractor's business name lives in the reading (owner, 21 Dec 2026).
            const contractor = q.run_id ? readStepDocument((bundle.documentRuns ?? []).find((r) => r.id === q.run_id)?.step_document)?.money?.quote?.contractor : null;
            return (
              <li key={q.id} className="space-y-2 px-3 py-3 text-sm" data-quote={q.id}>
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {quoteLine(q)}
                  {rec?.edited && <Edited />}
                </p>
                {contractor && <p data-testid="quote-contractor">From {contractor}</p>}
                {mine.map((f) => (
                  <p key={f.kind} className="text-tan" data-flag="quote">
                    {f.text}
                  </p>
                ))}
                {exclusions.length > 0 && <p className="text-olive/80">Excludes: {exclusions.join("; ")}</p>}
                {editable && (
                  <div className="flex flex-wrap items-start gap-2">
                    <AmendQuote siteId={siteId} token={token} quoteId={q.id} start={draftOfQuote(q)} items={CHECKLIST_ITEMS} allowances={allowances} />
                    <UndoButton siteId={siteId} token={token} kind="quote" quoteId={q.id} label={previousOf(bundle, q) ? "Undo last change" : "Undo"} />
                  </div>
                )}
                <History entries={entriesOf(versionsOf(bundle.quotes ?? [], q), name)} testId={`quote-history-${q.id}`} />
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

function Terms({ siteId, token, bundle, editable, today, name }: Omit<Props, "author"> & { today: string; name: Named }) {
  const t = appliedTerms(bundle);
  const rec = t ? readApplied(t.applied) : null;
  const wrote = rec?.wrote.inputs;
  const flags = termsFlags(bundle, today);
  const steps = t ? planUndoTerms(bundle, t)?.restores : null;
  return (
    <Section id="lender-terms" title="Lender terms" intro="A lender's term sheet replaces the finance defaults: the largest debt that fits every limit, its rate and its fees. Amend changes them; Undo steps back one change.">
      {t ? (
        <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 px-3 py-3 text-sm" data-testid="terms-applied">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {t.lender ?? "Lender"}: {t.interest_rate_pct}% a year{t.facility_limit ? `, limit $${Math.round(t.facility_limit).toLocaleString("en-AU")}` : ""}
            {t.expires_on ? `, valid until ${t.expires_on}` : ""}
            {rec?.edited && <Edited />}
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
          {editable && (
            <div className="flex flex-wrap items-start gap-2">
              <AmendTerms siteId={siteId} token={token} termsId={t.id} start={draftOf(t)} />
              <UndoButton siteId={siteId} token={token} kind="terms" label={steps ? "Undo last change" : "Undo"} />
            </div>
          )}
          <History entries={entriesOf(versionsOf(bundle.lenderTerms ?? [], t), name)} testId="terms-history" />
        </div>
      ) : (
        <p className="text-sm">No term sheet applied: the feasibility uses the default finance settings.</p>
      )}
      {editable && <HandTerms siteId={siteId} token={token} label={t ? "Enter new terms by hand" : "Enter terms by hand"} />}
    </Section>
  );
}
