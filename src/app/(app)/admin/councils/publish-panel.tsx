"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { Preview } from "@/lib/councils/publish-run";
import type { Line, SiteImpact } from "@/lib/sites/pack-impact";
import { previewPublishAction, publishAction } from "./actions";
import { WRONG } from "./use-action";

const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** The recheck date follows the start date until someone types one. */
const yearOn = (iso: string) => (/^\d{4}-/.test(iso) ? `${Number(iso.slice(0, 4)) + 1}${iso.slice(4) === "-02-29" ? "-02-28" : iso.slice(4)}` : "");

/** Before and after for every site, then one click. Used to publish a draft, go back, withdraw and cancel. */
export function PublishPanel({ request, start, verb, today, children }: { request: Record<string, unknown>; /** A draft: also asks for the dates and a note. */ start?: boolean; /** "Publish", "Go back", "Withdraw", "Cancel". */ verb: string; today: string; children?: ReactNode }) {
  const router = useRouter();
  const [p, setP] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const [startsOn, setStartsOn] = useState(today);
  const [recheckBy, setRecheckBy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const raw = { ...request, note, ...(start ? { startsOn, recheckBy: recheckBy ?? yearOn(startsOn) } : {}) };
  const changed = <T,>(set: (v: T) => void) => (v: T) => (set(v), setP(null));
  const look = () =>
    run(async () => {
      const r = await previewPublishAction(raw).catch(() => WRONG);
      setError(r.ok ? null : r.error);
      setP(r.ok ? r : null);
    });
  const go = () =>
    run(async () => {
      const r = await publishAction(raw, p!.print).catch(() => WRONG);
      if (!r.ok) return (setError(r.error), setP(null));
      router.push(`/admin/councils/pack/${encodeURIComponent(r.packId)}`);
      router.refresh();
      setP(null);
    });
  const does = p && (p.withdrawn ? verb : `${verb === "Publish" ? "Publish" : `${verb}: publish`} version ${p.version}`);
  return (
    <div className="space-y-3" data-testid="publish-panel">
      {start && (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="block font-medium">Starts on</span>
            <input type="date" className={inputClass} value={startsOn} min={today} onChange={(e) => changed(setStartsOn)(e.target.value)} />
          </label>
          <div className="space-y-1">
            <label className="block space-y-1">
              <span className="block font-medium">Check for updates on</span>
              <input type="date" className={inputClass} value={recheckBy ?? yearOn(startsOn)} min={startsOn} onChange={(e) => changed(setRecheckBy)(e.target.value)} />
            </label>
            <button type="button" className={buttonClass.quiet} onClick={() => changed(setRecheckBy)("")}>
              No date
            </button>
          </div>
          <p className="text-olive/75 sm:col-span-2">On the check date, an Admin is asked to look for newer documents. No value changes because of the date alone.</p>
        </div>
      )}
      <label className="block space-y-1 text-sm">
        <span className="block font-medium">Note (optional)</span>
        <input className={inputClass} value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} />
      </label>
      {children}
      <button type="button" className={p ? buttonClass.secondary : buttonClass.primary} disabled={pending} onClick={look}>
        {pending && !p ? "Working it out…" : "Show what changes on each site"}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
      {p && (
        <div className="space-y-3" data-testid="impact">
          {p.problems.length > 0 && (
            <Notice tone="error">
              <p className="font-semibold">This can&apos;t be published</p>
              <ul className="list-disc pl-5">
                {p.problems.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </Notice>
          )}
          {p.warnings.length > 0 && <Notice tone="info">{p.warnings.join(" ")}</Notice>}
          {p.problems.length === 0 && (
            <>
              <Impacts sites={p.sites} startsOn={p.startsOn} />
              <button type="button" className={buttonClass.primary} disabled={pending} onClick={go} data-testid="publish">
                {pending ? "Saving…" : does}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const KIND: Record<SiteImpact["kind"], string> = { first: "Gains council rules for the first time", loses: "Loses its council rules", changed: "Changes", same: "No change", not_affected: "Not affected", cant_tell: "Can't tell" };

function Impacts({ sites, startsOn }: { sites: SiteImpact[]; startsOn: string }) {
  if (!sites.length) return <Notice tone="info">No site is in this council, so nothing changes on any site.</Notice>;
  const open = sites.filter((s) => !s.archived && s.kind !== "same");
  const same = sites.filter((s) => !s.archived && s.kind === "same");
  const archived = sites.filter((s) => s.archived);
  return (
    <div className="space-y-3">
      <p className="text-sm">
        From {dayText(startsOn)}. {open.length === 0 && "No site changes."}
      </p>
      {open.map((s) => (
        <Site key={s.siteId} s={s} />
      ))}
      {same.length > 0 && <Rest title={`No change (${same.length})`} sites={same} />}
      {archived.length > 0 && <Rest title={`Not proceeding (${archived.length})`} sites={archived} full />}
    </div>
  );
}

function Rest({ title, sites, full }: { title: string; sites: SiteImpact[]; full?: boolean }) {
  return (
    <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-4 text-sm">
      <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{title}</summary>
      <div className="space-y-3 pb-3">{full ? sites.map((s) => <Site key={s.siteId} s={s} />) : <p>{sites.map((s) => s.name).join("; ")}</p>}</div>
    </details>
  );
}

function Site({ s }: { s: SiteImpact }) {
  return (
    <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-impact={s.kind} data-site={s.siteId}>
      <h4 className="font-semibold break-words">{s.name}</h4>
      <p>{s.why ?? KIND[s.kind]}</p>
      <Lines title="As soon as it starts" lines={s.now} />
      <Lines title="Only if someone looks up again and accepts everything" lines={s.acted} />
      {s.sameTests > 0 && (
        <p className="text-olive/75">
          {s.sameTests} planning test{s.sameTests === 1 ? "" : "s"} unchanged.
        </p>
      )}
    </div>
  );
}

function Lines({ title, lines }: { title: string; lines: Line[] }) {
  if (!lines.length) return null;
  return (
    <div>
      <p className="font-medium">{title}</p>
      <dl className="divide-y divide-olive/10">
        {lines.map((l) => (
          <div key={l.what} className="grid gap-x-4 py-1.5 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
            <dt className="text-olive/80">{l.what}</dt>
            <dd className="break-words">
              {l.was} → <strong>{l.now}</strong>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
