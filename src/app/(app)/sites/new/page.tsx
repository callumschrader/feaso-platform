import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SpendNotice } from "@/components/spend-notice";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { claudeConfigured } from "@/lib/research/client.server";
import { NewSiteForm } from "./new-site-form";

export const metadata: Metadata = { title: "New site · Initial Feaso" };

// "Run research now" carries on after the site is created (after()), for up to 5 minutes.
export const maxDuration = 300;

export default function NewSitePage() {
  return (
    <div className="space-y-6">
      <Link href="/" className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline">
        ← Sites
      </Link>
      <h1 className="text-3xl font-semibold">New site</h1>
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <NewSiteContent />
      </Suspense>
    </div>
  );
}

async function NewSiteContent() {
  const user = await requireUser();
  if (user.membership.role === "viewer") {
    return <Notice tone="info">Only Analysts and Admins can add sites.</Notice>;
  }
  return (
    <>
      <SpendNotice orgId={user.membership.orgId} isAdmin={user.membership.role === "admin"} />
      <NewSiteForm researchAvailable={claudeConfigured()} />
    </>
  );
}
