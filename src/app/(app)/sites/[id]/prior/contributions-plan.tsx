"use client";

import { useState } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { PlanView } from "@/lib/rules/contributions";
import { previewPlanAction, savePlanAction } from "./actions";
import { EvidenceChange, Problems, usePreviewSave } from "./evidence";

/** Which of the council's contributions plans this site is under (D5d). Shown only where the council's rules have more than one. */
export function ContributionsPlan({ siteId, token, today, view, source, editable }: { siteId: string; token: string; today: string; view: PlanView; /** Where a person's answer came from. */ source: string | null; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ plan: view.by === "person" ? (view.chosen?.key ?? "") : "", date: today });
  const ps = usePreviewSave<unknown>(siteId, token, previewPlanAction, savePlanAction, () => setOpen(false));
  const set = (patch: Partial<typeof f>) => (ps.setResult(null), setF({ ...f, ...patch }));
  const two = view.charged.areas.length > 1;
  return (
    <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-testid="contributions-plan" data-open={!!view.open}>
      <h3 className="text-base font-semibold">Which contributions plan applies?</h3>
      {view.open ? (
        <Notice tone="error">
          <p className="font-semibold">Check which plan applies</p>
          <p>{view.open.charAt(0).toUpperCase() + view.open.slice(1)}.</p>
          {two && <p>Until then the dearer one is used.</p>}
          {view.others.some((o) => o.missing && !o.ruledOut) && <p>Until then this site&apos;s contributions are unconfirmed. You can also accept it now and check later, from To resolve.</p>}
        </Notice>
      ) : (
        <p>
          <strong>{view.chosen?.label}</strong>
          <span className="text-olive/80">{view.by === "person" ? `. ${source ?? "Chosen by a person"}` : `, by suburb${view.suburb ? ` (${view.suburb})` : ""}, unconfirmed`}</span>
        </p>
      )}
      {view.charged.elsewhere && <Notice tone="info">The council&apos;s contribution isn&apos;t known: work it out from that plan and enter it in the list below. Pathway comparisons leave it out.</Notice>}
      {view.others.map((o) => (
        <p key={o.title} data-other-plan={o.title}>
          <span className="font-medium">{o.title}</span>: {o.missing ? "a plan the council's rules expect but don't hold (not uploaded)" : "different plan, not in this pack"}{o.land ? `. For ${o.land}` : o.part ? `. For only part of ${o.suburbs.join(", ")}` : ""}
          {o.ruledOut ? `. Only land zoned ${o.zones!.join(", ")}, so not this site` : ""}. <SourceLink url={o.url} />
        </p>
      ))}
      {editable && !open && (
        <button type="button" className={view.open ? buttonClass.primary : buttonClass.secondary} onClick={() => setOpen(true)}>
          {view.by === "person" ? "Change the plan" : "Choose the plan"}
        </button>
      )}
      {editable && open && (
        <div className="space-y-3" data-testid="plan-form">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Plan that applies
              <select className={inputClass} value={f.plan} onChange={(e) => set({ plan: e.target.value })}>
                <option value="">Choose…</option>
                {view.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Day checked, on the plan&apos;s map or with the council
              <input type="date" className={inputClass} value={f.date} max={today} onChange={(e) => set({ date: e.target.value })} />
            </label>
          </div>
          <Problems list={ps.problems} />
          {ps.result && <EvidenceChange before={ps.result.before} after={ps.result.after} notes={ps.result.notes} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} onClick={() => ps.check(f)} disabled={ps.pending || !f.plan}>
              Check before and after
            </button>
            <button type="button" className={buttonClass.primary} onClick={() => ps.commit(f)} disabled={ps.pending || !ps.result}>
              Save
            </button>
            <button type="button" className={buttonClass.secondary} onClick={() => (setOpen(false), ps.setResult(null), ps.setProblems([]))} disabled={ps.pending}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
