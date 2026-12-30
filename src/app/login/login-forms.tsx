"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, Field, Notice } from "@/components/ui";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import { sendSignInLink, signInWithPassword } from "./actions";

const LINK_ERRORS: Record<string, string> = {
  link: "That link is invalid, already used or expired. Sign in below, or ask an Admin for a new link.",
};

export function LoginForms() {
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const linkError = LINK_ERRORS[params.get("error") ?? ""];

  const [pwState, pwAction] = useActionState(signInWithPassword, null);
  const [linkState, linkAction] = useActionState(sendSignInLink, null);

  return (
    <div className="space-y-6">
      {linkError && <Notice tone="error">{linkError}</Notice>}

      <form action={pwAction} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field id="email" name="email" type="email" label="Email" autoComplete="email" required />
        <Field id="password" name="password" type="password" label="Password" autoComplete="current-password" required />
        {pwState?.error && <Notice tone="error">{pwState.error}</Notice>}
        <SubmitButton className="w-full" pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
        <Link href="/auth/forgot" className={`${buttonClass.quiet} -ml-3`}>
          Forgot password?
        </Link>
      </form>

      {/* Hidden until email delivery is set up (NEXT_PUBLIC_EMAIL_LINKS). */}
      {EMAIL_LINKS_ENABLED && (
      <details className="group border-t-2 border-olive/10 pt-4">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium text-olive underline-offset-4 hover:underline">
          Email me a sign-in link instead
        </summary>
        <form action={linkAction} className="mt-3 space-y-4" noValidate>
          <input type="hidden" name="next" value={next} />
          <Field id="link-email" name="email" type="email" label="Email" autoComplete="email" required />
          {linkState?.error && <Notice tone="error">{linkState.error}</Notice>}
          {linkState?.message && <Notice tone="success">{linkState.message}</Notice>}
          <SubmitButton variant="secondary" className="w-full" pendingLabel="Sending…">
            Send link
          </SubmitButton>
        </form>
      </details>
      )}

      <p className="text-sm text-olive/70">
        Access is by invitation only. Ask a JAC Projects Admin for an invite.
      </p>
    </div>
  );
}
