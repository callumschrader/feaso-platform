import type { Metadata } from "next";
import { Suspense } from "react";
import { SupportLine } from "@/components/support-line";
import { AuthShell } from "@/components/ui";
import { LoginForms } from "./login-forms";

export const metadata: Metadata = { title: "Sign in · JACulator" };

export default function LoginPage() {
  return (
    <AuthShell title="Sign in">
      {/* Reads ?next and ?error, so it renders per request behind a boundary. */}
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <LoginForms />
      </Suspense>
      <Suspense fallback={null}>
        <SupportLine />
      </Suspense>
    </AuthShell>
  );
}
