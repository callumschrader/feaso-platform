import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { EnrollForm } from "../../auth/mfa/mfa-forms";
import { TurnOffForm } from "./two-factor-controls";

export const metadata: Metadata = { title: "Account settings · JACulator" };

export default function AccountPage() {
  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-3xl font-semibold">Account settings</h1>
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <Account />
      </Suspense>
    </div>
  );
}

async function Account() {
  const user = await requireUser();
  const { on } = user.twoFactor;
  const isAdmin = user.membership.role === "admin";
  return (
    <>
      <p className="text-olive/80">
        Signed in as <span className="font-medium break-all text-olive">{user.email}</span>
      </p>
      <Section id="password" title="Password">
        <Link href="/auth/set-password" className={buttonClass.secondary}>
          Change password
        </Link>
      </Section>
      <Section id="two-factor" title="Two-factor authentication">
        <p data-testid="two-factor-status" data-on={on}>
          <span className="font-semibold">{on ? "On." : "Off."}</span>{" "}
          {isAdmin ? "Required for Admins." : on ? "Each new sign-in asks for a code from your authenticator app." : "We recommend turning it on: a code from your phone stops anyone who gets hold of your password."}
        </p>
        {!isAdmin && (on ? <TurnOffForm /> : <EnrollForm next="/account" reason="account" />)}
      </Section>
    </>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4 rounded-lg border-2 border-olive/10 bg-white/50 p-5 sm:p-6">
      <h2 id={id} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
