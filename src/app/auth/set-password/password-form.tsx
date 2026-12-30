"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/invite";
import { setPassword, type PasswordState } from "./actions";

export function PasswordForm({ email, save = setPassword }: { email: string | null; save?: (prev: PasswordState, form: FormData) => Promise<PasswordState> }) {
  const [state, action] = useActionState(save, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      {/* Lets password managers save the new password against the right account. */}
      <input type="email" name="username" autoComplete="username" value={email ?? ""} readOnly hidden />
      <Field
        id="password"
        name="password"
        type="password"
        label="New password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters. A short phrase works well.`}
        required
      />
      <Field id="confirm" name="confirm" type="password" label="Repeat new password" autoComplete="new-password" required />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <SubmitButton className="w-full" pendingLabel="Saving…">
        Save password
      </SubmitButton>
    </form>
  );
}
