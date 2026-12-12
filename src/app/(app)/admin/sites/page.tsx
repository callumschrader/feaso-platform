import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { describeCounts, listSitesForAdmin } from "@/lib/sites/delete";
import { formatUpdated, statusLabel } from "@/lib/sites/labels";
import { siteHref } from "@/lib/sites/routes";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { DeleteSite } from "./delete-site";

export const metadata: Metadata = { title: "Sites · Admin · JACulator" };

export default function AdminSitesPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium tracking-widest text-tan uppercase">Admin</p>
          <h1 className="text-3xl font-semibold">Sites</h1>
        </div>
        <AdminNav current="sites" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading sites…</p>}>
        <SitesList />
      </Suspense>
    </div>
  );
}

async function SitesList() {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const sites = await listSitesForAdmin(supabase, me.membership.orgId);
  if (!sites) return <Notice tone="error">Couldn&apos;t load the sites. Reload to try again.</Notice>;
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-olive/85">
        Deleting a site is permanent: its scenarios, sales, research runs, lender terms and reports go with it. Spend records keep the site&apos;s
        name, and the audit log records who deleted it.
      </p>
      {sites.length === 0 ? (
        <Notice tone="info">No sites yet.</Notice>
      ) : (
        <ul className="divide-y divide-olive/10 rounded-2xl bg-white/50" data-testid="admin-sites">
          {sites.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4" data-site={s.id}>
              <div className="min-w-0 space-y-0.5">
                <Link href={siteHref(s.id)} className="font-semibold break-words underline-offset-4 hover:underline">
                  {s.name}
                </Link>
                <p className="text-sm text-olive/75">
                  {[s.address && s.address !== s.name ? s.address : null, statusLabel(s.status), `updated ${formatUpdated(s.updatedAt)}`].filter(Boolean).join(" · ")}
                </p>
                <p className="text-sm text-olive/75">Holds {describeCounts(s.counts)}.</p>
              </div>
              <DeleteSite siteId={s.id} name={s.name} holds={describeCounts(s.counts)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
