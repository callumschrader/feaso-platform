"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { TARGET_MAX, TARGET_MIN, TARGET_STEP } from "@/lib/sites/settings-limits";
import { saveSettings } from "./actions";

/** One target margin (duplex / general, or townhouses), saved on its own. */
export function SettingsForm({ target, seen, devType, label }: { target: number; seen: string; devType: "duplex" | "townhouses"; label: string }) {
  const [state, action] = useActionState(saveSettings, null);
  const id = devType === "duplex" ? "target-margin" : `target-margin-${devType}`;
  return (
    <form action={action} className="max-w-md space-y-4" noValidate>
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="devType" value={devType} />
      <Field
        id={id}
        name="targetMarginPct"
        label={label}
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
