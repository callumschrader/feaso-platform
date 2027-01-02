"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { AdoptFigures, AdoptionView, AdoptPreview } from "@/lib/sites/adopt";
import { money, pct } from "@/lib/sites/format";
import { REASON_MAX } from "@/lib/sites/gates";
import { adoptPathwayAction, undoPathwayAction } from "./actions";

/**
 * The pathway recommendation with one-click Adopt and Undo (pathway engine
 * P4). The same box appears on the overview, on the Pathway step and inside
 * the Max FSR row, from one evaluation made on the server. Nothing on the
 * site changes until someone adopts; the server runs the tests again first.
 */
type Ctx = { view: AdoptionView | null; siteId: string; token: string };
const AdoptionContext = createContext<Ctx | null>(null);

export function AdoptionProvider({ children, ...value }: Ctx & { children: ReactNode }) {
  return <AdoptionContext.Provider value={value}>{children}</AdoptionContext.Provider>;
}

/** The recommendation on this page; null when there's nothing to show. */
export const useAdoption = (): AdoptionView | null => useContext(AdoptionContext)?.view ?? null;

const UNSAVED = "Save or discard your changes first. Adopting works from what's saved.";
const UNREACHABLE = "Couldn't reach the server, so nothing changed. Check your connection and try again.";

const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" }) : null);

export function PathwayRecommendation() {
  const ctx = useContext(AdoptionContext);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [reason, setReason] = useState("");
  const [useAssumed, setUseAssumed] = useState(false);
  const [mayRefuse, setMayRefuse] = useState(false);
  if (!ctx?.view) return null;
  const { siteId, token } = ctx;
  const { best, unlocks, recommended, close, changed, adopted, editable, previews } = ctx.view;

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (document.querySelector("[data-unsaved='true']")) return setProblem(UNSAVED);
    setProblem(null);
    startTransition(async () => {
      try {
        const r = await action();
        if (!r.ok) return setProblem(r.error);
        setOther("");
        setReason("");
        setUseAssumed(false);
        setMayRefuse(false);
        router.refresh();
      } catch {
        setProblem(UNREACHABLE);
      }
    });
  };

  const top = previews.find((p) => p.key === recommended) ?? null;
  // The adopted option again only when something about it has changed.
  const canAdoptTop = top && (adopted?.key !== top.key || !!adopted.drift);
  const others = previews.filter((p) => p.key !== recommended && (p.key !== adopted?.key || !!adopted.drift));
  const chosen = others.find((p) => p.key === other) ?? null;
  const noReason = !!chosen && close.includes(chosen.key);

  return (
    <div className="space-y-2 rounded-lg bg-tan/15 px-3 py-2 text-sm text-olive" data-testid="pathway-recommendation" data-adopted={adopted?.key}>
      {adopted && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="font-semibold" data-testid="pathway-adopted">
            Adopted: {adopted.label}
            <span className="font-normal">
              {adopted.by && ` by ${adopted.by}`}
              {dayOf(adopted.at) && `, ${dayOf(adopted.at)}`}
              {adopted.reason && `. Reason: ${adopted.reason}`}
            </span>
          </p>
          {editable && (
            <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => run(() => undoPathwayAction(siteId, token))} data-testid="pathway-undo">
              Undo
            </button>
          )}
        </div>
      )}
      {adopted?.drift && <p className="font-medium text-[#8f3a25]">{adopted.drift}.</p>}
      {best && (!adopted || adopted.key !== recommended) && (
        <p className="font-semibold" data-testid="pathway-best">
          {best}
        </p>
      )}
      {changed && (!adopted || adopted.key !== recommended) && (
        <p data-testid="pathway-changed">
          {/* The adopted pathway's warning above says why already. */}
          {!adopted?.drift && `${changed.text} (${dayOf(changed.at)}). `}
          {changed.rlv && `${changed.rlv}.`}
        </p>
      )}
      {unlocks.map((u) => (
        <p key={u}>{u}</p>
      ))}
      {canAdoptTop && (
        <div className="space-y-2">
          <Figures p={top} />
          {!chosen && <PricePick p={top} on={useAssumed} set={setUseAssumed} />}
          <button type="button" className={buttonClass.primary} disabled={pending} onClick={() => run(() => adoptPathwayAction(siteId, token, top.key, null, !chosen && useAssumed && !!top.assumed))} data-testid="pathway-adopt">
            {pending ? "Saving…" : `Adopt ${top.label}`}
          </button>
        </div>
      )}
      {others.length > 0 && (
        <details data-testid="pathway-other">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline-offset-4 hover:underline">Adopt another option…</summary>
          <div className="space-y-2 pb-1">
            <label className="block space-y-1">
              <span>Option</span>
              <select className={inputClass} value={other} onChange={(e) => {
                  setOther(e.target.value);
                  setUseAssumed(false);
                  setMayRefuse(false);
                }}>
                <option value="">Choose an option</option>
                {others.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                    {p.certificate && " – needs a variation certificate"}
                    {p.lotsOpen && " – not recommended: its new lots aren't settled"}
                  </option>
                ))}
              </select>
            </label>
            {chosen?.lotsOpen && <p data-testid="lots-open">Not settled: {chosen.lotsOpen}. The verdict stays Marginal at best.</p>}
            {chosen && <Figures p={chosen} />}
            {chosen && <PricePick p={chosen} on={useAssumed} set={setUseAssumed} />}
            <label className="block space-y-1">
              <span>{noReason ? "Why this one? (optional: it's too close to call)" : "Why this one, not the recommendation?"}</span>
              <input className={inputClass} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} />
            </label>
            {chosen?.certificate && (
              <label className="flex min-h-11 items-center gap-2" data-testid="may-refuse">
                <input type="checkbox" className="size-5 accent-olive" checked={mayRefuse} onChange={(e) => setMayRefuse(e.target.checked)} />
                <span>I understand the council may refuse the variation certificate, with no appeal. The verdict stays Marginal at best until it&apos;s granted.</span>
              </label>
            )}
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={pending || !chosen || (!!chosen.certificate && !mayRefuse) || (!noReason && reason.trim().length < 3) || (noReason && reason.trim().length > 0 && reason.trim().length < 3)}
              onClick={() => chosen && run(() => adoptPathwayAction(siteId, token, chosen.key, reason.trim() || null, useAssumed && !!chosen.assumed, mayRefuse))}
            >
              {chosen ? `Adopt ${chosen.label}` : "Adopt"}
            </button>
          </div>
        </details>
      )}
      {problem && <Notice tone="error">{problem}</Notice>}
    </div>
  );
}

const ROWS: [string, (f: AdoptFigures) => string][] = [
  ["Floor area each", (f) => (f.gfa === null ? "—" : `${Math.round(f.gfa).toLocaleString("en-AU")} m²`)],
  ["Price each", (f) => money(f.price)],
  ["Profit", (f) => money(f.profit)],
  ["Margin on cost", (f) => pct(f.margin)],
  ["Verdict", (f) => f.verdict ?? "—"],
];

/** Use / Keep my price (D2): the scaled price is only ever a suggestion. */
function PricePick({ p, on, set }: { p: AdoptPreview; on: boolean; set: (on: boolean) => void }) {
  if (!p.suggestion || !p.assumed) return null;
  return (
    <fieldset data-testid="adopt-price">
      <legend className="font-medium">Sale price</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input type="radio" name={`price-${p.key}`} className="size-5 accent-olive" checked={!on} onChange={() => set(false)} />
        Keep my price ({money(p.keep.price)})
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="radio" name={`price-${p.key}`} className="size-5 accent-olive" checked={on} onChange={() => set(true)} />
        <span>
          Use {money(p.suggestion.price)}: {p.suggestion.text} (Unconfirmed)
          {p.suggestion.far && ". The floor areas are more than 25% apart, so treat it as rough"}
        </span>
      </label>
    </fieldset>
  );
}

/** Before and after: with the price kept, and at the assumed one where it differs. */
function Figures({ p }: { p: AdoptPreview }) {
  return (
    <div className="overflow-x-auto" data-testid="adopt-figures" data-option={p.key}>
      <table className="w-full max-w-2xl text-left tabular-nums">
        <thead>
          <tr className="text-xs text-olive/75">
            <th scope="col" className="py-1 pr-2 font-medium">
              If adopted
            </th>
            <th scope="col" className="py-1 pr-2 font-medium">
              Now
            </th>
            <th scope="col" className="py-1 pr-2 font-medium">
              Keep my price
            </th>
            {p.assumed && (
              <th scope="col" className="py-1 font-medium">
                At the assumed price
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, show]) => (
            <tr key={label} className="border-t border-olive/10">
              <th scope="row" className="py-1 pr-2 font-normal">
                {label}
              </th>
              <td className="py-1 pr-2">{show(p.now)}</td>
              <td className="py-1 pr-2 font-semibold">{show(p.keep)}</td>
              {p.assumed && <td className="py-1">{show(p.assumed)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pt-1 text-xs text-olive/75">Adopting writes the floor area, unconfirmed until checked. Your sale price stays unless you choose the assumed one.</p>
    </div>
  );
}
