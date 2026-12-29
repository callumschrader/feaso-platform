import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SubmitButton } from "@/components/submit-button";
import { SupportLine } from "@/components/support-line";
import { AuthShell, Notice, buttonClass } from "@/components/ui";
import { confirmLink } from "../actions";

export const metadata: Metadata = { title: "Continue · JACulator" };

export default function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  return (
    <AuthShell title="Continue to JACulator">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <ConfirmForm searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <SupportLine />
      </Suspense>
    </AuthShell>
  );
}

async function ConfirmForm({ searchParams }: { searchParams: PageProps<"/auth/confirm">["searchParams"] }) {
  const params = await searchParams;
  const pick = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const tokenHash = pick("token_hash");
  const type = pick("type");
  const code = pick("code");
  const next = pick("next");

  if (!(tokenHash && type) && !code) {
    return (
      <div className="space-y-4">
        <Notice tone="error">This link is incomplete. Copy the whole link, or ask an Admin for a new one.</Notice>
        <Link href="/login" className={buttonClass.secondary}>
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form action={confirmLink} className="space-y-4">
      <p>{type === "invite" ? "You've been invited to JAC Projects. Continue to set your password." : "Continue to sign in."}</p>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="next" value={next} />
      <SubmitButton className="w-full" pendingLabel="Checking link…">
        Continue
      </SubmitButton>
      <p className="text-sm text-olive/70">Links work once. If this one has expired, ask an Admin for a new one.</p>
    </form>
  );
}
