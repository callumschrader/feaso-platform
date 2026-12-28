import { contributionsPlanOf } from "@/lib/sites/pathways";
import { readPlanAnswer } from "@/lib/sites/contributions-plan";
import { ContributionsPlan } from "./contributions-plan";
import type { ReactNode } from "react";
import { Section } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import { CHECKLIST_ITEMS } from "@/lib/engine/core/checklist";
import { sydneyDay } from "@/lib/rules/label";
import {
  currentContrib,
  readContributions,
  startingItems,
  suggestedItems,
} from "@/lib/sites/contributions";
import { readStepDocument } from "@/lib/sites/document-review";
import type { DocumentGroup, MoneyGroups } from "@/lib/sites/documents-view";
import { siteAllowances } from "@/lib/sites/engine-request";
import {
  appliedTerms,
  draftOf,
  planUndoTerms,
  termsFlags,
} from "@/lib/sites/lender";
import {
  appliedQuotes,
  draftOfQuote,
  linkedAllowance,
  previousOf,
  quoteFlags,
  quoteLine,
  quoteSummary,
  readApplied,
  textList,
  versionsOf,
  type QuoteFlag,
  type Version,
} from "@/lib/sites/quotes";
import { checkAnchor, fullHref } from "@/lib/sites/routes";
import Link from "next/link";
import type { QuoteRow, SiteBundle } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentList } from "./documents";
import {
  AmendAllowance,
  AmendQuote,
  AmendTerms,
  FirmUp,
  ContributionsEditor,
  EnterQuote,
  EnterTerms,
  History,
  UndoButton,
  type HistoryEntry,
} from "./money";

type Props = {
  siteId: string;
  token: string;
  bundle: SiteBundle;
  editable: boolean;
  author: boolean;
  groups: MoneyGroups | null;
  available: boolean;
};
type Named = (id: string | null) => string;
type Ctx = Omit<Props, "author" | "groups"> & { today: string; name: Named };

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Australia/Sydney",
      })
    : "Before itemising";

/** People's names for the histories: the org's members, as the Admin page shows them. */
async function namesFor(orgId: string): Promise<Named> {
  const r = await (
    await createSupabaseServerClient()
  )
    .from("memberships")
    .select("user_id, display_name")
    .eq("org_id", orgId);
  const map = new Map(
    ((r.data ?? []) as { user_id: string; display_name: string | null }[]).map(
      (m) => [m.user_id, m.display_name],
    ),
  );
  return (id) => (id ? (map.get(id) ?? "A former member") : "—");
}

const entriesOf = (versions: Version[], name: Named): HistoryEntry[] =>
  versions.map((v) => ({
    who: name(v.by),
    when: when(v.at),
    changes: v.changes,
    edited: v.edited,
  }));

/**
 * Contributions, then one section each for lender terms, the build quote, the
 * demolition quote and quotes or reports for allowances (C2a, preview
 * feedback): what's applied now with Amend and Undo, then "Upload document"
 * and "Enter manually" to add or replace it.
 */
export async function MoneySections({
  siteId,
  token,
  bundle,
  editable,
  author,
  groups,
  available,
}: Props) {
  const today = sydneyDay(new Date());
  if (!bundle.scenario) return null;
  const name = await namesFor(bundle.site.org_id);
  const saved = readContributions(bundle.scenario.contributions);
  const history: HistoryEntry[] = saved
    ? [
        {
          who: name(saved.by),
          when: when(saved.at),
          changes: saved.changes ?? [],
        },
        ...(saved.history ?? [])
          .filter((h) => h.items)
          .map((h) => ({
            who: name(h.by),
            when: when(h.at),
            changes: h.changes,
          })),
      ]
    : [];
  const plan = contributionsPlanOf(bundle);
  const ctx: Ctx = { siteId, token, bundle, editable, available, today, name };
  return (
    <>
      <Section
        id="contributions"
        title="Contributions"
        intro={
          saved?.items.length
            ? "Itemised; the total goes into the feasibility."
            : "Suggested from the council's rule pack and the Housing and Productivity Contribution. Check each against the council's plan, then apply."
        }
      >
        {plan && <ContributionsPlan key={`plan:${token}`} siteId={siteId} token={token} today={today} view={plan} source={readPlanAnswer(bundle.site)?.entry.source ?? null} editable={editable} />}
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
      {author && (
        <>
          <Terms {...ctx} group={groups?.terms ?? null} />
          <div id="quotes" className="scroll-mt-4 space-y-6">
            <QuoteSection
              {...ctx}
              scope="build"
              title="Build quote"
              intro="Replaces the build estimate: the rate is set so the build lines equal the quote, and what it includes goes to zero."
              group={groups?.build ?? null}
            />
            <QuoteSection
              {...ctx}
              scope="demolition"
              title="Demolition quote"
              intro="Replaces the demolition estimate. Asbestos is either in the price, an allowance until a hazmat survey or removal quote, or a line of the quote."
              group={groups?.demolition ?? null}
            />
            <QuoteSection
              {...ctx}
              scope="allowance"
              title="Quotes and reports for allowances"
              intro="A quote or report that firms up a checklist allowance: use its figure, keep the estimate, clear the item, or make it a deal-breaker."
              group={groups?.allowance ?? null}
            />
          </div>
        </>
      )}
    </>
  );
}

function Edited() {
  return (
    <span
      className="rounded border border-tan px-1.5 text-xs font-medium"
      data-testid="edited-after-reading"
    >
      Edited after reading
    </span>
  );
}

/** "Add or replace": the two ways in, side by side. */
function AddOrReplace({
  has,
  upload,
  manual,
  editable,
}: {
  has: boolean;
  upload: ReactNode;
  manual: ReactNode;
  editable: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
      <h3 className="font-semibold">{has ? "Replace it" : "Add one"}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Upload document</h4>
          <p className="text-sm text-olive/75">
            Claude reads it; you check the figures, see the before and after,
            then apply.
          </p>
          {upload}
        </div>
        {editable && (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Enter manually</h4>
            <p className="text-sm text-olive/75">
              The same form, with the before and after, then Apply.
            </p>
            {manual}
          </div>
        )}
      </div>
      {has && (
        <p className="text-sm text-olive/75">
          Applying a new one replaces the current one; Undo steps back to it.
        </p>
      )}
    </div>
  );
}

const uploads = (
  group: DocumentGroup | null,
  siteId: string,
  editable: boolean,
  available: boolean,
) =>
  group ? (
    <DocumentList
      siteId={siteId}
      group={group}
      editable={editable}
      available={available}
    />
  ) : (
    <Notice tone="error">
      Couldn&apos;t load the documents. Reload to try again.
    </Notice>
  );

function AppliedQuote({
  q,
  flags,
  ...c
}: Ctx & { q: QuoteRow; flags: QuoteFlag[] }) {
  const rec = readApplied(q.applied);
  const exclusions = textList(q.exclusions);
  // The contractor's business name lives in the reading (owner, 21 Dec 2026).
  const contractor = q.run_id
    ? readStepDocument(
        (c.bundle.documentRuns ?? []).find((r) => r.id === q.run_id)
          ?.step_document,
      )?.money?.quote?.contractor
    : null;
  const allowances = siteAllowances(c.bundle).map((a) => a.item);
  const linked = linkedAllowance(c.bundle, q);
  const summary = quoteSummary(c.bundle, q);
  return (
    <div
      className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 px-3 py-3 text-sm"
      data-quote={q.id}
    >
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {quoteLine(q)}
        {rec?.edited && <Edited />}
        {q.run_id && !rec?.edited && (
          <span className="text-xs text-olive/75">
            From an uploaded document
          </span>
        )}
      </p>
      {summary && (
        <p className="font-semibold" data-testid="quote-summary">
          {summary}
        </p>
      )}
      {contractor && <p data-testid="quote-contractor">From {contractor}</p>}
      {linked && (
        <div
          className="space-y-2 rounded-md border-l-4 border-tan bg-cream/60 px-3 py-2"
          data-testid="linked-allowance"
          data-state={linked.state}
        >
          <p className="font-medium">{linked.text}</p>
          {linked.changedSince && (
            <p className="text-olive/75">
              Changed on the checklist since this quote was applied.
            </p>
          )}
          <div className="flex flex-wrap items-start gap-2">
            {c.editable &&
              q.scope === "demolition" &&
              linked.state === "allowance" &&
              linked.fromQuote && (
                <AmendAllowance
                  siteId={c.siteId}
                  token={c.token}
                  quoteId={q.id}
                  start={draftOfQuote(q)}
                  items={CHECKLIST_ITEMS}
                  allowances={allowances}
                />
              )}
            <Link
              href={fullHref(c.siteId, "site", checkAnchor(linked.item))}
              className="inline-flex min-h-11 items-center underline"
              data-testid="checklist-link"
            >
              Checklist item
            </Link>
            {c.editable &&
              q.scope === "demolition" &&
              linked.state === "allowance" &&
              !linked.firmedBy && (
                <FirmUp
                  siteId={c.siteId}
                  token={c.token}
                  item={linked.item}
                  phase={linked.phase}
                  months={linked.months}
                  items={CHECKLIST_ITEMS}
                  allowances={allowances}
                />
              )}
          </div>
        </div>
      )}
      {flags
        .filter((f) => f.quoteId === q.id)
        .map((f) => (
          <p key={f.kind} className="text-tan" data-flag="quote">
            {f.text}
          </p>
        ))}
      {exclusions.length > 0 && (
        <p className="text-olive/80">Excludes: {exclusions.join("; ")}</p>
      )}
      {c.editable && (
        <div className="flex flex-wrap items-start gap-2">
          <AmendQuote
            siteId={c.siteId}
            token={c.token}
            quoteId={q.id}
            start={draftOfQuote(q)}
            items={CHECKLIST_ITEMS}
            allowances={allowances}
          />
          <UndoButton
            siteId={c.siteId}
            token={c.token}
            kind="quote"
            quoteId={q.id}
            label={previousOf(c.bundle, q) ? "Undo last change" : "Undo"}
          />
        </div>
      )}
      <History
        entries={entriesOf(versionsOf(c.bundle.quotes ?? [], q), c.name)}
        testId={`quote-history-${q.id}`}
      />
    </div>
  );
}

function QuoteSection({
  scope,
  title,
  intro,
  group,
  ...c
}: Ctx & {
  scope: "build" | "demolition" | "allowance";
  title: string;
  intro: string;
  group: DocumentGroup | null;
}) {
  const applied = appliedQuotes(c.bundle).filter((q) => q.scope === scope);
  const flags = quoteFlags(c.bundle, c.today);
  const allowances = siteAllowances(c.bundle).map((a) => a.item);
  return (
    <Section id={`quotes-${scope}`} title={title} intro={intro}>
      <div className="space-y-2" data-testid={`quote-section-${scope}`}>
        {applied.length ? (
          applied.map((q) => (
            <AppliedQuote key={q.id} {...c} q={q} flags={flags} />
          ))
        ) : (
          <p className="text-sm">
            None yet: the feasibility uses its estimate.
          </p>
        )}
      </div>
      <AddOrReplace
        has={scope !== "allowance" && applied.length > 0}
        editable={c.editable}
        upload={uploads(group, c.siteId, c.editable, c.available)}
        manual={
          <EnterQuote
            siteId={c.siteId}
            token={c.token}
            scope={scope}
            items={CHECKLIST_ITEMS}
            allowances={allowances}
          />
        }
      />
    </Section>
  );
}

function Terms({ group, ...c }: Ctx & { group: DocumentGroup | null }) {
  const t = appliedTerms(c.bundle);
  const rec = t ? readApplied(t.applied) : null;
  const wrote = rec?.wrote.inputs;
  const flags = termsFlags(c.bundle, c.today);
  const steps = t ? planUndoTerms(c.bundle, t)?.restores : null;
  return (
    <Section
      id="lender-terms"
      title="Lender terms"
      intro="A lender's terms replace the finance defaults: the largest debt that fits every limit, its rate and its fees."
    >
      {t ? (
        <div
          className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 px-3 py-3 text-sm"
          data-testid="terms-applied"
        >
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {t.lender ?? "Lender"}: {t.interest_rate_pct}% a year
            {t.facility_limit
              ? `, limit $${Math.round(t.facility_limit).toLocaleString("en-AU")}`
              : ""}
            {t.expires_on ? `, valid until ${t.expires_on}` : ""}
            {rec?.edited && <Edited />}
            {t.run_id && !rec?.edited && (
              <span className="text-xs text-olive/75">
                From an uploaded document
              </span>
            )}
          </p>
          {wrote && typeof wrote.lvr === "number" && (
            <p>
              In the feasibility: debt {wrote.lvr}% of costs at {wrote.rate}%,
              fees {wrote.estab}% of the debt.
            </p>
          )}
          {flags.map((f) => (
            <p key={f.kind} className="text-tan" data-flag="terms">
              {f.text}
            </p>
          ))}
          {c.editable && (
            <div className="flex flex-wrap items-start gap-2">
              <AmendTerms
                siteId={c.siteId}
                token={c.token}
                termsId={t.id}
                start={draftOf(t)}
              />
              <UndoButton
                siteId={c.siteId}
                token={c.token}
                kind="terms"
                label={steps ? "Undo last change" : "Undo"}
              />
            </div>
          )}
          <History
            entries={entriesOf(
              versionsOf(c.bundle.lenderTerms ?? [], t),
              c.name,
            )}
            testId="terms-history"
          />
        </div>
      ) : (
        <p className="text-sm">
          None yet: the feasibility uses the default finance settings.
        </p>
      )}
      <AddOrReplace
        has={!!t}
        editable={c.editable}
        upload={uploads(group, c.siteId, c.editable, c.available)}
        manual={<EnterTerms siteId={c.siteId} token={c.token} />}
      />
    </Section>
  );
}
