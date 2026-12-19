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
  if (!ctx?.view) return null;
  const { siteId, token } = ctx;
  const { best, unlocks, recommended, adopted, editable, previews } = ctx.view;

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (document.querySelector("[data-unsaved='true']")) return setProblem(UNSAVED);
    setProblem(null);
    startTransition(async () => {
      try {
        const r = await action();
        if (!r.ok) return setProblem(r.error);
        setOther("");
        setReason("");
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
      {unlocks.map((u) => (
        <p key={u}>{u}</p>
      ))}
      {canAdoptTop && (
        <div className="space-y-2">
          <Figures p={top} />
          <button type="button" className={buttonClass.primary} disabled={pending} onClick={() => run(() => adoptPathwayAction(siteId, token, top.key, null))} data-testid="pathway-adopt">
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
              <select className={inputClass} value={other} onChange={(e) => setOther(e.target.value)}>
                <option value="">Choose an option that passes</option>
                {others.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {chosen && <Figures p={chosen} />}
            <label className="block space-y-1">
              <span>Why this one, not the recommendation?</span>
              <input className={inputClass} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={pending || !chosen || reason.trim().length < 3}
              onClick={() => chosen && run(() => adoptPathwayAction(siteId, token, chosen.key, reason))}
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

/** Before and after: at the scaled price (what adopting writes) and at today's. */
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
              At scaled price
            </th>
            <th scope="col" className="py-1 font-medium">
              At today&apos;s price
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, show]) => (
            <tr key={label} className="border-t border-olive/10">
              <th scope="row" className="py-1 pr-2 font-normal">
                {label}
              </th>
              <td className="py-1 pr-2">{show(p.now)}</td>
              <td className="py-1 pr-2 font-semibold">{show(p.scaled)}</td>
              <td className="py-1">{show(p.today)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pt-1 text-xs text-olive/75">Adopting writes the floor area and the scaled price, both unconfirmed until checked.</p>
    </div>
  );
}
