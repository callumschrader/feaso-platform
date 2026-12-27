"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { verdictLabel } from "@/components/feaso/bits";
import { SourceLink } from "@/components/source-link";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import type { Prefill } from "@/lib/sites/default-allowances";
import { patternStats } from "@/lib/pathways/street-pattern";
import type { EvidenceFigures, EvidencePreview } from "@/lib/sites/evidence-run";
import { money, pct } from "@/lib/sites/format";
import { FLOOD_ANSWERS, HAZARD_HINT, HAZARDS, type FloodLine, type ProposedLots, type StreetLots, type StreetRow } from "@/lib/sites/site-evidence";
import {
  previewFloodMapAction,
  previewProposedLotsAction,
  previewStreetLotsAction,
  removeEvidenceAction,
  saveFloodMapAction,
  saveProposedLotsAction,
  saveStreetLotsAction,
  surveyStreetAction,
} from "./actions";

type Failed = { ok: false; error: string; errors?: string[] };
const problemsOf = (r: Failed) => r.errors ?? [r.error];
const n = (v: number | null | undefined, dp = 2) => (typeof v === "number" ? v.toLocaleString("en-AU", { maximumFractionDigits: dp }) : "—");
const numOrNull = (s: string): number | null => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));

export function Problems({ list }: { list: string[] }) {
  return list.length ? (
    <Notice tone="error">
      <ul>
        {list.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </Notice>
  ) : null;
}

/** Before and after: the site's figures, then the lot-pattern tests of each option. */
export function EvidenceChange({ before, after, notes = [] }: { before: EvidenceFigures; after: EvidenceFigures; notes?: string[] }) {
  const verdict = (f: EvidenceFigures) => (f.incomplete ? "Incomplete" : verdictLabel(f.verdict));
  const rows: [string, string, string][] = [
    ["Verdict", verdict(before), verdict(after)],
    ["Margin on cost", pct(before.marginOnCost), pct(after.marginOnCost)],
    ["Max offer", money(before.maxOffer), money(after.maxOffer)],
    ["Recommended pathway", before.pathway ?? "None", after.pathway ?? "None"],
    ...after.pattern.map((a, i): [string, string, string] => {
      const b = before.pattern.find((x) => x.option === a.option && x.test.split(" (")[0] === a.test.split(" (")[0]) ?? before.pattern[i];
      const line = (x: typeof a | undefined) => (x ? `${x.detail}, ${x.result === "pass" ? "passes" : x.result === "unconfirmed" ? "Unconfirmed" : x.result}` : "—");
      return [`${a.option}: ${a.test.split(" (")[0]}`, line(b), line(a)];
    }),
  ];
  return (
    <div className="space-y-2">
      <dl className="divide-y divide-olive/10" data-testid="evidence-change">
        {rows.map(([label, was, now]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm" data-changed={was !== now}>
            <dt>{label}</dt>
            <dd className="tabular-nums">
              {was === now ? (
                <>{now} (no change)</>
              ) : (
                <>
                  {was} → <strong>{now}</strong>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {notes.map((x) => (
        <p key={x} className="text-sm">
          {x}
        </p>
      ))}
    </div>
  );
}

/** Preview, then save: the pattern every form here follows. */
export function usePreviewSave<T>(siteId: string, token: string, preview: (s: string, t: string, r: T) => Promise<EvidencePreview | Failed>, save: (s: string, t: string, r: T) => Promise<{ ok: true } | Failed>, done: () => void) {
  const router = useRouter();
  const [result, setResult] = useState<EvidencePreview | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const check = (request: T) =>
    start(async () => {
      const r = await preview(siteId, token, request).catch((): Failed => ({ ok: false, error: "Something went wrong. Try again." }));
      setResult(r.ok ? r : null);
      setProblems(r.ok ? [] : problemsOf(r));
    });
  const commit = (request: T) =>
    start(async () => {
      const r = await save(siteId, token, request).catch((): Failed => ({ ok: false, error: "Something went wrong. Try again." }));
      if (!r.ok) return setProblems(problemsOf(r));
      setResult(null);
      setProblems([]);
      done();
      router.refresh();
    });
  return { result, setResult, problems, setProblems, pending, check, commit, start };
}

/* ------------------------------------------------------------------ */
/* Street lot survey                                                    */
/* ------------------------------------------------------------------ */

type PrecedentLots = { label: string; lots: { label: string | null; area_m2: number | null; frontage_m: number | null }[] };

function StatsLine({ lots }: { lots: readonly StreetRow[] }) {
  const counted = lots.filter((l) => l.counts);
  const a = patternStats(counted.flatMap((l) => (l.area ? [l.area] : [])));
  const f = patternStats(counted.flatMap((l) => (l.frontage ? [l.frontage] : [])));
  return (
    <p className="text-sm tabular-nums" data-testid="street-stats">
      {counted.length} of {lots.length} lots counted.
      {a && ` Area: smallest ${n(a.min, 1)} m², lower quartile ${n(a.lowerQuartile, 1)} m², median ${n(a.median, 1)} m².`}
      {f && ` Frontage: smallest ${n(f.min)} m, lower quartile ${n(f.lowerQuartile)} m, median ${n(f.median)} m.`}
    </p>
  );
}

function LotTable({ lots }: { lots: readonly StreetRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] text-sm">
        <thead>
          <tr className="text-left">
            <th className="py-1 pr-2 font-medium">Address</th>
            <th className="py-1 pr-2 text-right font-medium">Area</th>
            <th className="py-1 pr-2 text-right font-medium">Frontage</th>
            <th className="py-1 pr-2 text-right font-medium">From site</th>
            <th className="py-1 font-medium">Counts</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-olive/10">
          {lots.map((l) => (
            <tr key={l.id} data-counts={l.counts}>
              <td className="py-1 pr-2">
                {l.address ?? l.lotDp ?? "—"}
                {l.origin !== "cadastre" && <span className="text-olive/70"> ({l.origin === "precedent" ? "from a precedent" : "added by hand"})</span>}
                {l.edited && <span className="text-olive/70"> (changed by hand)</span>}
              </td>
              <td className="py-1 pr-2 text-right tabular-nums">{l.area !== null ? `${n(l.area, 1)} m²` : "—"}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{l.frontage !== null ? `${n(l.frontage)} m` : "—"}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{l.distanceM !== null ? `${l.distanceM} m` : "—"}</td>
              <td className="py-1">{l.counts ? (l.why ? `Yes · ${l.why}` : "Yes") : `No · ${l.why}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StreetSurvey({ siteId, token, editable, saved, source, precedents }: { siteId: string; token: string; editable: boolean; saved: StreetLots | null; source: string | null; precedents: PrecedentLots[] }) {
  const [draft, setDraft] = useState<StreetLots | null>(null);
  const [surveying, startSurvey] = useTransition();
  const ps = usePreviewSave<StreetLots>(siteId, token, previewStreetLotsAction, saveStreetLotsAction, () => setDraft(null));
  const survey = () =>
    startSurvey(async () => {
      const r = await surveyStreetAction(siteId, token).catch((): Failed => ({ ok: false, error: "Something went wrong. Try again." }));
      ps.setResult(null);
      if (!r.ok) return ps.setProblems(problemsOf(r));
      ps.setProblems([]);
      setDraft(r.survey);
    });
  const change = (i: number, patch: Partial<StreetRow>) =>
    setDraft((d) => {
      if (!d) return d;
      const lots = d.lots.map((l, j) => (j === i ? { ...l, ...patch, ...(l.origin === "cadastre" && ("area" in patch || "frontage" in patch) ? { edited: true } : {}) } : l));
      ps.setResult(null);
      return { ...d, lots };
    });
  const add = (rows: StreetRow[]) => {
    ps.setResult(null);
    setDraft((d) => (d ? { ...d, lots: [...d.lots, ...rows] } : d));
  };
  const remove = () =>
    ps.start(async () => {
      const r = await removeEvidenceAction(siteId, token, "streetLots");
      if (!r.ok) return ps.setProblems(problemsOf(r));
      window.location.reload();
    });

  return (
    <div className="space-y-3" id="street-lots" data-testid="street-lots">
      {saved ? (
        <div className="space-y-2">
          <p className="text-sm">{source}</p>
          <StatsLine lots={saved.lots} />
          <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-3">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">The {saved.lots.length} lots</summary>
            <div className="pb-3">
              <LotTable lots={saved.lots} />
            </div>
          </details>
        </div>
      ) : (
        <p className="text-sm">None yet. Until there&apos;s a survey, the lot pattern tests use the smallest lots approved in precedents.</p>
      )}
      <Problems list={ps.problems} />
      {editable && !draft && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass.secondary} onClick={survey} disabled={surveying || ps.pending}>
            {surveying ? "Surveying…" : saved ? "Survey the street again" : "Survey the street"}
          </button>
          {saved && (
            <button type="button" className={buttonClass.secondary} onClick={() => setDraft(saved)} disabled={ps.pending}>
              Edit the lots
            </button>
          )}
          {saved && (
            <button type="button" className={buttonClass.secondary} onClick={remove} disabled={ps.pending}>
              Remove the survey
            </button>
          )}
        </div>
      )}
      {editable && !draft && <p className="text-sm text-olive/75">Reads the NSW cadastre (free): properties on both sides of the street, within 250 m of the site. Nothing changes until you save.</p>}
      {draft && (
        <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-3" data-testid="street-draft">
          <p className="text-sm font-medium">
            {draft.street}, surveyed {draft.checkedAt}. Tick out any lot that isn&apos;t comparable, with the reason.
          </p>
          {draft.notes.map((x) => (
            <p key={x} className="text-sm text-olive/80">
              {x}
            </p>
          ))}
          <StatsLine lots={draft.lots} />
          <ul className="divide-y divide-olive/10">
            {draft.lots.map((l, i) => (
              <li key={`${l.id}-${i}`} className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_6rem_6rem] sm:items-center" data-row data-counts={l.counts}>
                <div className="space-y-1">
                  {l.origin === "cadastre" ? (
                    <p className="text-sm">
                      {l.address ?? l.lotDp ?? "A lot"} <span className="text-olive/70">{l.distanceM !== null ? `· ${l.distanceM} m away` : ""}</span>
                    </p>
                  ) : (
                    <label className="block text-sm">
                      Address
                      <input className={inputClass} value={l.address ?? ""} onChange={(e) => change(i, { address: e.target.value })} />
                    </label>
                  )}
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" className="h-5 w-5" checked={l.counts} onChange={(e) => change(i, { counts: e.target.checked })} />
                    Counts
                  </label>
                  {(!l.counts || l.why) && (
                    <label className="block text-sm">
                      {l.counts ? "Note" : "Why it's left out"}
                      <input className={inputClass} value={l.why ?? ""} onChange={(e) => change(i, { why: e.target.value || null })} />
                    </label>
                  )}
                </div>
                <label className="block text-sm">
                  Area (m²)
                  <input className={inputClass} inputMode="decimal" value={l.area ?? ""} onChange={(e) => change(i, { area: numOrNull(e.target.value) })} />
                </label>
                <label className="block text-sm">
                  Frontage (m)
                  <input className={inputClass} inputMode="decimal" value={l.frontage ?? ""} onChange={(e) => change(i, { frontage: numOrNull(e.target.value) })} />
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} onClick={() => add([{ id: `user-${draft.lots.length + 1}`, address: "", lotDp: null, area: null, frontage: null, counts: true, why: null, origin: "user", distanceM: null }])}>
              Add a lot
            </button>
            {precedents.map((p) => (
              <button
                key={p.label}
                type="button"
                className={buttonClass.secondary}
                onClick={() =>
                  add(p.lots.map((l, j) => ({ id: `precedent-${p.label}-${j}`, address: `${p.label}${l.label ? ` (${l.label})` : ""}`, lotDp: null, area: l.area_m2, frontage: l.frontage_m, counts: true, why: "Approved lot", origin: "precedent" as const, distanceM: null })))
                }
              >
                Add the approved lots from {p.label}
              </button>
            ))}
          </div>
          {ps.result && <EvidenceChange before={ps.result.before} after={ps.result.after} notes={ps.result.notes} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} onClick={() => ps.check(draft)} disabled={ps.pending}>
              Check before and after
            </button>
            <button type="button" className={buttonClass.primary} onClick={() => ps.commit(draft)} disabled={ps.pending || !ps.result}>
              Save the survey
            </button>
            <button type="button" className={buttonClass.secondary} onClick={() => (setDraft(null), ps.setResult(null), ps.setProblems([]))} disabled={ps.pending}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Proposed lots                                                        */
/* ------------------------------------------------------------------ */

export function ProposedLotsForm({ siteId, token, editable, saved, siteArea, frontage }: { siteId: string; token: string; editable: boolean; saved: ProposedLots | null; siteArea: number | null; frontage: number | null }) {
  const half = (v: number | null, dp: number) => (v === null ? "" : String(Math.round((v / 2) * 10 ** dp) / 10 ** dp));
  const start = () => (saved ? saved.lots.map((l) => ({ area: String(l.area), frontage: String(l.frontage) })) : [0, 1].map(() => ({ area: half(siteArea, 1), frontage: half(frontage, 3) })));
  const [editing, setEditing] = useState(false);
  const [lots, setLots] = useState(start);
  const [plan, setPlan] = useState(saved?.authority === "plan");
  const [accepted, setAccepted] = useState(saved?.accepted ?? false);
  const ps = usePreviewSave<unknown>(siteId, token, previewProposedLotsAction, saveProposedLotsAction, () => setEditing(false));
  const request = { lots: lots.map((l) => ({ area: l.area, frontage: l.frontage })), authority: plan ? "plan" : "user", accepted };
  const remove = () =>
    ps.start(async () => {
      const r = await removeEvidenceAction(siteId, token, "proposedLots");
      if (!r.ok) return ps.setProblems(problemsOf(r));
      window.location.reload();
    });
  return (
    <div className="space-y-2" id="proposed-lots" data-testid="proposed-lots">
      <h4 className="font-semibold">Proposed lots</h4>
      {saved ? (
        <p className="text-sm tabular-nums">
          {saved.lots.map((l, i) => `Lot ${i + 1}: ${n(l.area, 1)} m², ${n(l.frontage, 3)} m`).join(" · ")} · {saved.authority === "plan" ? "Subdivision plan" : "Entered by hand"} · {saved.accepted ? "Confirmed" : "Unconfirmed"}
        </p>
      ) : (
        <p className="text-sm">Not given: the tests split the site into two equal lots.</p>
      )}
      <Problems list={ps.problems} />
      {editable && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass.secondary} onClick={() => (setLots(start()), setEditing(true))}>
            {saved ? "Amend the lots" : "Enter the proposed lots"}
          </button>
          {saved && (
            <button type="button" className={buttonClass.secondary} onClick={remove} disabled={ps.pending}>
              Back to equal lots
            </button>
          )}
        </div>
      )}
      {editing && (
        <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-3">
          {lots.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-2">
              <label className="block text-sm">
                Lot {i + 1} area (m²)
                <input className={inputClass} inputMode="decimal" value={l.area} onChange={(e) => (ps.setResult(null), setLots(lots.map((x, j) => (j === i ? { ...x, area: e.target.value } : x))))} />
              </label>
              <label className="block text-sm">
                Lot {i + 1} frontage (m)
                <input className={inputClass} inputMode="decimal" value={l.frontage} onChange={(e) => (ps.setResult(null), setLots(lots.map((x, j) => (j === i ? { ...x, frontage: e.target.value } : x))))} />
              </label>
            </div>
          ))}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={plan} onChange={(e) => (ps.setResult(null), setPlan(e.target.checked))} />
            From a subdivision plan
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={accepted} onChange={(e) => (ps.setResult(null), setAccepted(e.target.checked))} />
            Confirmed
          </label>
          {ps.result && <EvidenceChange before={ps.result.before} after={ps.result.after} notes={ps.result.notes} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} onClick={() => ps.check(request)} disabled={ps.pending}>
              Check before and after
            </button>
            <button type="button" className={buttonClass.primary} onClick={() => ps.commit(request)} disabled={ps.pending || !ps.result}>
              Save the lots
            </button>
            <button type="button" className={buttonClass.secondary} onClick={() => (setEditing(false), ps.setResult(null), ps.setProblems([]))} disabled={ps.pending}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Flood and overland flow                                              */
/* ------------------------------------------------------------------ */

const ANSWER_TEXT: Record<(typeof FLOOD_ANSWERS)[number], string> = { affected: "Affected", "not affected": "Not affected", "not stated": "Not shown / not stated" };

export function FloodLines({ lines }: { lines: FloodLine[] }) {
  return (
    <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50" data-testid="flood-lines">
      {lines.map((l) => (
        <li key={l.label} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]" data-state={l.state}>
          <span className="font-medium">{l.label}</span>
          <span>
            {l.text} {l.sourceUrl && <SourceLink url={l.sourceUrl} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FloodMapForm({ siteId, token, today, prefill }: { siteId: string; token: string; today: string; /** The organisation's default allowance (D4). */ prefill: Prefill | null }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ mapping: "not affected", overland: "not affected", hazard: "", fplM: "", aep1M: "", date: today, link: "" });
  const [d, setD] = useState({ severity: "", cost: null as string | null, months: null as string | null, phase: (prefill?.phase ?? "approval") as string, note: "" });
  const ps = usePreviewSave<unknown>(siteId, token, previewFloodMapAction, saveFloodMapAction, () => setOpen(false));
  const set = (patch: Partial<typeof f>) => (ps.setResult(null), setF({ ...f, ...patch }));
  const setDec = (patch: Partial<typeof d>) => (ps.setResult(null), setD({ ...d, ...patch }));
  const affected = f.mapping === "affected" || f.overland === "affected";
  const severity = d.severity || (f.hazard === "floodway" || f.hazard === "high" ? "stop" : "allow");
  // The default fills only what nobody has typed, and never medium hazard, where the cost is the decision.
  const usual = f.hazard === "medium" ? null : prefill;
  const cost = d.cost ?? (usual?.cost ? String(usual.cost) : "");
  const months = d.months ?? (usual?.months ? String(usual.months) : "");
  const request = {
    flood: { mapping: f.mapping, overland: f.overland, hazard: f.hazard || null, fplM: f.fplM, aep1M: f.aep1M, date: f.date },
    link: f.link,
    decision: { severity, cost, months, phase: d.phase, note: d.note || undefined },
  };
  if (!open)
    return (
      <button type="button" className={buttonClass.secondary} onClick={() => setOpen(true)}>
        Record the council&apos;s map
      </button>
    );
  const select = (label: string, value: string, onChange: (v: string) => void, options: [string, string][]) => (
    <label className="block text-sm">
      {label}
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-3" data-testid="flood-map-form">
      <p className="text-sm">What the council&apos;s own flood and overland flow mapping shows for this site.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {select("Council flood mapping", f.mapping, (v) => set({ mapping: v }), FLOOD_ANSWERS.map((a) => [a, ANSWER_TEXT[a]]))}
        {select("Overland flow", f.overland, (v) => set({ overland: v }), FLOOD_ANSWERS.map((a) => [a, ANSWER_TEXT[a]]))}
        {select("Hazard", f.hazard, (v) => set({ hazard: v }), [["", "Not shown"], ...HAZARDS.map((h): [string, string] => [h, HAZARD_HINT[h]])])}
        <label className="block text-sm">
          Day checked
          <input type="date" className={inputClass} value={f.date} max={today} onChange={(e) => set({ date: e.target.value })} />
        </label>
        <label className="block text-sm">
          Flood planning level (m AHD, optional)
          <input className={inputClass} inputMode="decimal" value={f.fplM} onChange={(e) => set({ fplM: e.target.value })} />
        </label>
        <label className="block text-sm">
          1% AEP level (m AHD, optional)
          <input className={inputClass} inputMode="decimal" value={f.aep1M} onChange={(e) => set({ aep1M: e.target.value })} />
        </label>
      </div>
      <label className="block text-sm">
        Link to the council&apos;s map (optional)
        <input className={inputClass} inputMode="url" value={f.link} placeholder="https://" onChange={(e) => set({ link: e.target.value })} />
      </label>
      {affected && (
        <fieldset className="space-y-2 rounded-lg border-2 border-olive/10 p-3">
          <legend className="px-1 text-sm font-medium">Checklist: Flood planning area</legend>
          {select("Choice", severity, (v) => setDec({ severity: v }), [["allow", "Allow for it"], ["stop", "Deal-breaker"]])}
          <p className="text-sm text-olive/75">Floodway or high hazard (H5–H6) → deal-breaker. Medium hazard (H3–H4) stays &ldquo;Needs review&rdquo; until you give a cost or choose deal-breaker.</p>
          {severity === "allow" && (
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="block text-sm">
                Cost ex GST (optional)
                <input className={inputClass} inputMode="decimal" value={cost} onChange={(e) => setDec({ cost: e.target.value })} />
              </label>
              <label className="block text-sm">
                Months (optional)
                <input className={inputClass} inputMode="numeric" value={months} onChange={(e) => setDec({ months: e.target.value })} />
              </label>
              {select("Phase", d.phase, (v) => setDec({ phase: v }), RISK_PHASES.map((p) => [p, PHASE_LABELS[p]]))}
            </div>
          )}
          {severity === "allow" && (f.hazard === "medium" ? !(Number(cost) > 0) : !cost && !months) && (
            <p className="text-sm text-olive/75">{f.hazard === "medium" ? "Without a cost, the item is saved as “Needs review”." : "With no cost or months yet, the item is saved as “Needs review”."}</p>
          )}
        </fieldset>
      )}
      <Problems list={ps.problems} />
      {ps.result && <EvidenceChange before={ps.result.before} after={ps.result.after} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.secondary} onClick={() => ps.check(request)} disabled={ps.pending}>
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
