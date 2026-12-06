"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { TARGET_MAX, TARGET_MIN, TARGET_STEP } from "@/lib/sites/settings-limits";
import { saveSettings } from "./actions";

export function SettingsForm({ target, seen }: { target: number; seen: string }) {
  const [state, action] = useActionState(saveSettings, null);
  return (
    <form action={action} className="max-w-md space-y-4" noValidate>
      <input type="hidden" name="seen" value={seen} />
      <Field
        id="target-margin"
        name="targetMarginPct"
        label="Target margin on cost (%)"
        type="number"
        inputMode="decimal"
        min={TARGET_MIN}
        max={TARGET_MAX}
        step={TARGET_STEP}
        defaultValue={target}
        hint={`${TARGET_MIN}% to ${TARGET_MAX}%, in steps of ${TARGET_STEP}%.`}
        required
      />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <SubmitButton pendingLabel="Saving and recalculating…">Save and recalculate</SubmitButton>
    </form>
  );
}
