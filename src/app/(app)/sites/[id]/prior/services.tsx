"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import { SERVICES_ITEM, type Prefill } from "@/lib/sites/default-allowances";
import type { PoleReading } from "@/lib/sites/services";
import { bydaDoneAction, previewPoleAction, savePoleAction } from "./actions";
import { EvidenceChange, Problems, usePreviewSave } from "./evidence";

/** Marks the checklist's Before You Dig item done, once every file read has been reviewed (D4). */
export function BydaDone({ siteId, token, open }: { siteId: string; token: string; open: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={buttonClass.secondary}
        disabled={pending || open > 0}
        onClick={() =>
          start(async () => {
            const r = await bydaDoneAction(siteId, token).catch(() => ({ ok: false as const, error: "Something went wrong. Try again." }));
            setError(r.ok ? null : r.error);
            if (r.ok) router.refresh();
          })
        }
      >
        {pending ? "Saving…" : "Tick off Before You Dig on the checklist"}
      </button>
      <span>{open ? `${open} BYDA file${open === 1 ? "" : "s"} to review first.` : "Do this once every asset owner's file is uploaded."}</span>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

/** Yes, No or Not known for the council's pole check. The plans only suggest: a person answers. */
export function PoleForm({ siteId, token, today, reading, allowed, prefill }: { siteId: string; token: string; today: string; reading: PoleReading | null; allowed: boolean; prefill: Prefill | null }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ answer: reading?.suggest ?? "", date: today, cost: prefill?.cost ? String(prefill.cost) : "", months: prefill?.months ? String(prefill.months) : "", phase: prefill?.phase ?? "approval" });
  const ps = usePreviewSave<unknown>(siteId, token, previewPoleAction, savePoleAction, () => setOpen(false));
  const set = (patch: Partial<typeof f>) => (ps.setResult(null), setF({ ...f, ...patch }));
  const request = { answer: f.answer, date: f.date, ...(f.answer === "yes" && !allowed ? { cost: f.cost, months: f.months, phase: f.phase } : {}) };
  const from = reading && <p className="text-olive/80">From the BYDA plans: {reading.text}.</p>;
  if (!open)
    return (
      <div className="space-y-2">
        {from}
        <button type="button" className={buttonClass.secondary} onClick={() => setOpen(true)}>
          Record the answer
        </button>
      </div>
    );
  return (
    <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-3" data-testid="pole-form">
      {from}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          Is there one?
          <select className={inputClass} value={f.answer} onChange={(e) => set({ answer: e.target.value })}>
            <option value="">Choose…</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
            <option value="unknown">Not known</option>
          </select>
        </label>
        <label className="block">
          Day checked
          <input type="date" className={inputClass} value={f.date} max={today} onChange={(e) => set({ date: e.target.value })} />
        </label>
      </div>
      {f.answer === "yes" &&
        (allowed ? (
          <p>Its allowance is already on &ldquo;{SERVICES_ITEM}&rdquo;. Change the figures there.</p>
        ) : (
          <>
            <p>Allow for putting the overhead feed underground. It&apos;s added to &ldquo;{SERVICES_ITEM}&rdquo;. Without figures the check stays open.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="block">
                Cost ex GST
                <input className={inputClass} inputMode="numeric" value={f.cost} onChange={(e) => set({ cost: e.target.value })} />
              </label>
              <label className="block">
                Months
                <input className={inputClass} inputMode="numeric" value={f.months} onChange={(e) => set({ months: e.target.value })} />
              </label>
              <label className="block">
                Phase
                <select className={inputClass} value={f.phase} onChange={(e) => set({ phase: e.target.value === "construction" ? "construction" : "approval" })}>
                  {RISK_PHASES.map((p) => (
                    <option key={p} value={p}>
                      {PHASE_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {prefill && <p className="text-olive/80">Pre-filled from the default allowance: {prefill.from}.</p>}
          </>
        ))}
      <Problems list={ps.problems} />
      {ps.result && <EvidenceChange before={ps.result.before} after={ps.result.after} notes={ps.result.notes} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.secondary} onClick={() => ps.check(request)} disabled={ps.pending || !f.answer}>
          Check before and after
        </button>
        <button type="button" className={buttonClass.primary} onClick={() => ps.commit(request)} disabled={ps.pending || !ps.result}>
          Save
        </button>
        <button type="button" className={buttonClass.secondary} onClick={() => (setOpen(false), ps.setResult(null), ps.setProblems([]))} disabled={ps.pending}>
          Cancel
        </button>
      </div>
    </div>
  );
}
