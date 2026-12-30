"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { saveSupport } from "./actions";

/** The address on the sign-in pages. Blank hides the line. */
export function SupportForm({ email, seen }: { email: string | null; seen: string }) {
  const [state, action] = useActionState(saveSupport, null);
  return (
    <form action={action} className="max-w-md space-y-4" noValidate>
      <input type="hidden" name="seen" value={seen} />
      <Field id="support-email" name="supportEmail" label="Contact email" type="email" autoComplete="off" key={state?.typed ?? email ?? ""} defaultValue={state?.typed ?? email ?? ""} hint="Leave blank to hide the line." />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <SubmitButton pendingLabel="Saving…">Save contact</SubmitButton>
    </form>
  );
}
