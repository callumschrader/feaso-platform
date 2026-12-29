"use client";

import { useState } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { Missing } from "@/lib/councils/decided";
import type { SettledPlan } from "@/lib/councils/other-plans";
import type { OtherPlan } from "@/lib/rules/types";
import { closeGapAction, settlePlanAction } from "../actions";
import { useAction } from "../use-action";

/** Contributions plans the draft doesn't hold: each is uploaded, given its land, or set aside with a reason. */
export function OtherPlans({ draftId, open, kept, dropped }: { draftId: string; open: Missing[]; kept: OtherPlan[]; dropped: SettledPlan[] }) {
  const a = useAction();
  if (!open.length && !kept.length && !dropped.length) return null;
  return (
    <div className="space-y-3" data-testid="other-plans">
      {open.map((m) => (
        <Settle key={m.title} draftId={draftId} plan={{ title: m.title, land: null, suburbs: [], url: m.url }} why={m.why} />
      ))}
      {kept.map((p) => (
        <details key={p.title} className="rounded-lg border-2 border-olive/10 bg-white/50 px-4 text-sm" data-other-plan={p.title}>
          <summary className="min-h-11 cursor-pointer py-2.5">
            <span className="font-medium">{p.title}</span>: different plan, not in these rules. {p.part === undefined ? "Land in" : p.part ? "Only part of" : "All of"} {p.suburbs.join(", ")}{p.zones ? `, zoned ${p.zones.join(", ")}` : ""}
          </summary>
          <div className="pb-4">
            <Settle draftId={draftId} plan={p} />
          </div>
        </details>
      ))}
      {dropped.map((p) => (
        <p key={p.title} className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            <span className="font-medium">{p.title}</span>: no bearing on two dwellings. {p.none}
          </span>
          <button type="button" className={buttonClass.quiet} disabled={a.pending} onClick={() => a.run(() => settlePlanAction(draftId, p.title, null))}>
            Undo
          </button>
        </p>
      ))}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

function Settle({ draftId, plan, why }: { draftId: string; plan: OtherPlan; why?: string }) {
  const a = useAction();
  const [f, setF] = useState({ land: plan.land ?? "", suburbs: plan.suburbs.join(", "), zones: (plan.zones ?? []).join(", "), url: plan.url ?? "", none: "" });
  // Ticked until someone says otherwise: a site is then asked, never assumed.
  const [part, setPart] = useState(plan.part ?? true);
  const field = (k: "land" | "suburbs" | "zones" | "url" | "none", label: string, placeholder?: string) => (
    <label className="block space-y-1">
      <span className="block font-medium">{label}</span>
      <input className={inputClass} value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-4 text-sm" data-settle={plan.title}>
      {why && (
        <p>
          <strong>Needed, but not uploaded:</strong> {plan.title} <span className="text-olive/80">({why})</span> <SourceLink url={plan.url} label="Download" />
        </p>
      )}
      <p>Upload it under Documents, or say which land it&apos;s for. </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("suburbs", "Suburbs its land is in", "With commas between them")}
        {field("land", "Its land, as the plan describes it (optional)")}
        {field("zones", "Only land in these zones (optional)", "Such as E2, MU1")}
        {field("url", "Web link (optional)", "https://")}
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5" checked={part} onChange={(e) => setPart(e.target.checked)} />
        The plan covers only part of these suburbs: someone checks its map for each site
      </label>
      {!part && <p className="text-olive/80">Every site in these suburbs{f.zones.trim() ? " and zones" : ""} is taken to be under this plan, so these rules&apos; own contribution is left out.</p>}
      <button type="button" className={buttonClass.secondary} disabled={a.pending || !f.suburbs.trim()} onClick={() => a.run(() => settlePlanAction(draftId, plan.title, { suburbs: f.suburbs, part, land: f.land, zones: f.zones, url: f.url }))}>
        Save its land
      </button>
      <details>
        <summary className="min-h-11 cursor-pointer py-2.5">It has no bearing on two dwellings</summary>
        <div className="space-y-2">
          {field("none", "Why")}
          <button type="button" className={buttonClass.secondary} disabled={a.pending || f.none.trim().length < 3} onClick={() => a.run(() => settlePlanAction(draftId, plan.title, { none: f.none }))}>
            Set it aside
          </button>
        </div>
      </details>
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}

/** The current pack's gaps: each carries over unless a person says it's answered now. */
export function BaseGaps({ draftId, gaps }: { draftId: string; gaps: { text: string; closed: boolean }[] }) {
  const a = useAction();
  if (!gaps.length) return null;
  return (
    <details open className="rounded-lg border-2 border-olive/10 bg-white/50 px-4 text-sm" data-testid="base-gaps">
      <summary className="min-h-11 cursor-pointer py-2.5 font-medium">The current pack&apos;s known gaps ({gaps.filter((g) => !g.closed).length} carried over)</summary>
      <ul className="divide-y divide-olive/10 pb-2">
        {gaps.map((g) => (
          <li key={g.text} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={`min-w-0 flex-1 break-words ${g.closed ? "text-olive/60 line-through" : ""}`}>{g.text}</span>
            <button type="button" className={buttonClass.quiet} disabled={a.pending} onClick={() => a.run(() => closeGapAction(draftId, g.text, !g.closed))}>
              {g.closed ? "Still a gap" : "Answered now"}
            </button>
          </li>
        ))}
      </ul>
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </details>
  );
}
