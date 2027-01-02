"use client";

import { useState, type ReactNode } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { FloodCategory, FloodCertification, VariationCertificate } from "@/lib/pathways/types";
import type { Lodgement } from "@/lib/rules/lodgement";
import { previewApprovalAction, saveApprovalAction } from "./actions";
import { EvidenceChange, Problems, usePreviewSave } from "./preview-save";

/**
 * When the application is lodged, the council's answer to a variation
 * certificate and the flood certification (state rules recheck). Each shows
 * what's recorded, and is checked before and after before it's saved.
 */
export type ApprovalsView = {
  /** Evidence for the new Torrens lots; null where it isn't needed. */
  lots: { saved: string | null; now: string | null; evidence: { kind: string; date: string; note: string } | null; kinds: [string, string][]; max: number } | null;
  lodgement: Lodgement | null;
  certificate: VariationCertificate | null;
  flood: FloodCertification | null;
  /** Where each came from, in words. */
  sources: { lodgement: string | null; certificate: string | null; flood: string | null };
  categories: readonly (readonly [FloodCategory, string])[];
  standards: readonly { clause: string; label: string; limit: string }[];
  /** Standards the site's option needs, ticked to start with. */
  needed: readonly string[];
  max: number;
  /** In words, e.g. "1 Feb 2027", and whether that day has come. */
  from: string;
  open: boolean;
};
type Request = { key: string; value: unknown };
type Props = { siteId: string; token: string; today: string; editable: boolean };
const UNSAVED = "Save or discard your changes on this page first.";

function Row({ id, title, tag = null, saved, empty, recordKey, label, value, children, onReset, ...p }: Props & { id: string; title: string; /** A word beside the title, e.g. "Planned". */ tag?: string | null; saved: string | null; empty: ReactNode; recordKey: string; label: string; value: unknown; children: ReactNode; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const ps = usePreviewSave<Request>(p.siteId, p.token, (s, t, r) => previewApprovalAction(s, t, r), (s, t, r) => saveApprovalAction(s, t, r), () => setOpen(false));
  const guarded = (go: () => void) => (document.querySelector("[data-unsaved='true']") ? ps.setProblems([UNSAVED]) : go());
  const request = { key: recordKey, value };
  // A preview is of the form as it was: any change to it needs a new one.
  const [seen, setSeen] = useState("");
  const now = JSON.stringify(value);
  const fresh = ps.result && seen === now ? ps.result : null;
  return (
    <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-testid={id}>
      <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
        {title}
        {tag && <span className="rounded-md border-2 border-dashed border-[#7a4a0e] px-2 text-xs font-semibold text-[#7a4a0e]">{tag}</span>}
      </h3>
      <p>{saved ?? empty}</p>
      {p.editable && !open && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass.secondary} onClick={() => (onReset(), setOpen(true))}>
            {saved ? "Change" : label}
          </button>
          {saved && (
            <button type="button" className={buttonClass.quiet} disabled={ps.pending} onClick={() => guarded(() => ps.commit({ key: recordKey, value: null }))}>
              Remove
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="space-y-3">
          {children}
          {fresh && <EvidenceChange before={fresh.before} after={fresh.after} notes={fresh.notes} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} disabled={ps.pending} onClick={() => guarded(() => (setSeen(now), ps.check(request)))}>
              Check before and after
            </button>
            <button type="button" className={buttonClass.primary} disabled={ps.pending || !fresh} onClick={() => guarded(() => ps.commit(request))}>
              Save
            </button>
            <button type="button" className={buttonClass.secondary} disabled={ps.pending} onClick={() => (setOpen(false), ps.setResult(null), ps.setProblems([]))}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <Problems list={ps.problems} />
    </div>
  );
}

const day = (label: string, value: string, set: (v: string) => void, max?: string) => (
  <label className="block">
    {label}
    <input type="date" className={inputClass} value={value} max={max} onChange={(e) => set(e.target.value)} />
  </label>
);

export function Approvals({ view: v, ...p }: Props & { view: ApprovalsView }) {
  const lodged = () => ({ application: v.lodgement?.application ?? "", when: v.lodgement ? (v.lodgement.planned ? "planned" : "lodged") : "", date: v.lodgement?.date ?? "" });
  const [l, setL] = useState(lodged);
  const cert = () => ({ outcome: v.certificate?.outcome ?? "", date: v.certificate?.date ?? "", standards: [...(v.certificate?.standards ?? v.needed)], conditions: v.certificate?.conditions ?? "", feePaid: "", holder: "" });
  const [c, setC] = useState(cert);
  const flood = () => ({ by: v.flood?.by ?? "", date: v.flood?.date ?? "", answers: { ...Object.fromEntries(v.categories.map(([k]) => [k, ""])), ...v.flood?.answers } as Record<string, string> });
  const [f, setF] = useState(flood);
  const lots = () => ({ kind: v.lots?.evidence?.kind ?? "", date: v.lots?.evidence?.date ?? "", note: v.lots?.evidence?.note ?? "" });
  const [e, setE] = useState(lots);
  return (
    <div className="space-y-3" data-testid="approvals">
      {v.lots && (
        <Row {...p} id="approval-lots" title="Evidence for the new lots" recordKey="lotEvidence" label="Record evidence" saved={v.lots.saved} onReset={() => setE(lots())}
          empty="None recorded. No rule gives the new lots a figure to meet, so options that create them aren't ranked. With evidence they can be, and stay Marginal."
          value={e}>
          <div className="space-y-2">
            {v.lots.now && <p>For lots of {v.lots.now}. If the lots change, it needs recording again.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                Kind of evidence
                <select className={inputClass} value={e.kind} onChange={(x) => setE({ ...e, kind: x.target.value })}>
                  <option value="">Choose…</option>
                  {v.lots.kinds.map(([k, t]) => (
                    <option key={k} value={k}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              {day("Day of the advice or approval", e.date, (date) => setE({ ...e, date }), p.today)}
            </div>
            <label className="block">
              What it says about the lots (no names or contact details)
              <textarea className={inputClass} rows={3} maxLength={v.lots.max} value={e.note} onChange={(x) => setE({ ...e, note: x.target.value })} />
            </label>
          </div>
        </Row>
      )}
      <Row {...p} id="approval-lodgement" title={v.lodgement?.planned ? "Planned lodgement" : "Application lodged on"} tag={v.lodgement?.planned ? "Planned" : null} recordKey="lodgement" label="Add the day" saved={v.sources.lodgement} onReset={() => setL(lodged())}
        empty="Nothing lodged, so today's rules apply. An application keeps the rules of the day it was lodged."
        value={{ application: l.application, date: l.date, planned: l.when === "planned" }}>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            Application
            <select className={inputClass} value={l.application} onChange={(e) => setL({ ...l, application: e.target.value as typeof l.application })}>
              <option value="">Choose…</option>
              <option value="DA">DA</option>
              <option value="CDC">CDC</option>
            </select>
          </label>
          <label className="block">
            Lodged or planned
            <select className={inputClass} value={l.when} onChange={(e) => setL({ ...l, when: e.target.value })}>
              <option value="">Choose…</option>
              <option value="lodged">Lodged</option>
              <option value="planned">Planned: not lodged yet</option>
            </select>
          </label>
          {day(l.when === "planned" ? "Planned day (not lodged yet)" : l.when === "lodged" ? "Day it was lodged" : "Day", l.date, (date) => setL({ ...l, date }))}
        </div>
      </Row>

      <Row {...p} editable={p.editable && v.open} id="approval-certificate" title="Variation certificate (complying development)" recordKey="variationCertificate" label="Record the council's answer" saved={v.sources.certificate} onReset={() => setC(cert())}
        empty={v.open ? "None recorded. Until the council grants one, a standard it could vary counts as missed." : `The council can grant these from ${v.from}. You can record its answer here from then.`}
        value={c}>
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              The council&apos;s answer
              <select className={inputClass} value={c.outcome} onChange={(e) => setC({ ...c, outcome: e.target.value as typeof c.outcome })}>
                <option value="">Choose…</option>
                <option value="approved">Approved</option>
                <option value="deemed">Deemed approved: no decision in time</option>
                <option value="refused">Refused</option>
              </select>
            </label>
            {day(c.outcome === "deemed" ? "Day it was taken as approved" : "Day of the decision", c.date, (date) => setC({ ...c, date }), p.today)}
          </div>
          {c.outcome === "deemed" && (
            <>
              <Notice tone="info">
                <p>Deemed approval covers the variation only, not the CDC. It doesn&apos;t apply if a standard can&apos;t be varied, a limit or the maximum of {v.max} is exceeded, or the development isn&apos;t otherwise eligible.</p>
              </Notice>
              <div className="grid gap-2 sm:grid-cols-2">
                {day("Day the council's fee was paid", c.feePaid, (feePaid) => setC({ ...c, feePaid }), p.today)}
                <label className="block">
                  Who has the CDC application
                  <select className={inputClass} value={c.holder} onChange={(e) => setC({ ...c, holder: e.target.value })}>
                    <option value="">Choose…</option>
                    <option value="certifier">A private certifier (14 days)</option>
                    <option value="council">The council (20 days)</option>
                  </select>
                </label>
              </div>
            </>
          )}
          <fieldset>
            <legend className="font-medium">Standards it covers, at most {v.max}</legend>
            {v.standards.map((s) => (
              <label key={s.clause} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-5 shrink-0 accent-olive" checked={c.standards.includes(s.clause)} onChange={(e) => setC({ ...c, standards: e.target.checked ? [...c.standards, s.clause] : c.standards.filter((x) => x !== s.clause) })} />
                <span>
                  {s.label} <span className="text-olive/75">({s.limit})</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            Conditions (optional, no names or contact details)
            <textarea className={inputClass} rows={2} maxLength={500} value={c.conditions} onChange={(e) => setC({ ...c, conditions: e.target.value })} />
          </label>
        </div>
      </Row>

      <Row {...p} id="approval-flood" title="Flood certification (complying development)" recordKey="floodCertification" label="Record a certification" saved={v.sources.flood && v.flood ? `${v.sources.flood}: ${v.categories.map(([k, t]) => `${t.toLowerCase()} ${v.flood!.answers[k] === "clear" ? "no" : v.flood!.answers[k] === "affected" ? "yes" : "not stated"}`).join(", ")}` : null} onReset={() => setF(flood())}
        empty="None recorded. Needed only on a flood control lot: complying development can't be on any part the council or a hydraulic engineer hasn't certified."
        value={f}>
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Certified by
              <select className={inputClass} value={f.by} onChange={(e) => setF({ ...f, by: e.target.value as typeof f.by })}>
                <option value="">Choose…</option>
                <option value="council">The council</option>
                <option value="engineer">A professional hydraulic engineer</option>
              </select>
            </label>
            {day("Day", f.date, (date) => setF({ ...f, date }), p.today)}
          </div>
          <p className="font-medium">Is the building area in any of these?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {v.categories.map(([k, t]) => (
              <label key={k} className="block">
                {t}
                <select className={inputClass} value={f.answers[k]} onChange={(e) => setF({ ...f, answers: { ...f.answers, [k]: e.target.value } })}>
                  <option value="">Choose…</option>
                  <option value="clear">No: certified clear</option>
                  <option value="affected">Yes</option>
                  <option value="not stated">Not stated</option>
                </select>
              </label>
            ))}
          </div>
        </div>
      </Row>
    </div>
  );
}
