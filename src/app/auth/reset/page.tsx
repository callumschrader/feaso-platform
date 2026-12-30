import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SubmitButton } from "@/components/submit-button";
import { SupportLine } from "@/components/support-line";
import { AuthShell, buttonClass, Notice } from "@/components/ui";
import { cameFromLink, RESET_READY } from "@/lib/auth/reset";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PasswordForm } from "../set-password/password-form";
import { openResetLink, saveResetPassword } from "./actions";
import { AdminLink } from "./admin-link";

export const metadata: Metadata = { title: "Reset password · JACulator" };

export default function ResetPage({ searchParams }: PageProps<"/auth/reset">) {
  return (
    <AuthShell title="Reset your password">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <Reset searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <SupportLine />
      </Suspense>
    </AuthShell>
  );
}

async function Reset({ searchParams }: { searchParams: PageProps<"/auth/reset">["searchParams"] }) {
  const params = await searchParams;
  const pick = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const [code, tokenHash] = [pick("code"), pick("token_hash")];
  // Supabase comes back with ?error= when its link has expired or been used.
  if (!pick("error") && (code || tokenHash)) {
    return (
      <form action={openResetLink} className="space-y-4">
        <p>Continue to choose a new password.</p>
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="token_hash" value={tokenHash} />
        <SubmitButton className="w-full" pendingLabel="Checking link…">
          Continue
        </SubmitButton>
      </form>
    );
  }
  if (pick("error")) return <Expired />;
  const signedIn = await getCurrentUser();
  if (!pick("ready")) {
    // An Admin's email puts its keys after the #, which only the browser sees.
    return (
      <AdminLink>
        {signedIn ? (
          <Link href="/auth/set-password" className={buttonClass.secondary}>
            Change your password
          </Link>
        ) : (
          <Expired />
        )}
      </AdminLink>
    );
  }
  if (!signedIn) return <Expired />;
  const user = await requireUser({ allowMfaPending: true });
  // An Admin's authenticator code comes before the new password, not after.
  if (user.mfa !== "none") redirect(`/auth/mfa?next=${encodeURIComponent(RESET_READY)}`);
  const { data } = await (await createSupabaseServerClient()).auth.getClaims();
  if (!cameFromLink(data?.claims?.amr)) redirect("/auth/set-password");
  return (
    <div className="space-y-4">
      <p className="text-olive/80">
        New password for <span className="font-medium text-olive">{user.email}</span>. Any other device signed in to this account will be signed out.
      </p>
      <PasswordForm email={user.email} save={saveResetPassword} />
    </div>
  );
}

function Expired() {
  return (
    <div className="space-y-4">
      <Notice tone="error">This reset link has expired, was already used, or was opened in a different browser from the one that asked for it. Ask for a new one.</Notice>
      <Link href="/auth/forgot" className={buttonClass.secondary}>
        Get a new link
      </Link>
    </div>
  );
}
