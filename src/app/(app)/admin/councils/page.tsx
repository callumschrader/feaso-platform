import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Section } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { listDrafts } from "@/lib/councils/draft-run";
import { packStates, type PackState } from "@/lib/councils/recheck-run";
import { dayText } from "@/lib/rules/label";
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
  const [drafts, s] = await Promise.all([listDrafts(db, me.membership.orgId), packStates(db, me.membership.orgId)]);
  if (!drafts || !s) return <Notice tone="error">Couldn&apos;t load the councils. Reload to try again.</Notice>;
  const councils = s.states.map((x) => x.pack);
  const rest = [...new Map(s.rows.filter((r) => !councils.some((p) => p.id === r.pack_id)).map((r) => [r.pack_id, r])).values()];
  return (
    <div className="space-y-8">
      <p className="max-w-prose text-olive/85">Read a council&apos;s LEP, DCP and contributions plan into a draft set of rules, then check what Claude wasn&apos;t sure of. A draft never changes a site until it&apos;s published.</p>
      <Section title="Rule packs in use" id="packs">
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="council-packs">
          {s.states.map((x) => (
            <li key={x.pack.id} data-pack={x.pack.id}>
              <Link href={`/admin/councils/pack/${encodeURIComponent(x.pack.id)}`} className="block min-h-11 px-4 py-3 hover:bg-olive/5">
                <span className="font-semibold">{x.pack.name}</span>
                <PackFlag x={x} />
                <span className="block text-sm text-olive/75">
                  {[`Version ${x.pack.version}`, x.builtIn ? "built in" : `from ${dayText(x.startsOn!)}`, `checked ${dayText(x.check?.by ? x.check.checkedOn : x.pack.checked)}`, x.next ? `check again ${dayText(x.next)}` : "no recheck date", ...x.scheduled.map((v) => `version ${v.version} ${v.withdrawn ? "withdraws it" : "starts"} on ${dayText(v.startsOn)}`)].join(" · ")}
                </span>
              </Link>
            </li>
          ))}
          {rest.map((r) => (
            <li key={r.pack_id} data-pack={r.pack_id}>
              <Link href={`/admin/councils/pack/${encodeURIComponent(r.pack_id)}`} className="block min-h-11 px-4 py-3 hover:bg-olive/5">
                <span className="font-semibold">{s.rows.find((x) => x.pack_id === r.pack_id && x.pack)?.pack?.name ?? r.pack_id}</span>
                <span className="block text-sm text-olive/75">Not in use: scheduled or withdrawn</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-olive/75" data-testid="state-packs">
          State rules, kept in the app: {s.stateful.map((p) => `${p.name}${p.recheckBy ? `, unconfirmed from ${dayText(p.recheckBy)}, when a known amendment starts` : ""}`).join("; ")}.
        </p>
      </Section>
      <Section title="Drafts" id="drafts">
        {drafts.length === 0 ? (
          <Notice tone="info">No open drafts. Once published, a draft&apos;s rules are under Rule packs in use.</Notice>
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

/** Something for an Admin to do about these rules. */
function PackFlag({ x }: { x: PackState }) {
  const text = x.check?.newer.length ? "Newer document found: update these rules" : x.search?.status === "running" ? "Checking for updates…" : x.search?.updates ? "Search finished: mark it checked" : x.due ? "Check for updates" : null;
  return text ? (
    <span className="ml-2 inline-block rounded border border-[#8f3a25] px-1.5 text-sm text-[#8f3a25]" data-flag-pack={x.pack.id}>
      {text}
    </span>
  ) : null;
}
