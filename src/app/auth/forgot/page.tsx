import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthShell, buttonClass } from "@/components/ui";
import { loadSupportEmail } from "@/lib/feedback/support";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password · JACulator" };

export default function ForgotPage() {
  return (
    <AuthShell title="Forgot password">
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <Forgot />
      </Suspense>
      <Link href="/login" className={`${buttonClass.quiet} mt-4 -ml-3`}>
        Back to sign in
      </Link>
    </AuthShell>
  );
}

async function Forgot() {
  await connection();
  // The address shown after sending: the same public one as on the sign-in page.
  const contact = await loadSupportEmail(createSupabaseAdminClient()).catch(() => null);
  return <ForgotForm contact={contact} />;
}
