import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SubmitButton } from "@/components/submit-button";
import { SupportLine } from "@/components/support-line";
import { AuthShell } from "@/components/ui";
import { SIGNED_OUT_PATH } from "@/lib/auth/paths";
import { getCurrentUser } from "@/lib/auth/session";
import { signOut } from "../auth/actions";

export const metadata: Metadata = { title: "No access · JACulator" };

export default function NoAccessPage() {
  return (
    <AuthShell title="No access">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <NoAccess />
      </Suspense>
      <Suspense fallback={null}>
        <SupportLine />
      </Suspense>
    </AuthShell>
  );
}

async function NoAccess() {
  const user = await getCurrentUser();
  if (!user) redirect(SIGNED_OUT_PATH);
  if (user.membership) redirect("/");
  return (
    <div className="space-y-4">
      <p>
        You&apos;re signed in as <span className="font-medium">{user.email}</span>, but this account isn&apos;t part of an
        organisation. Ask a JAC Projects Admin to invite you.
      </p>
      <form action={signOut}>
        <SubmitButton variant="secondary" pendingLabel="Signing out…">
          Sign out
        </SubmitButton>
      </form>
    </div>
  );
}
