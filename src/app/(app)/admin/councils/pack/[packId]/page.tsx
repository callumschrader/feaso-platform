import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Section } from "@/components/feaso/bits";
import { SourceLink } from "@/components/source-link";
import { buttonClass, Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { FINDER_RESERVE_AUD, FINDER_USUAL, UPDATE_LABELS, type Update } from "@/lib/councils/finder";
import { overtaken } from "@/lib/councils/publish";
import { defaultRecheck } from "@/lib/councils/publish-run";
import { packStates, type PackState } from "@/lib/councils/recheck-run";
import { claudeConfigured } from "@/lib/research/client.server";
import { dayText, sydneyDay } from "@/lib/rules/label";
import { PACKS } from "@/lib/rules/packs";
import { formatUpdated } from "@/lib/sites/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../../../admin-nav";
import { Poll } from "../../[id]/setup";
import { PublishPanel } from "../../publish-panel";
import { Recheck } from "./recheck";

export const metadata: Metadata = { title: "Council rules · Admin · JACulator" };
/** The search, and refreshing sites after publishing, carry on after the response. */
export const maxDuration = 300;

type Props = { params: Promise<{ packId: string }> };

export default function CouncilPackPage({ params }: Props) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-sm font-medium tracking-widest text-tan uppercase">Admin</p>
        <AdminNav current="councils" />
        <Link href="/admin/councils" className={`${buttonClass.quiet} -ml-3`}>
          ‹ All councils
        </Link>
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading the rules…</p>}>
        <Pack params={params} />
      </Suspense>
    </div>
  );
}

const STATE: Record<Update["state"], string> = { same: "Still in force", newer: "Newer document in force", coming: "Coming, not in force yet", unsure: "Couldn't tell" };

async function Pack({ params }: Props) {
  const me = await requireAdmin();
  const packId = decodeURIComponent((await params).packId);
  const db = await createSupabaseServerClient();
  const now = new Date();
  const today = sydneyDay(now);
  const [s, members] = await Promise.all([packStates(db, me.membership.orgId, now), db.from("memberships").select("user_id, display_name").eq("org_id", me.membership.orgId)]);
  if (!s) return <Notice tone="error">Couldn&apos;t load these rules. Reload to try again.</Notice>;
  const x = s.states.find((p) => p.pack.id === packId) ?? null;
  const rows = s.rows.filter((r) => r.pack_id === packId);
  const file = PACKS.find((p) => p.id === packId && p.kind === "council") ?? null;
  if (!x && !rows.length) return <Notice tone="error">These rules aren&apos;t here.</Notice>;
  const who = (id: string | null) => (members.data ?? []).find((m) => m.user_id === id)?.display_name ?? "an Admin";
  const name = x?.pack.name ?? rows.find((r) => r.pack)?.pack?.name ?? packId;
  const scheduled = overtaken(rows, packId, today);
  const inUse = (v: number, pack: boolean) => !!x && pack && x.pack.version === v;
  const exportHref = (v: number) => `/admin/councils/pack/${encodeURIComponent(packId)}/export?version=${v}`;
  return (
    <div className="space-y-10">
      <Poll on={x?.search?.status === "running"} />
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold break-words">{name}</h1>
        <p className="text-olive/80" data-testid="pack-line">
          {x ? `Version ${x.pack.version} in use${x.builtIn ? ", built into the app" : `, since ${dayText(x.startsOn!)}`}` : scheduled.length ? "Not in use yet" : "Withdrawn: its sites have no council rules"}
        </p>
      </header>
      {x?.fileChanged && <Notice tone="info">The app now has a built-in version {x.fileChanged}, changed since this council&apos;s rules were first published here. The published version is still the one in use.</Notice>}

      {x && <Updates x={x} packId={packId} today={today} who={who} />}

      <Section title="Versions" id="versions" intro="A version is never edited or deleted. Going back adds a new version that repeats an earlier one.">
        <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 text-sm" data-testid="versions">
          {rows.map((r) => {
            const waiting = scheduled.includes(r);
            return (
              <li key={r.id} className="space-y-2 px-4 py-3" data-version={r.version}>
                <p>
                  <span className="font-semibold">{r.pack ? `Version ${r.version}` : `Version ${r.version}: ${file ? "back to the built-in rules" : "withdrawn"}`}</span>
                  {inUse(r.version, !!r.pack) && " · In use"}
                  {waiting && ` · Starts on ${dayText(r.starts_on)}`}
                  <span className="block text-olive/75">
                    {waiting ? "" : `From ${dayText(r.starts_on)} · `}Added by {who(r.published_by)}, {formatUpdated(r.created_at)}
                    {r.restored_from ? ` · Repeats version ${r.restored_from}` : ""}
                    {r.note ? ` · ${r.note}` : ""}
                  </span>
                </p>
                {r.pack && (
                  <p>
                    <a href={exportHref(r.version)} className="inline-flex min-h-11 items-center underline underline-offset-4">
                      Download as JSON
                    </a>
                  </p>
                )}
                {r.pack && !inUse(r.version, true) && !waiting && (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Go back to version {r.version}</summary>
                    <PublishPanel request={{ pack: packId, back: r.version }} verb="Go back" today={today} />
                  </details>
                )}
              </li>
            );
          })}
          {file && (
            <li className="space-y-2 px-4 py-3" data-version="built-in">
              <p>
                <span className="font-semibold">Version {file.version}, built into the app</span>
                {x?.builtIn && " · In use"}
                <span className="block text-olive/75">Checked {dayText(file.checked)}</span>
              </p>
              <p>
                <a href={exportHref(file.version)} className="inline-flex min-h-11 items-center underline underline-offset-4">
                  Download as JSON
                </a>
              </p>
              {x && !x.builtIn && (
                <details>
                  <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Go back to version {file.version}</summary>
                  <PublishPanel request={{ pack: packId, back: file.version }} verb="Go back" today={today} />
                </details>
              )}
            </li>
          )}
        </ul>
        {scheduled.length > 0 && (
          <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4" data-testid="cancel-scheduled">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Cancel version {scheduled[0].version}, due to start on {dayText(scheduled[0].starts_on)}</summary>
            <div className="pb-4">
              <PublishPanel request={{ pack: packId, cancel: true }} verb="Cancel" today={today}>
                <p className="text-sm">What&apos;s in use now stays in use.</p>
              </PublishPanel>
            </div>
          </details>
        )}
        {x && !x.builtIn && !file && (
          <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4" data-testid="withdraw">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Withdraw these rules</summary>
            <div className="pb-4">
              <PublishPanel request={{ pack: packId, withdraw: true }} verb="Withdraw" today={today}>
                <p className="text-sm">Sites in this council go back to having no council rules. Values already on a site stay.</p>
              </PublishPanel>
            </div>
          </details>
        )}
      </Section>
    </div>
  );
}

function Updates({ x, packId, today, who }: { x: PackState; packId: string; today: string; who: (id: string | null) => string }) {
  const newer = x.check?.newer ?? [];
  const updates = x.search?.updates ?? null;
  return (
    <Section title="Check for updates" id="updates" intro="Claude searches for a newer LEP, DCP or contributions plan than these rules were read from.">
      <div data-testid="recheck" data-due={x.due} className="space-y-4">
        {newer.length > 0 ? (
          <Notice tone="error">
            <p className="font-semibold">A newer document is in force</p>
            <ul className="list-disc pl-5">
              {newer.map((n) => (
                <li key={`${n.kind}:${n.title}`}>
                  {UPDATE_LABELS[n.kind]}: {n.title}
                  {n.date ? `, ${n.date}` : ""} <SourceLink url={n.url} />
                </li>
              ))}
            </ul>
            <p>{newer.some((n) => n.kind !== "contributions") ? "This council's values show Unconfirmed on its sites" : "This council's contributions show Unconfirmed on its sites"} until the rules are updated.</p>
          </Notice>
        ) : (
          x.due && <Notice tone="info">Due for a check since {dayText(x.next!)}. No value has changed because of the date.</Notice>
        )}
        <p className="text-sm">
          {x.check && x.check.by ? `Last checked ${dayText(x.check.checkedOn)} by ${who(x.check.by)}${x.check.note ? `: ${x.check.note}` : ""}. ` : `Read from the council's documents on ${dayText(x.pack.checked)}. `}
          {x.next ? `Next check ${dayText(x.next)}.` : "No recheck date set."}
        </p>
        {updates && (
          <div className="space-y-2" data-testid="updates-found">
            <h3 className="font-semibold">What the search found, {formatUpdated(x.search!.at)}</h3>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 text-sm">
              {updates.map((u, i) => (
                <li key={i} className="space-y-1 px-4 py-3" data-update={`${u.kind}:${u.state}`}>
                  <p>
                    <span className="font-semibold">{UPDATE_LABELS[u.kind]}</span>: {STATE[u.state]}
                  </p>
                  <p className="text-olive/80">{[u.title !== UPDATE_LABELS[u.kind] && u.title, u.date, u.note].filter(Boolean).join(" · ")}</p>
                  <SourceLink url={u.url} />
                </li>
              ))}
            </ul>
            <Link href={`/admin/councils/${x.search!.draftId}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
              Open the update draft
            </Link>
          </div>
        )}
        {x.search?.status === "failed" && <Notice tone="error">{x.search.error ?? "The search didn't finish. Try again."}</Notice>}
        <Recheck key={`${x.check?.checkedOn}:${x.next}:${x.search?.at}`} packId={packId} running={x.search?.status === "running"} answered={!!updates} newer={newer.length > 0} cost={`Costs ${FINDER_USUAL}, at most A$${FINDER_RESERVE_AUD}, from this month's research budget.`} available={claudeConfigured()} next={x.next} suggested={defaultRecheck(today)} tomorrow={sydneyDay(new Date(Date.parse(`${today}T02:00:00Z`) + 86_400_000))} />
      </div>
    </Section>
  );
}
