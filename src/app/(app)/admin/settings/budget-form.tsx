"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { CAP_MAX_AUD, CAP_MIN_AUD, RATE_MAX, RATE_MIN } from "@/lib/spend/budget";
import { saveBudget } from "./actions";

/** The monthly research budget (A$) and the US$→A$ rate, saved together (5c-1). */
export function BudgetForm({ capAud, rate, seen }: { capAud: number; rate: number; seen: string }) {
  const [state, action] = useActionState(saveBudget, null);
  return (
    <form action={action} className="max-w-md space-y-4" noValidate>
      <input type="hidden" name="seen" value={seen} />
      <Field
        id="spend-cap"
        name="capAud"
        label="Monthly research budget (A$)"
        type="number"
        inputMode="numeric"
        min={CAP_MIN_AUD}
        max={CAP_MAX_AUD}
        step={1}
        defaultValue={capAud}
        hint={`Whole dollars, A$${CAP_MIN_AUD} to A$${CAP_MAX_AUD.toLocaleString("en-AU")}. A$0 switches research off.`}
        required
      />
      <Field
        id="usd-aud-rate"
        name="usdAudRate"
        label="Exchange rate (A$ per US$)"
        type="number"
        inputMode="decimal"
        min={RATE_MIN}
        max={RATE_MAX}
        step={0.0001}
        defaultValue={rate}
        hint={`${RATE_MIN.toFixed(1)} to ${RATE_MAX.toFixed(1)}. API costs are billed in US$; each run keeps the rate it was settled at.`}
        required
      />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <SubmitButton pendingLabel="Saving…">Save budget</SubmitButton>
    </form>
  );
}
