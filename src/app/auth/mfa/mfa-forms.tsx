"use client";

import { useActionState, useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice, buttonClass } from "@/components/ui";
import { leaveOff, startEnrollment, verifyCode, verifyEnrollment, type Enrollment } from "./actions";

export function CodeField() {
  return (
    <Field
      id="code"
      name="code"
      label="6-digit code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]*"
      maxLength={7}
      required
      autoFocus
    />
  );
}

const WHY = {
  admin: "Admins need two-factor authentication.",
  reset: "An Admin reset your two-factor authentication. Set it up again to keep your account protected.",
  account: "",
};

/** `account`: chosen on Account settings. `reset`: after an Admin's reset, where it may be left off. */
export function EnrollForm({ next, reason }: { next: string; reason: keyof typeof WHY }) {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [starting, startTransition] = useTransition();
  const [state, action] = useActionState(verifyEnrollment, null);

  if (!enrollment || "error" in enrollment) {
    return (
      <div className="space-y-4">
        <p>
          {WHY[reason]} You&apos;ll need an authenticator app on your phone, such as Google Authenticator, Microsoft
          Authenticator or 1Password.
        </p>
        {reason === "account" && <p>Turning it on signs you out on your other devices.</p>}
        {enrollment && "error" in enrollment && <Notice tone="error">{enrollment.error}</Notice>}
        <button
          type="button"
          className={`${buttonClass.primary} w-full`}
          disabled={starting}
          onClick={() => startTransition(async () => setEnrollment(await startEnrollment()))}
        >
          {starting ? "Preparing…" : reason === "account" ? "Turn on two-factor authentication" : "Set up authenticator"}
        </button>
        {reason === "reset" && <LeaveOffForm next={next} />}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open your authenticator app and add a new account.</li>
        <li>Scan this QR code, or enter the key below by hand.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      {enrollment.qr && (
        // eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL from Supabase, not a remote image
        <img
          src={enrollment.qr}
          alt="QR code for your authenticator app"
          width={200}
          height={200}
          className="mx-auto rounded-md bg-white p-2"
        />
      )}
      <div>
        <p className="text-sm font-medium">Key (if you can&apos;t scan)</p>
        <code className="mt-1 block select-all break-all rounded-md bg-white/70 px-3 py-2 font-mono text-sm">
          {enrollment.secret}
        </code>
      </div>
      <input type="hidden" name="factorId" value={enrollment.factorId} />
      <input type="hidden" name="next" value={next} />
      <CodeField />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <SubmitButton className="w-full" pendingLabel="Checking…">
        Verify and continue
      </SubmitButton>
    </form>
  );
}

function LeaveOffForm({ next }: { next: string }) {
  const [state, action] = useActionState(leaveOff, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="next" value={next} />
      <SubmitButton variant="secondary" className="w-full" pendingLabel="Saving…">
        Leave it off
      </SubmitButton>
      <p className="text-sm text-olive/70">You can turn it on later in Account settings.</p>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  );
}

export function ChallengeForm({ next }: { next: string }) {
  const [state, action] = useActionState(verifyCode, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <p>Enter the current code from your authenticator app.</p>
      <input type="hidden" name="next" value={next} />
      <CodeField />
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <SubmitButton className="w-full" pendingLabel="Checking…">
        Verify
      </SubmitButton>
    </form>
  );
}
