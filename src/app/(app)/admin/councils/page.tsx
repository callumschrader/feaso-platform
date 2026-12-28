import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Section } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { listDrafts, orgPacks } from "@/lib/councils/draft-run";
import { formatUpdated } from "@/lib/sites/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { NewCouncil, UpdateCouncil } from "./new-draft";

export const metadata: Metadata = { title: "Councils · Admin · JACulator" };

export default function AdminCouncilsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium tracking-widest text-tan uppercase">Admin</p>
          <h1 className="text-3xl font-semibold">Councils</h1>
        </div>
        <AdminNav current="councils" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading councils…</p>}>
        <Councils />
      </Suspense>
    </div>
  );
}

async function Councils() {
  const me = await requireAdmin();
  const db = await createSupabaseServerClient();
  const [drafts, packs] = await Promise.all([listDrafts(db, me.membership.orgId), orgPacks(db, me.membership.orgId)]);
  if (!drafts || !packs) return <Notice tone="error">Couldn&apos;t load the councils. Reload to try again.</Notice>;
  const councils = packs.filter((p) => p.kind === "council");
  return (
    <div className="space-y-8">
      <p className="max-w-prose text-olive/85">Read a council&apos;s LEP, DCP and contributions plan into a draft set of rules, then check what Claude wasn&apos;t sure of. A draft never changes a site, and can&apos;t be published yet.</p>
      <Section title="Drafts" id="drafts">
        {drafts.length === 0 ? (
          <Notice tone="info">No drafts yet.</Notice>
        ) : (
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="council-drafts">
            {drafts.map((d) => (
              <li key={d.id} data-draft={d.id}>
                <Link href={`/admin/councils/${d.id}`} className="block min-h-11 px-4 py-3 hover:bg-olive/5">
                  <span className="font-semibold">{d.council}</span>
                  <span className="block text-sm text-olive/75">
                    {d.updates ? "Update" : "New council"} · {d.documents} document{d.documents === 1 ? "" : "s"} · {d.reads} read{d.reads === 1 ? "" : "s"} · updated {formatUpdated(d.updatedAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Start a draft" id="start">
        <div className="grid items-start gap-4 md:grid-cols-2">
          <NewCouncil />
          <UpdateCouncil packs={councils.map((p) => ({ id: p.id, name: p.name, version: p.version }))} />
        </div>
      </Section>
    </div>
  );
}
