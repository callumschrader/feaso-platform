import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { describeCounts, listSitesForAdmin } from "@/lib/sites/delete";
import { usageLine } from "@/lib/documents/files";
import { KEEP_DAYS, oldFiles } from "@/lib/sites/document-files";
import { formatUpdated, statusLabel } from "@/lib/sites/labels";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { siteHref } from "@/lib/sites/routes";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { DeleteSite } from "./delete-site";
import { RemoveFiles } from "./remove-files";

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
  const [sites, old, used] = await Promise.all([
    listSitesForAdmin(supabase, me.membership.orgId),
    oldFiles(supabase, me.membership.orgId),
    // The total only: no names or files.
    createSupabaseAdminClient().rpc("storage_usage_bytes"),
  ]);
  if (!sites) return <Notice tone="error">Couldn&apos;t load the sites. Reload to try again.</Notice>;
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-olive/85">
        Deleting a site is permanent: its scenarios, sales, research runs, lender terms, reports and uploaded files go with it. Spend records keep the site&apos;s
        name, and the audit log records who deleted it.
      </p>
      <StorageUsed bytes={used.error ? null : Number(used.data)} />
      {old === null && <Notice tone="error">Couldn&apos;t check for old files. Reload to try again.</Notice>}
      {old && old.length > 0 && (
        <section aria-label="Files to remove" className="space-y-2 rounded-2xl border-2 border-tan/40 bg-white/50 p-4" data-testid="old-files">
          <h2 className="font-semibold">Files you could remove</h2>
          <p className="text-sm text-olive/80">These sites have been Not proceeding for {KEEP_DAYS} days or more. Removing their files keeps the site and everything read from them.</p>
          <ul className="divide-y divide-olive/10">
            {old.map((o) => (
              <li key={o.siteId} className="flex flex-wrap items-center justify-between gap-3 py-2" data-old-files={o.siteId}>
                <span className="min-w-0 text-sm">
                  <span className="font-medium break-words">{o.name}</span>
                  <span className="block text-olive/75">
                    {o.files} file{o.files === 1 ? "" : "s"}, {(o.bytes / 1048576).toLocaleString("en-AU", { maximumFractionDigits: 1 })} MB · Not proceeding since {formatUpdated(o.since)}
                  </span>
                </span>
                <RemoveFiles siteId={o.siteId} />
              </li>
            ))}
          </ul>
        </section>
      )}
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
              <DeleteSite siteId={s.id} name={s.name} counts={s.counts} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Supabase's 1 GB is for every project in the organisation together, so this project's total isn't the whole of it. */
function StorageUsed({ bytes }: { bytes: number | null }) {
  if (bytes === null || !Number.isFinite(bytes)) return <Notice tone="error">Couldn&apos;t read how much storage is used.</Notice>;
  const u = usageLine(bytes);
  return (
    <div data-testid="storage-used" data-warn={u.warn}>
      <Notice tone={u.warn ? "error" : "info"}>
        <strong>Uploaded files: {u.text}.</strong> {u.warn && "Nearly full: remove files that are no longer needed. "}
        This counts this project only. Supabase&apos;s 1 GB is shared by every project in the same Supabase organisation, staging included: check the total in the Supabase dashboard under Usage.
      </Notice>
    </div>
  );
}
