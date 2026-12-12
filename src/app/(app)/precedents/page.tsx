import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Precedents · JACulator" };

/** Placeholder until Package B brings the precedent log. Signed-in members only, like every page here. */
export default function PrecedentsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Precedents</h1>
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <PrecedentsContent />
      </Suspense>
    </div>
  );
}

async function PrecedentsContent() {
  await connection();
  await requireUser();
  return (
    <div className="max-w-2xl space-y-3" data-testid="precedents-placeholder">
      <Notice tone="info">The precedent log is coming soon.</Notice>
      <p className="text-olive/80">
        It will list approved developments near your sites: address, DA number, council area, lot sizes and frontages, the FSR approved, floor area per
        dwelling, parking, approval route, timeframe and the key issues.
      </p>
    </div>
  );
}
