import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, Notice } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { pagesLeft, readPages, readyLine, type Change } from "@/lib/councils/draft";
import { serverFetch } from "@/lib/planning/server-fetch";
import { draftDocument, keepPlanFacts, loadDraft, type LoadedDraft } from "@/lib/councils/draft-run";
import { batchesOf } from "@/lib/councils/read-plan";
import { FINDER_RESERVE_AUD, FINDER_USUAL, NEED_LABELS, NEEDS, type FinderResult } from "@/lib/councils/finder";
import { missingTypes } from "@/lib/councils/decided";
import { pagesText } from "@/lib/documents/files";
import { claudeConfigured } from "@/lib/research/client.server";
import { formatUpdated } from "@/lib/sites/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../../admin-nav";
import { CouncilDocuments, DecidedPages, UploadDocuments, type DocumentView } from "./documents";
import { DeleteDraft, Poll, Search, Setup } from "./setup";
import { Review } from "./review";
import { Areas } from "./areas";
import { BaseGaps } from "./other-plans";
import { PublishPanel } from "../publish-panel";
import { sydneyDay } from "@/lib/rules/label";
import { Fold, FoldAll } from "./fold";
import { ReadAll } from "./read-all";

export const metadata: Metadata = { title: "Council draft · Admin · JACulator" };
/** Reading and searching carry on after the response. */
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

export default function CouncilDraftPage({ params }: Props) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-sm font-medium tracking-widest text-tan uppercase">Admin</p>
        <AdminNav current="councils" />
        <Link href="/admin/councils" className={`${buttonClass.quiet} -ml-3`}>
          ‹ All councils
        </Link>
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading the draft…</p>}>
        <Draft params={params} />
      </Suspense>
    </div>
  );
}

async function Draft({ params }: Props) {
  const me = await requireAdmin();
  const { id } = await params;
  const [db, actor] = [await createSupabaseServerClient(), { userId: me.id, orgId: me.membership.orgId, role: me.membership.role }];
  // Free, and only the first time a contributions plan is seen: what it says about itself.
  await keepPlanFacts(db, actor, id, serverFetch);
  const l = await loadDraft(db, actor, id);
  if (!l) return <Notice tone="error">This draft isn&apos;t here. It may have been deleted.</Notice>;
  const { draft, worked: w } = l;
  if (draft.status !== "open") return <PublishedDraft l={l} />;
  const isNew = !draft.base_pack_id;
  const available = claudeConfigured();
  const busy = l.reads.some((r) => r.status === "running") || l.searches.some((s) => s.status === "running");
  const stored = l.documents.filter((d) => d.status === "stored");
  const documents = l.documents.map((d) => documentView(l, d));
  const pagesIn = (mode: "chosen" | "every") => batchesOf(stored.map(draftDocument), l.input.reads, mode).reduce((n, b) => n + b.pages.length, 0);
  const finder = l.searches.find((s) => s.result)?.result ?? null;
  const missing = isNew ? missingTypes(stored, finder) : [];
  const ids = ["setup", ...(isNew ? ["find"] : []), "documents", "areas", "review", ...(w.changes && w.pack ? ["changes"] : []), "ready"];
  const n = (id: string) => ids.indexOf(id) + 1;
  return (
    <div className="space-y-10">
      <Poll on={busy} />
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold break-words">{draft.council}</h1>
        <p className="text-olive/80">
          {isNew ? "New council" : `Update of version ${draft.base_version}`} · Zone {draft.zone} · {draft.lep ?? "LEP not known yet"}
        </p>
        <p className="font-medium" data-testid="draft-line">
          {readyLine(w)}
        </p>
      </header>
      {!isNew && !l.base && <Notice tone="error">The pack this draft updates can&apos;t be found, so nothing can be compared.</Notice>}
      {l.baseMoved && <Notice tone="info">The current pack is now version {l.baseMoved}. This draft is compared with that version.</Notice>}

      <FoldAll draftId={draft.id} ids={ids} />

      <Fold draftId={draft.id} title={`${n("setup")}. Council`} id="setup" intro="Look up an address in the council (free): the NSW planning maps give the LEP's exact name and the area labels, which the finished rules are matched on.">
        <Setup draftId={draft.id} areas={l.decided.areas} addresses={draft.test_addresses} />
      </Fold>

      {isNew && (
        <Fold draftId={draft.id} title={`${n("find")}. Find the documents`} id="find" intro="Claude searches the web for the documents to download. It only makes a checklist: no rule comes from it.">
          <Search draftId={draft.id} council={draft.council} running={l.searches[0]?.status === "running"} busy={busy} again={l.searches.some((s) => s.result)} error={l.searches[0]?.status === "failed" ? l.searches[0].error : null} cost={`Costs ${FINDER_USUAL}, at most A$${FINDER_RESERVE_AUD}, from this month's research budget.`} available={available} />
          <Checklist search={l.searches.find((s) => s.result) ?? null} />
        </Fold>
      )}

      <Fold draftId={draft.id} title={`${n("documents")}. Documents`} id="documents" intro="Drop everything in, then read it all at once. The app chooses the pages and shows one total cost before Claude reads anything.">
        <UploadDocuments draftId={draft.id} />
        <CouncilDocuments draftId={draft.id} documents={documents} busy={busy} />
        {stored.length > 0 && missing.length > 0 && (
          <div data-testid="missing-types">
            <Notice tone="info">
              <p className="font-semibold">Not uploaded yet</p>
              <ul>
                {missing.map((m) => (
                  <li key={m.title}>
                    {m.title} <SourceLink url={m.url} label="Download" />
                  </li>
                ))}
              </ul>
            </Notice>
          </div>
        )}
        {stored.length > 0 && <ReadAll draftId={draft.id} progress={l.progress} chosen={pagesIn("chosen")} every={pagesIn("every")} busy={busy} available={available} />}
        <DecidedPages draftId={draft.id} documents={documents} busy={busy} available={available} />
      </Fold>

      <Fold draftId={draft.id} title={`${n("areas")}. Areas`} id="areas" intro="Worked out from the documents and the planning maps. Correct an answer only if it's wrong.">
        <Areas draftId={draft.id} isUpdate={!isNew} decided={l.decided} others={w.others} charges={w.pack?.contributions.filter((c) => c.id !== "hpc") ?? []} plans={stored.filter((d) => d.type === "contributions").map((d) => ({ id: d.id, title: d.title }))} />
      </Fold>

      <Fold draftId={draft.id} title={`${n("review")}. Review`} id="review" intro="Only what the checks couldn't settle is listed. Whatever you accept, edit or dismiss is published as Confirmed, with your name and the date.">
        {w.pack ? <Review key={draft.id} draftId={draft.id} items={w.items} documents={l.documents.filter((d) => d.status === "stored").map((d) => ({ id: d.id, title: d.title }))} /> : <Notice tone="info">Nothing to review yet: read a document first.</Notice>}
      </Fold>

      {w.changes && w.pack && (
        <Fold draftId={draft.id} title={`${n("changes")}. Against the current pack`} id="changes" intro={`${w.unchanged} rule${w.unchanged === 1 ? "" : "s"} read the same as the current pack.`}>
          <Changes changes={w.changes} />
          <BaseGaps draftId={draft.id} gaps={w.baseGaps} />
          {w.carried.length > 0 && (
            <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4" data-testid="carried">
              <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Carried over unchanged ({w.carried.length})</summary>
              <p className="text-sm text-olive/80">Nothing on their topic has been read, so they stay as they are in the current pack, with the status they have now.</p>
              <ul className="list-disc py-3 pl-5 text-sm">
                {w.carried.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </details>
          )}
        </Fold>
      )}

      <Fold draftId={draft.id} title={`${n("ready")}. Ready to publish`} id="ready">
        <Ready l={l} left={documents.filter((d) => d.left).map((d) => `${d.title}: pages ${d.left}`)} />
      </Fold>

      <DeleteDraft draftId={draft.id} council={draft.council} />
    </div>
  );
}

/** The record of the version it became: nothing on it can be changed. */
function PublishedDraft({ l }: { l: LoadedDraft }) {
  const id = l.draft.base_pack_id ?? l.worked.pack?.id ?? "";
  return (
    <div className="space-y-6" data-testid="published-draft">
      <h1 className="text-3xl font-semibold break-words">{l.draft.council}</h1>
      <Notice tone="success">
        <strong>Published as version {l.draft.published_version}.</strong> This draft is kept as its record, so it can&apos;t be changed. To change the rules, start an update.
      </Notice>
      <Link href={`/admin/councils/pack/${encodeURIComponent(id)}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
        See the rules and their versions
      </Link>
      <div className="text-sm">
        <h2 className="text-lg font-semibold">Read from</h2>
        <ul className="list-disc pl-5">
          {l.documents.map((d) => (
            <li key={d.id}>
              {d.title}
              {d.version_label ? `, ${d.version_label}` : ""}: pages {readPages(l.reads, d.id) || "none"} <SourceLink url={d.url} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function documentView(l: LoadedDraft, d: LoadedDraft["documents"][number]): DocumentView {
  const doc = draftDocument(d);
  const topics = new Map((doc.parts?.topics ?? []).map((t) => [t.label, pagesText(t.pages)]));
  return {
    id: d.id, type: d.type, title: d.title, version: d.version_label, url: d.url, pages: d.page_count ?? 0, uploaded: formatUpdated(d.created_at),
    scanned: pagesText(d.scanned_pages),
    topics: [...topics].map(([label, pages]) => ({ label, pages })),
    fromName: d.found?.from === "name",
    by: d.found?.by?.text ?? null,
    chosen: d.found?.chosen ? pagesText(d.found.chosen) : null,
    reads: l.reads.filter((r) => r.document_id === d.id).map((r) => ({ id: r.id, pages: pagesText(r.pages), status: r.status, error: r.error, issues: [...(r.issues ?? []), ...(r.output?.unreadable.length ? [`Couldn't be read: page ${pagesText(r.output.unreadable)}`] : [])], at: formatUpdated(r.created_at) })),
    readPages: readPages(l.reads, d.id),
    left: pagesText(pagesLeft(doc, l.reads)),
  };
}

function Checklist({ search }: { search: { result: FinderResult | null; issues: string[]; created_at: string } | null }) {
  if (!search?.result) return null;
  const r = search.result;
  return (
    <div className="space-y-3" data-testid="checklist">
      {r.replacing.length > 0 && (
        <Notice tone="error">
          <p className="font-semibold">Being replaced</p>
          <ul className="space-y-1">
            {r.replacing.map((x, i) => (
              <li key={i}>
                {[x.what, x.status, x.date].filter(Boolean).join(" · ")} <SourceLink url={x.sourceUrl} />
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
        {NEEDS.map((n) => {
          const found = r.documents.filter((d) => d.need === n);
          return (
            <li key={n} className="space-y-2 px-4 py-3 text-sm" data-need={n}>
              <p className="font-semibold">{NEED_LABELS[n]}</p>
              {found.length === 0 && <p>Not found. Look on the council&apos;s website.</p>}
              {found.map((d, i) => (
                <div key={i} className="space-y-1">
                  <p>
                    {d.title}
                    {d.sections && <span className="block text-olive/80">Look for: {d.sections}</span>}
                    <span className="block text-olive/75">{[d.date ?? "Date not given", d.note].filter(Boolean).join(" · ")}</span>
                  </p>
                  <span className="flex flex-wrap gap-2">
                    <SourceLink url={d.url} label={n === "lep" ? "NSW Legislation" : "Document"} />
                    {d.sourceUrl !== d.url && <SourceLink url={d.sourceUrl} label="Source" />}
                  </span>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-olive/75">
        Searched {formatUpdated(search.created_at)}. Check each document is the one in force before you download it.
        {search.issues.length > 0 && ` Left out: ${search.issues.join("; ")}.`}
      </p>
    </div>
  );
}

const KINDS: Record<Change["kind"], string> = { changed: "Changed", added: "Added", removed: "Removed", kept: "Kept, not found in what was read", open: "Waiting for you" };

function Changes({ changes }: { changes: Change[] }) {
  if (!changes.length) return <Notice tone="success">Nothing read so far differs from the current pack.</Notice>;
  return (
    <div className="space-y-4" data-testid="changes">
      {(Object.keys(KINDS) as Change["kind"][]).map((k) => {
        const rows = changes.filter((c) => c.kind === k);
        if (!rows.length) return null;
        return (
          <div key={k} className="space-y-1" data-change={k}>
            <h3 className="font-semibold">
              {KINDS[k]} ({rows.length})
            </h3>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 text-sm">
              {rows.map((c, i) => (
                <li key={i} className="px-4 py-2">
                  <span className="font-medium">{c.what}</span>
                  <span className="block break-words">{k === "changed" ? `${c.was} → ${c.now}` : c.now || c.was}</span>
                  {c.remark && <span className="block text-olive/75">{c.remark}</span>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Ready({ l, left }: { l: LoadedDraft; left: string[] }) {
  const { counts: c, problems, notes, ready } = l.worked;
  const replacing = l.searches.find((s) => s.result)?.result?.replacing ?? [];
  const rows: [string, number][] = [
    ["Confirmed by the checks", c.byChecks],
    ["Confirmed by a person's review", c.byYou],
    ["Left out", c.leftOut],
    ["Exceptions open: a site is tested on it or charged by it", c.openTested],
    ["Exceptions open: information only", c.openInfo],
    ...(l.base ? ([["In the current pack but not found: keep or remove", c.baseOpen]] as [string, number][]) : []),
  ];
  return (
    <div className="space-y-3" data-testid="ready" data-ready={ready}>
      <Notice tone={ready ? "success" : "info"}>
        <strong>{ready ? "Ready to publish." : "Not ready to publish yet."}</strong> {readyLine(l.worked)}
      </Notice>
      <dl className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 text-sm">
        {rows.map(([label, n]) => (
          <div key={label} className="flex justify-between gap-4 px-4 py-2">
            <dt>{label}</dt>
            <dd className="font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {replacing.length > 0 && (
        <div data-testid="replacing">
          <Notice tone="error">
            <p className="font-semibold">Being replaced: check before publishing</p>
            <ul className="list-disc pl-5">
              {replacing.map((r, i) => (
                <li key={i}>{[r.what, r.status, r.date].filter(Boolean).join(" · ")}</li>
              ))}
            </ul>
            <p>This is kept with the draft&apos;s rules as a gap.</p>
          </Notice>
        </div>
      )}
      {problems.length > 0 && (
        <div className="text-sm" data-testid="problems">
          <p className="font-semibold">Still to do before it can be published</p>
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {notes.length > 0 && (
        <div className="text-sm" data-testid="notes">
          <p className="font-semibold">For information (doesn&apos;t stop publishing)</p>
          <ul className="list-disc pl-5">
            {notes.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {ready && (
        <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-4">
          <h3 className="text-lg font-semibold">Before and after, then publish</h3>
          <p className="text-sm">Sites use the new rules from the start date. Values already on a site change only when someone looks up planning again and accepts them.</p>
          <PublishPanel request={{ draft: l.draft.id }} verb="Publish" start today={sydneyDay(new Date())} />
        </div>
      )}
      {left.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Chosen pages not read (doesn&apos;t stop publishing)</p>
          <ul className="list-disc pl-5">
            {left.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
