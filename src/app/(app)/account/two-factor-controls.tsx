"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, Notice } from "@/components/ui";
import { CodeField } from "../../auth/mfa/mfa-forms";
import { dismissPrompt, turnOffTwoFactor } from "./actions";

export function TurnOffForm() {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(turnOffTwoFactor, null);
  if (!open) {
    return (
      <button type="button" className={buttonClass.secondary} onClick={() => setOpen(true)}>
        Turn off two-factor authentication
      </button>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate data-testid="turn-off">
      <p>Enter the current code from your authenticator app to turn it off.</p>
      <CodeField />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingLabel="Turning off…">Turn off</SubmitButton>
        <button type="button" className={buttonClass.quiet} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** On Sites, for Analysts and Viewers with 2FA off, until "Not now". */
export function TwoFactorBanner() {
  const [state, action] = useActionState(dismissPrompt, null);
  return (
    <section aria-label="Two-factor authentication" className="space-y-3 rounded-lg border-2 border-tan bg-tan/10 p-4" data-testid="two-factor-banner">
      <p>
        <span className="font-semibold">Protect your account with two-factor authentication.</span> A code from your phone stops anyone who gets hold of your password. It takes about two minutes.
      </p>
      <form action={action} className="flex flex-wrap gap-2">
        <Link href="/account" className={buttonClass.primary}>
          Set it up
        </Link>
        <SubmitButton variant="quiet" pendingLabel="Saving…">
          Not now
        </SubmitButton>
      </form>
      {state?.error && <p role="alert" className="text-sm">⚠ {state.error}</p>}
    </section>
  );
}
