import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sites · Initial Feaso" };

export default function SitesPage() {
  return (
    <div>
      <h1 className="text-3xl font-semibold">Sites</h1>
      <Suspense fallback={<p className="mt-4 text-olive/70">Loading…</p>}>
        <Welcome />
      </Suspense>
    </div>
  );
}

async function Welcome() {
  const user = await requireUser();
  return (
    <p className="mt-4 text-olive/80">
      Welcome{user.membership.displayName ? `, ${user.membership.displayName}` : ""}. The site list arrives in the next
      work package (3c).
    </p>
  );
}
