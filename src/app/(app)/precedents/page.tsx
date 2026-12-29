import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SourceLink } from "@/components/source-link";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { packDisagreement } from "@/lib/precedents/pack-check";
import { packsOf } from "@/lib/rules/versions";
import { loadRulePacks } from "@/lib/sites/load";
import { lotsText, OUTCOME_LABELS, PATHWAY_LABELS, ROUTE_LABELS, streetText, type Precedent } from "@/lib/precedents/precedents";
import { canAddPrecedent, canChangePrecedent, listPrecedents, sitesByStreet } from "@/lib/precedents/store";
import { siteHref } from "@/lib/sites/routes";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DeletePrecedent, PrecedentForm } from "./precedent-form";

export const metadata: Metadata = { title: "Precedents · JACulator" };

/** The organisation's precedent log (C2b): every member reads it; Admins and Analysts add. */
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
  const user = await requireUser();
  const db = await createSupabaseServerClient();
  const [all, sites, packs] = await Promise.all([listPrecedents(db), sitesByStreet(db), loadRulePacks(db, [user.membership.orgId])]);
  if (!all) return <Notice tone="error">Couldn&apos;t load the precedents. Reload to try again.</Notice>;
  const actor = { userId: user.id, role: user.membership.role };
  const prompt = actor.role === "admin" ? packDisagreement(all, packsOf({ rulePacks: packs.get(user.membership.orgId) })) : null;
  const streets = [...new Set(all.map((p) => p.street_key))].sort();
  return (
    <div className="space-y-6" data-testid="precedents">
      <p className="max-w-2xl text-olive/80">Approvals the organisation has found, linked to its sites in the same street. No names or contact details: addresses, numbers and the decision only.</p>
      {prompt && (
        <Notice tone="info">
          <span data-testid="pack-prompt">
            The log has approved semi-detached lots smaller than the Inner West rule pack&apos;s {prompt.area} m² / {prompt.frontage} m:{" "}
            {prompt.smaller.map((s) => `${s.address}${s.da ? ` (${s.da})` : ""}: ${s.area ?? "—"} m², ${s.frontage ?? "—"} m`).join("; ")}. The pack hasn&apos;t changed: decide whether it should.
          </span>
        </Notice>
      )}
      {canAddPrecedent(actor) && <PrecedentForm />}
      {all.length === 0 && <p>No precedents yet.</p>}
      {streets.map((key) => (
        <section key={key} className="space-y-2" aria-label={streetText(key)}>
          <h2 className="text-xl font-semibold">{streetText(key)}</h2>
          {(sites.get(key) ?? []).length > 0 && (
            <p className="text-sm">
              Sites in this street:{" "}
              {sites.get(key)!.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && ", "}
                  <Link className="underline underline-offset-4" href={siteHref(s.id)}>
                    {s.address}
                  </Link>
                </span>
              ))}
            </p>
          )}
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
            {all
              .filter((p) => p.street_key === key)
              .map((p) => (
                <Row key={p.id} p={p} canChange={canChangePrecedent(actor, p)} canDelete={actor.role === "admin"} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ p, canChange, canDelete }: { p: Precedent; canChange: boolean; canDelete: boolean }) {
  return (
    <li className="space-y-1 px-3 py-2 text-sm" data-precedent={p.da_number ?? p.id}>
      <p className="font-medium">
        {p.address} · {ROUTE_LABELS[p.route]} {p.da_number ?? ""} · {OUTCOME_LABELS[p.outcome]}
        {p.decided && ` ${p.decided}`}
        {p.council && <span className="font-normal text-olive/75"> · {p.council}</span>}
      </p>
      <p className="tabular-nums">
        {p.pathway ? `${PATHWAY_LABELS[p.pathway]} · ` : ""}
        {p.site_area_m2 !== null && `site ${p.approx ? "~" : ""}${p.site_area_m2} m²`}
        {p.frontage_m !== null && `, ${p.approx ? "~" : ""}${p.frontage_m} m · `}
        lots {lotsText(p)}
        {p.fsr !== null && ` · FSR ${p.fsr}:1`}
        {p.months_to_decide !== null && ` · ${p.months_to_decide} months to decide`}
        {p.approx && " · approximate"}
      </p>
      {p.notes && <p className="text-olive/80">{p.notes}</p>}
      <p className="flex flex-wrap items-center gap-2">
        {p.source && <span className="text-olive/75">{p.source}</span>}
        {p.source_url && <SourceLink url={p.source_url} />}
      </p>
      {(canChange || canDelete) && (
        <div className="flex flex-wrap gap-2">
          {canChange && <PrecedentForm existing={p} />}
          {canDelete && <DeletePrecedent id={p.id} address={p.address} />}
        </div>
      )}
    </li>
  );
}
