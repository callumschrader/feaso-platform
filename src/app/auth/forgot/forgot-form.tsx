"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { RESET_SENT } from "@/lib/auth/reset";
import { requestReset } from "./actions";

export function ForgotForm({ contact }: { contact: string | null }) {
  const [state, action] = useActionState(requestReset, null);
  if (state?.sent) {
    return (
      <Notice tone="success">
        <p data-testid="reset-sent">
          {RESET_SENT}
          {contact && (
            <>
              {" Didn't get it within 5 minutes? Contact "}
              <a href={`mailto:${contact}`} className="font-medium break-all underline underline-offset-4">
                {contact}
              </a>
              .
            </>
          )}
        </p>
        <p className="mt-2">Open the link in this browser, on this device.</p>
      </Notice>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field id="email" name="email" type="email" label="Email" autoComplete="email" required />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <SubmitButton className="w-full" pendingLabel="Sending…">
        Send reset link
      </SubmitButton>
    </form>
  );
}
