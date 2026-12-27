"use client";

import { useState } from "react";
import type { ChecklistEntry } from "@/lib/engine/core/checklist";
import { defaultPhase, ISSUE_HINTS, MAX_RISK_MONTHS, PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import type { Prefill } from "@/lib/sites/default-allowances";
import { numberFromField } from "@/lib/sites/edit";
import { RowConfirm, RowNote, RowNumber, RowSelect } from "./value-row";

const text = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

/** What an Issue needs: how serious it is and, when allowed for, its cost, months and phase. */
export function IssueFields({ id, item, entry, prefill, onChange }: { id: string; item: string; entry: ChecklistEntry; /** The organisation's default allowance (D4). */ prefill: Prefill | null; onChange: (patch: Partial<ChecklistEntry>) => void }) {
  // What was typed, so a half-typed or invalid number stays on screen.
  const [cost, setCost] = useState(text(entry.cost));
  const [months, setMonths] = useState(text(entry.months));
  const allow = entry.sev === "allow";
  return (
    <div className="space-y-3" data-testid="issue-fields">
      <RowSelect
        id={`${id}-severity`}
        label="How serious is it?"
        hint={ISSUE_HINTS[item]}
        value={allow ? "allow" : "stop"}
        options={[
          ["allow", "Allow for it: add a cost or time"],
          ["stop", "Deal-breaker: No-go"],
        ]}
        onChange={(sev) => {
          if (sev !== "allow") return onChange({ sev });
          const blank = !cost.trim() && !months.trim() ? prefill : null;
          if (blank) {
            setCost(text(blank.cost));
            setMonths(text(blank.months));
          }
          onChange({ sev, cost: blank?.cost ?? numberFromField(cost), months: blank?.months ?? numberFromField(months), phase: blank?.phase ?? entry.phase ?? defaultPhase(item) });
        }}
      />
      {allow ? (
        <>
          <RowNote>Say what it&apos;s for in the note, and enter a cost, months or both: that closes the item. Without figures it&apos;s saved as Needs review. Firming it up with a quote or report goes on the Check later list.</RowNote>
          {prefill && entry.cost === prefill.cost && entry.months === prefill.months && <RowNote>Pre-filled from the default allowance: {prefill.from}.</RowNote>}
          <div className="grid gap-3 sm:grid-cols-3">
            <RowNumber id={`${id}-cost`} label="Cost allowance (ex GST)" unit="$" value={cost} onChange={(v) => (setCost(v), onChange({ cost: numberFromField(v) }))} />
            <RowNumber id={`${id}-months`} label="Time allowance" hint={`Whole months, up to ${MAX_RISK_MONTHS}`} unit="months" value={months} onChange={(v) => (setMonths(v), onChange({ months: numberFromField(v) }))} />
            <RowSelect
              id={`${id}-phase`}
              label="Phase"
              hint="Where the cost and months fall"
              value={entry.phase ?? defaultPhase(item)}
              options={RISK_PHASES.map((p) => [p, PHASE_LABELS[p]] as const)}
              onChange={(phase) => onChange({ phase })}
            />
          </div>
          <RowConfirm id={`${id}-firm`} label="Quote or report received" checked={entry.firm === true} onChange={(firm) => onChange({ firm })} />
        </>
      ) : (
        <RowNote>Forces No-go on the full feasibility. Give the reason in the note.</RowNote>
      )}
    </div>
  );
}
