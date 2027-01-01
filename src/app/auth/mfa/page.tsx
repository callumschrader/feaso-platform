import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SubmitButton } from "@/components/submit-button";
import { SupportLine } from "@/components/support-line";
import { AuthShell } from "@/components/ui";
import { safeNextPath } from "@/lib/auth/paths";
import { requireUser } from "@/lib/auth/session";
import { signOut } from "../actions";
import { ChallengeForm, EnrollForm } from "./mfa-forms";

export const metadata: Metadata = { title: "Two-factor authentication · JACulator" };

export default function MfaPage({ searchParams }: PageProps<"/auth/mfa">) {
  return (
    <AuthShell title="Two-factor authentication">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <Mfa searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <SupportLine />
      </Suspense>
    </AuthShell>
  );
}

async function Mfa({ searchParams }: { searchParams: PageProps<"/auth/mfa">["searchParams"] }) {
  const user = await requireUser({ allowMfaPending: true });
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  if (user.mfa === "none") redirect(next);

  return (
    <div className="space-y-6">
      {user.mfa === "challenge" ? <ChallengeForm next={next} /> : <EnrollForm next={next} reason={user.mfa === "offer" ? "reset" : "admin"} />}
      <form action={signOut} className="border-t-2 border-olive/10 pt-4">
        <SubmitButton variant="quiet" className="-ml-3" pendingLabel="Signing out…">
          Sign out
        </SubmitButton>
      </form>
    </div>
  );
}
