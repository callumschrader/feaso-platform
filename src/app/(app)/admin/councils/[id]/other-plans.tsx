"use client";

import { useState } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { PlanLine } from "@/lib/councils/plans";
import type { Contribution, OtherPlan } from "@/lib/rules/types";
import { levyText } from "@/lib/rules/value";
import { closeGapAction, settlePlanAction } from "../actions";
import { useAction } from "../use-action";

const ROLE: Record<PlanLine["role"], string> = { used: "Used in these rules", not_applicable: "Not applicable to two dwellings", other: "Different plan, not in these rules" };
const landText = (p: { part?: boolean; suburbs: string[]; zones?: string[] }) => `${p.part === undefined ? "Land in" : p.part ? "Only part of" : "All of"} ${p.suburbs.join(", ")}${p.zones?.length ? `, zoned ${p.zones.join(", ")}` : ""}`;

/** Every contributions plan and what it is to two dwellings: the app decides, with the plan's own words, and a person changes it only where it's wrong. */
export function ContributionsPlans({ draftId, plans, charges, carried }: { draftId: string; plans: PlanLine[]; /** What the pack will charge. */ charges: Contribution[]; /** In the current pack, and not in this draft. */ carried: OtherPlan[] }) {
  if (!plans.length && !carried.length) return null;
  const lines = [...plans, ...carried.map((c): PlanLine => ({ documentId: null, title: c.title, role: "other", by: "person", why: "From the current pack.", evidence: [], missing: true, land: c.land, suburbs: c.suburbs, ...(c.part === undefined ? {} : { part: c.part }), ...(c.zones ? { zones: c.zones } : {}), url: c.url }))];
  return (
    <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-testid="contributions-plans">
      <h3 className="text-base font-semibold">What is each contributions plan for?</h3>
      <ul className="divide-y divide-olive/10">
        {lines.map((p) => (
          <Plan key={`${p.documentId ?? ""}${p.title}`} draftId={draftId} plan={p} undo={p.by === "person" && !carried.some((c) => c.title === p.title)} />
        ))}
      </ul>
      {charges.length > 0 && (
        <div data-testid="charges">
          <h4 className="font-semibold">What these rules will charge</h4>
          <ul className="divide-y divide-olive/10">
            {charges.map((c) => (
              <li key={c.id} className="space-y-1 py-2">
                <p>
                  <span className="font-medium">{c.label}</span>: {c.percentOfCost ? levyText(c.percentOfCost) : `$${(c.perAdditionalDwelling ?? 0).toLocaleString("en-AU")} for the additional dwelling`} <span className="text-olive/75">({c.status === "Confirmed" ? "Confirmed" : "Unconfirmed"})</span>
                </p>
                <p className="break-words text-olive/75">{c.note}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Plan({ draftId, plan: p, undo }: { draftId: string; plan: PlanLine; undo: boolean }) {
  const a = useAction();
  return (
    <li className="space-y-1 py-3" data-plan={p.title} data-role={p.role} data-missing={p.missing}>
      <p className="font-medium break-words">{p.title}</p>
      <p>
        <strong>{ROLE[p.role]}</strong>
        {p.missing && " · not uploaded"} <span className="text-olive/75">{p.by === "person" ? "Set by a person" : "Decided by the app"}</span>
      </p>
      <p className="break-words">{p.why}</p>
      {p.role === "other" && <p>{p.suburbs.length ? landText(p) : "Its suburbs aren't known, so no site is asked about it."}</p>}
      {p.evidence.map((e, i) => (
        <p key={i} className="break-words text-olive/80">
          {e.text}
          {e.document && ` · ${e.document}${e.page ? `, page ${e.page}` : ""}`}
        </p>
      ))}
      <SourceLink url={p.missing ? p.url : null} label="Where it was found" />
      <details>
        <summary className="min-h-11 cursor-pointer py-2.5">Change this</summary>
        <div className="space-y-3">
          {undo && (
            <button type="button" className={buttonClass.secondary} disabled={a.pending} onClick={() => a.run(() => settlePlanAction(draftId, p.title, null, p.documentId))}>
              Back to the app&apos;s answer
            </button>
          )}
          {p.documentId && p.role !== "used" && (
            <button type="button" className={buttonClass.secondary} disabled={a.pending} onClick={() => a.run(() => settlePlanAction(draftId, p.title, { use: true }, p.documentId))}>
              Use this plan in these rules
            </button>
          )}
          {a.error && <Notice tone="error">{a.error}</Notice>}
          {p.missing && <p>To use it in these rules, upload it under Documents.</p>}
          <Settle key={JSON.stringify(p)} draftId={draftId} plan={p} />
        </div>
      </details>
    </li>
  );
}

function Settle({ draftId, plan }: { draftId: string; plan: PlanLine }) {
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
      <p className="font-medium">A different plan, for land these rules don&apos;t cover</p>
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
      <button type="button" className={buttonClass.secondary} disabled={a.pending || !f.suburbs.trim()} onClick={() => a.run(() => settlePlanAction(draftId, plan.title, { suburbs: f.suburbs, part, land: f.land, zones: f.zones, url: f.url }, plan.documentId))}>
        Save its land
      </button>
      {!(plan.role === "not_applicable" && plan.by === "person") && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5">Not applicable to two dwellings</summary>
          <div className="space-y-2">
            {field("none", "Why")}
            <button type="button" className={buttonClass.secondary} disabled={a.pending || f.none.trim().length < 3} onClick={() => a.run(() => settlePlanAction(draftId, plan.title, { none: f.none }, plan.documentId))}>
              Leave it out
            </button>
          </div>
        </details>
      )}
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
