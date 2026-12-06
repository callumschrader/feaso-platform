import type { Metadata } from "next";
import { Suspense } from "react";
import { pct } from "@/lib/sites/format";
import { requireAdmin } from "@/lib/auth/session";
import { targetMarginPct } from "@/lib/sites/engine-request";
import type { Json } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings · Admin · Initial Feaso" };

export default function AdminSettingsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-tan">Admin</p>
          <h1 className="text-3xl font-semibold">Settings</h1>
        </div>
        <AdminNav current="settings" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading settings…</p>}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const { data: org } = await supabase.from("organisations").select("defaults, updated_at").eq("id", me.membership.orgId).single();
  if (!org) return <p>Couldn&apos;t load the settings. Reload to try again.</p>;
  const target = targetMarginPct(org.defaults as Json);
  return (
    <section aria-labelledby="target" className="space-y-4" data-testid="settings-target">
      <h2 id="target" className="text-xl font-semibold">
        Target margin
      </h2>
      <div className="max-w-prose space-y-2 text-olive/85">
        <p>
          Currently <strong>{pct(target / 100, 1)}</strong> on cost, for every site in the organisation.
        </p>
        <p>
          It sets the Go / Marginal / No-go verdicts, the residual land value and the sensitivity grid&apos;s colours. Saving recalculates every
          site&apos;s stored results straight away.
        </p>
      </div>
      <SettingsForm target={target} seen={org.updated_at} />
    </section>
  );
}
