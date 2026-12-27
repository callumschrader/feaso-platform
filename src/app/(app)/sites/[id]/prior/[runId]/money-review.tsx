import { CHECKLIST_ITEMS } from "@/lib/engine/core/checklist";
import type { Figure, MoneyOutput } from "@/lib/documents/money";
import { siteAllowances } from "@/lib/sites/engine-request";
import { appraisalDraftFrom, quoteDraftFrom, termsDraftFrom } from "@/lib/sites/money-run";
import type { SiteBundle } from "@/lib/sites/types";
import { AppraisalForm } from "../../appraisal-section";
import { setAsideAction } from "../actions";
import { QuoteForm, TermsForm } from "../money";

/** What Claude read from a quote, term sheet or report, then the form to apply it (C2a). */
export function MoneyReview({ siteId, token, runId, money, bundle, editable }: { siteId: string; token: string; runId: string; money: MoneyOutput; bundle: SiteBundle; editable: boolean }) {
  const evidence: [string, Figure | null | undefined][] = money.appraisal
    ? [
        ["Value", money.appraisal.value],
        ["Bottom of the range", money.appraisal.low],
        ["Top of the range", money.appraisal.high],
        ["Floor area", money.appraisal.floorArea],
      ]
    : money.terms
    ? [
        ["Facility limit", money.terms.facilityLimit],
        ["Loan to cost", money.terms.lcr],
        ["Loan to value", money.terms.lvr],
        ["Interest rate", money.terms.rate],
        ["Establishment fee", money.terms.establishmentFee],
        ["Line fee", money.terms.lineFee],
        ["Term", money.terms.termMonths],
      ]
    : money.quote
      ? [["Total", money.quote.total], ["Floor area", money.quote.floorArea], ...money.quote.lines.map((l) => [l.label, l] as [string, Figure])]
      : money.report
        ? [["Cost", money.report.cost], ["Time", money.report.months]]
        : [];
  const shown = evidence.filter((e): e is [string, Figure] => !!e[1]);
  return (
    <div className="space-y-4" data-testid="money-review">
      {money.quote?.contractor && (
        <p className="text-sm" data-testid="money-contractor">
          <span className="font-medium">From:</span> {money.quote.contractor}
        </p>
      )}
      {money.appraisal?.subject && (
        <p className="text-sm">
          <span className="font-medium">It values:</span> {money.appraisal.subject}
        </p>
      )}
      {money.report && (
        <p className="text-sm">
          <span className="font-medium">{money.report.topic}:</span> {money.report.finding}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="money-evidence">
          {shown.map(([label, f]) => (
            <li key={label} className="space-y-1 px-3 py-2 text-sm">
              <p className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium">{label}</span>
                <strong className="tabular-nums">{f.value.toLocaleString("en-AU")}</strong>
              </p>
              <p className="border-l-2 border-tan/50 pl-3 text-olive/80">
                “{f.quote}” <span className="whitespace-nowrap">(p. {f.page})</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {money.quote && (money.quote.exclusions.length > 0 || money.quote.inclusions.length > 0) && (
        <div className="text-sm">
          {money.quote.inclusions.length > 0 && <p>Includes: {money.quote.inclusions.join("; ")}</p>}
          {money.quote.exclusions.length > 0 && <p>Excludes: {money.quote.exclusions.join("; ")}</p>}
          {money.quote.scope === "demolition" && <p>Asbestos and hazardous materials: {money.quote.hazmat}.</p>}
        </div>
      )}
      {editable &&
        (money.kind === "appraisal" ? (
          <AppraisalForm siteId={siteId} token={token} runId={runId} start={appraisalDraftFrom(money)} setAside={setAsideAction} />
        ) : money.kind === "term_sheet" ? (
          <TermsForm siteId={siteId} token={token} runId={runId} start={termsDraftFrom(money)} />
        ) : (
          <QuoteForm siteId={siteId} token={token} runId={runId} start={quoteDraftFrom(money)} items={CHECKLIST_ITEMS} allowances={siteAllowances(bundle).map((a) => a.item)} />
        ))}
    </div>
  );
}
