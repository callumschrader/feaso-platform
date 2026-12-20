"use client";

import Link from "next/link";
import { Note } from "@/components/feaso/bits";
import { PHASE_LABELS } from "@/lib/engine/core/risk";
import { siteAllowances } from "@/lib/sites/engine-request";
import { money, monthsText } from "@/lib/sites/format";
import { checkAnchor, fullHref } from "@/lib/sites/routes";
import type { SiteBundle } from "@/lib/sites/types";
import { useOpenRow } from "./live-stage";
import { RowGroup, RowNote, ValueRow } from "./value-row";

/**
 * Allowances for checklist issues, on the Costs step (costs) and the Finance
 * step (months). Read-only: each is changed on its checklist item, which every
 * row links to. Nothing shows without any.
 */
export function RiskAllowanceRows({ bundle, show }: { bundle: SiteBundle; show: "cost" | "months" }) {
  const open = useOpenRow();
  const all = siteAllowances(bundle).filter((a) => a[show] > 0);
  if (!all.length) return null;
  const total = all.reduce((t, a) => t + a[show], 0);
  return (
    <div className="space-y-2" data-testid={`risk-allowances-${show}`}>
      <RowGroup title={show === "cost" ? "Risk allowances" : "Risk allowances (added to the programme)"}>
        {all.map((a) => {
          const href = fullHref(bundle.site.id, "site", checkAnchor(a.item));
          return (
            <ValueRow key={a.item} label={a.item} value={show === "cost" ? money(a.cost) : `+${monthsText(a.months)}`}>
              <RowNote>
                {PHASE_LABELS[a.phase]} phase. {a.firm ? "Quote or report received." : "Not yet firmed up by a quote or report."} {a.note}
              </RowNote>
              <Link
                href={href}
                className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  open(href);
                }}
              >
                Change it on the checklist
              </Link>
            </ValueRow>
          );
        })}
        <ValueRow label="Total" value={show === "cost" ? money(total) : `+${monthsText(total)}`} />
      </RowGroup>
      <Note>
        {show === "cost"
          ? "Ex GST, paid with the phase each falls in and financed like other costs. No contingency or preliminaries are added on top."
          : "Each allowance lengthens its own phase, and they add up. The months above stay as you entered them."}
      </Note>
    </div>
  );
}
