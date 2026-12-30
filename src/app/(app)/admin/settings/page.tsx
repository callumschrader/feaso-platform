import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { pct } from "@/lib/sites/format";
import { requireAdmin } from "@/lib/auth/session";
import { orgSettingsFrom, targetMarginPct } from "@/lib/sites/engine-request";
import type { Json } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { readDefaultAllowances } from "@/lib/sites/default-allowances";
import { AllowancesForm } from "./allowances-form";
import { BudgetForm } from "./budget-form";
import { SettingsForm } from "./settings-form";
import { SupportForm } from "./support-form";

export const metadata: Metadata = { title: "Settings · Admin · JACulator" };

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
  const { data: org } = await supabase.from("organisations").select("defaults, updated_at, monthly_spend_cap_aud, usd_aud_rate, analyst_monthly_limit_aud, support_email").eq("id", me.membership.orgId).single();
  if (!org) return <p>Couldn&apos;t load the settings. Reload to try again.</p>;
  const defaults = org.defaults as Json;
  const target = targetMarginPct(defaults);
  const townhouseTarget = targetMarginPct(defaults, "townhouses");
  const townhouseOwn = orgSettingsFrom(defaults).targetMarginByType?.townhouses !== undefined;
  return (
    <>
    <section aria-labelledby="target" className="space-y-6" data-testid="settings-target">
      <h2 id="target" className="text-xl font-semibold">
        Target margin
      </h2>
      <div className="max-w-prose space-y-2 text-olive/85">
        <p>
          Duplex: <strong>{pct(target / 100, 1)}</strong> on cost. Townhouses: <strong>{pct(townhouseTarget / 100, 1)}</strong> on cost
          {townhouseOwn ? "" : " (the same as duplex until you set its own)"}.
        </p>
        <p>
          It sets the Go / Marginal / No-go verdicts, the residual land value and the sensitivity grid&apos;s colours. Saving recalculates the
          stored results of the sites it affects straight away.
        </p>
      </div>
      <SettingsForm target={target} seen={org.updated_at} devType="duplex" label="Duplex target margin on cost (%)" />
      <div data-testid="settings-target-townhouses">
        <SettingsForm target={townhouseTarget} seen={org.updated_at} devType="townhouses" label="Townhouse target margin on cost (%)" />
      </div>
    </section>
    <section aria-labelledby="allowances" className="space-y-6" data-testid="settings-allowances">
      <h2 id="allowances" className="text-xl font-semibold">
        Default allowances
      </h2>
      <p className="max-w-prose text-olive/85">
        Your usual figures for a checklist issue you allow for. They pre-fill the cost, months and phase when someone chooses &ldquo;Allow for it&rdquo;, who can change them before saving. Changing this list never changes a site.
      </p>
      <AllowancesForm list={readDefaultAllowances(defaults)} seen={org.updated_at} />
    </section>
    <section aria-labelledby="budget" className="space-y-6" data-testid="settings-budget">
      <h2 id="budget" className="text-xl font-semibold">
        Research budget
      </h2>
      <div className="max-w-prose space-y-2 text-olive/85">
        <p>
          Paid research (Claude web research and paste extraction) stops for the month once this budget is used. Admins see the spend and the run log
          on <Link href="/admin/spend" className="underline underline-offset-4">Spend</Link>; Analysts only see that the budget is near or used.
        </p>
      </div>
      <BudgetForm capAud={Number(org.monthly_spend_cap_aud)} analystLimitAud={Number(org.analyst_monthly_limit_aud)} rate={Number(org.usd_aud_rate)} seen={org.updated_at} />
    </section>
    <section aria-labelledby="support" className="space-y-6" data-testid="settings-support">
      <h2 id="support" className="text-xl font-semibold">
        Contact for sign-in problems
      </h2>
      <p className="max-w-prose text-olive/85">
        Shown as &ldquo;Trouble signing in? Email …&rdquo; on the sign-in, invite, two-factor and no-access pages, where the Feedback button can&apos;t work. Anyone who opens the sign-in page can see it.
      </p>
      <SupportForm email={org.support_email} seen={org.updated_at} />
    </section>
    </>
  );
}
