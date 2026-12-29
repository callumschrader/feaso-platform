import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SupportLine } from "@/components/support-line";
import { AuthShell, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { FeedbackControl } from "../../(app)/feedback/feedback-control";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Set password · JACulator" };

export default function SetPasswordPage() {
  return (
    <AuthShell title="Set your password">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <SetPassword />
      </Suspense>
    </AuthShell>
  );
}

async function SetPassword() {
  const user = await requireUser({ allowMfaPending: true });
  return (
    <div className="space-y-4">
      <p className="text-olive/80">
        Signed in as <span className="font-medium text-olive">{user.email}</span>. You&apos;ll use this password to sign in
        from now on.
      </p>
      <PasswordForm email={user.email} />
      <Link href="/" className={`${buttonClass.quiet} -ml-3`}>
        Back
      </Link>
      {/* The database gives an Admin nothing before 2FA, so they get the contact line instead. */}
      {user.mfa === "none" ? <FeedbackControl className={buttonClass.quiet} /> : <SupportLine />}
    </div>
  );
}
