import type { Metadata } from "next";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { formatUpdated, statusLabel, VERDICT_PLACEHOLDER } from "@/lib/sites/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Sites · Initial Feaso" };

export default function SitesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Sites</h1>
      <Suspense fallback={<p className="text-olive/70">Loading sites…</p>}>
        <SiteList />
      </Suspense>
    </div>
  );
}

type SiteRow = { id: string; name: string; address: string | null; status: string; updated_at: string };

async function SiteList() {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  // RLS decides which sites this person can see; the org filter keeps it to their organisation.
  const { data, error } = await supabase
    .from("sites")
    .select("id, name, address, status, updated_at")
    .eq("org_id", user.membership.orgId)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (error) {
    console.error("sites list failed:", error.code);
    return <Notice tone="error">Couldn&apos;t load sites. Refresh the page to try again.</Notice>;
  }
  const sites = (data ?? []) as SiteRow[];
  if (!sites.length) {
    return <Notice tone="info">No sites yet.</Notice>;
  }

  return (
    <section aria-label="Sites" className="space-y-3">
      <p className="text-sm text-olive/70">
        {sites.length} {sites.length === 1 ? "site" : "sites"}. Verdicts appear once the feasibility calculations are built.
      </p>

      {/* Phone: cards */}
      <ul className="divide-y-2 divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 md:hidden">
        {sites.map((s) => (
          <li key={s.id} className="space-y-1 p-4">
            <p className="font-medium">{s.name}</p>
            {s.address && <p className="text-sm text-olive/80">{s.address}</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
              <dt className="text-olive/70">Status</dt>
              <dd>{statusLabel(s.status)}</dd>
              <dt className="text-olive/70">Verdict</dt>
              <dd className="text-olive/70">{VERDICT_PLACEHOLDER}</dd>
              <dt className="text-olive/70">Updated</dt>
              <dd>{formatUpdated(s.updated_at)}</dd>
            </dl>
          </li>
        ))}
      </ul>

      {/* Wider screens: table */}
      <div className="hidden overflow-x-auto rounded-lg border-2 border-olive/10 bg-white/50 md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Sites, most recently updated first</caption>
          <thead className="border-b-2 border-olive/10 text-olive/80">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Address</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Verdict</th>
              <th scope="col" className="px-4 py-3 font-medium">Last updated</th>
            </tr>
          </thead>
          <tbody className="divide-y-2 divide-olive/10">
            {sites.map((s) => (
              <tr key={s.id}>
                <th scope="row" className="px-4 py-3 font-medium">{s.name}</th>
                <td className="px-4 py-3">{s.address ?? "—"}</td>
                <td className="px-4 py-3 whitespace-nowrap">{statusLabel(s.status)}</td>
                <td className="px-4 py-3 whitespace-nowrap text-olive/70">{VERDICT_PLACEHOLDER}</td>
                <td className="px-4 py-3 whitespace-nowrap">{formatUpdated(s.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
