import type { ReactNode } from "react";
import { money } from "@/lib/sites/format";
import { APPRAISAL_LABELS, appraisalProblem, appraisalStale, appraisalStaleFrom, priceBreakdown, readAppraisal, type PriceEntry } from "@/lib/sites/sale-price";
import { adoptedOf } from "@/lib/sites/adopted";
import { dayText, sydneyDay } from "@/lib/rules/label";
import type { SiteBundle } from "@/lib/sites/types";
import { RowGroup, ValueRow } from "./value-row";

/** Display names of the people who set the price or applied the appraisal; anyone else reads "someone". */
export type People = Record<string, string>;

const when = (at: string | null) => (at ? dayText(sydneyDay(new Date(at))) : null);
const who = (e: { by: string | null; at: string | null }, people: People) => (e.at ? `${(e.by && people[e.by]) || "someone"}, ${when(e.at)}` : null);

function entryText(e: PriceEntry, people: People): string {
  const what = `${money(e.price)} · ${e.choice === "median" ? "median-adjusted price" : "own price"}${e.gfa ? ` for ${Math.round(e.gfa)} m²` : ""}`;
  return [what, e.reason, who(e, people) ?? "before changes were recorded"].filter(Boolean).join(" · ");
}

/** The price an adoption before D2 wrote, so it isn't shown as someone's own. */
export const adoptionPrice = (b: SiteBundle): number | null => adoptedOf(b)?.decision.wrote.inputs.priceOverride ?? null;

/**
 * How the sale price is worked out (D2): always on show, for editors and
 * readers alike. `summary` stands in for the sales when this person can't read
 * them all (licensed sales are hidden from Viewers).
 */
export function PriceBreakdown({ bundle, people, unsaved = false, summary }: { bundle: SiteBundle; people: People; unsaved?: boolean; summary?: { n: number; median: number | null; price: number | null } }) {
  const b = priceBreakdown(bundle, adoptionPrice(bundle));
  const n = summary?.n ?? b.sales.length;
  const line = (label: string, value: ReactNode, test: string) => (
    <div className="grid gap-x-4 px-3 py-2 text-[15px] sm:grid-cols-[14rem_minmax(0,1fr)]" data-price-line={test}>
      <dt>{label}</dt>
      <dd className="min-w-0 break-words tabular-nums">{value}</dd>
    </div>
  );
  return (
    <section aria-label="How the price is worked out" className="space-y-2">
      <h3 className="text-lg font-semibold">How the price is worked out</h3>
      <dl className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="price-breakdown">
        {line("Price in use", <strong>{summary ? money(summary.price) : money(b.price)} · {b.basis}</strong>, "price")}
        {line(
          "Sales used and adjustments",
          summary ? (
            `${n} (some may be licensed, so they aren't listed here)`
          ) : b.sales.length ? (
            <ul className="space-y-1">
              {b.sales.map((s) => (
                <li key={s.id}>
                  {s.address}: {money(s.price)}
                  {s.adjustment ? ` ${s.adjustment > 0 ? "+" : "−"}${Math.abs(s.adjustment)}% = ${money(s.adjusted)}` : ", no adjustment"}
                  <span className="text-olive/75">{s.gfa ? ` · ${Math.round(s.gfa)} m²${s.similar ? ", similar size" : ""}` : " · no floor area"}</span>
                </li>
              ))}
            </ul>
          ) : (
            "None"
          ),
          "sales",
        )}
        {line("Median", (summary ? summary.median : b.median) ? money(summary ? summary.median : b.median) : "—", "median")}
        {line("Scaling", summary && b.basis === "Plain median of the sales" ? "Worked out from sales not all shown here" : b.scaling, "scaling")}
        {line("Floor area the price is for", b.gfa ? `${b.gfaConfirmed ? "" : "About "}${Math.round(b.gfa)} m²${b.gfaConfirmed ? "" : ", the product's: unconfirmed until accepted or changed beside the price"}` : "Not recorded", "gfa")}
        {line(
          "Set by",
          unsaved ? (
            "You, not saved yet"
          ) : b.record ? (
            <>
              {who(b.record, people)}
              {b.record.reason && ` · ${b.record.reason}`}
            </>
          ) : (
            "Not recorded: set before changes were recorded, or never changed"
          ),
          "by",
        )}
        {b.record && b.record.history.length > 0 && (
          <div className="px-3" data-price-line="history">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-medium">Earlier prices ({b.record.history.length})</summary>
              <ul className="space-y-1 pb-3 text-sm">
                {b.record.history.map((h, i) => (
                  <li key={i}>{entryText(h, people)}</li>
                ))}
              </ul>
            </details>
          </div>
        )}
      </dl>
    </section>
  );
}

/** The applied appraisal (D2), if any, and whether it supports the price. */
export function AppraisalRow({ bundle, people, children }: { bundle: SiteBundle; people: People; children?: ReactNode }) {
  const a = readAppraisal(bundle.scenario?.appraisal);
  const problem = a && appraisalProblem(bundle, a);
  const stale = a && appraisalStale(a, sydneyDay(new Date()));
  return (
    <RowGroup title="Appraisal or valuation" id="appraisal">
      <ValueRow
        ids={["flags:appraisal:stale"]}
        label={a ? APPRAISAL_LABELS[a.kind] : "None applied"}
        value={a ? `${money(a.value)}${a.low && a.high ? ` (${money(a.low)}–${money(a.high)})` : ""}` : "—"}
      >
        {a ? (
          <>
            <p data-testid="appraisal-detail">
              Issued {dayText(a.issued)}
              {a.gfa ? ` · for ${Math.round(a.gfa)} m²` : " · no floor area given"}
              {a.at && ` · applied by ${who(a, people)}`}
            </p>
            <p data-testid="appraisal-supports">{problem ? `It doesn't support the price: ${problem}.` : "It supports the price in use, so it counts as the sales evidence."}</p>
            {stale && <p>Over 3 months old since {dayText(appraisalStaleFrom(a.issued))}: ask for an update. This doesn&apos;t hold anything up.</p>}
            {children}
          </>
        ) : undefined}
      </ValueRow>
    </RowGroup>
  );
}
