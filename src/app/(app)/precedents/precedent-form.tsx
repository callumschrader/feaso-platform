"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { OUTCOME_LABELS, OUTCOMES, PATHWAY_LABELS, PATHWAYS, ROUTE_LABELS, ROUTES, type Precedent } from "@/lib/precedents/precedents";
import { deletePrecedentAction, savePrecedentAction } from "./actions";

type Lot = { label: string; area_m2: string; frontage_m: string; gfa_m2: string };
const s = (v: number | string | null | undefined) => (v === null || v === undefined ? "" : String(v));
const FIELDS: [keyof Precedent, string, string?][] = [
  ["address", "Address (number, street, suburb)"],
  ["suburb", "Suburb"],
  ["council", "Council or LEP"],
  ["da_number", "DA or CDC number"],
  ["lot_dp", "Lot/DP"],
  ["lodged", "Lodged (2025, 2025-11 or 2025-11-21)"],
  ["decided", "Decided"],
  ["months_to_decide", "Months to decide", "decimal"],
  ["site_area_m2", "Site area (m²)", "decimal"],
  ["frontage_m", "Frontage (m)", "decimal"],
  ["fsr", "FSR control applied", "decimal"],
  ["source", "Where it was found (no names)"],
  ["source_url", "Link (https)", "url"],
];

/** Add a precedent, or change one (Admins, and whoever entered it). */
export function PrecedentForm({ existing }: { existing?: Precedent }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, s(existing?.[k] as string | number | null)])));
  const [route, setRoute] = useState<string>(existing?.route ?? "DA");
  const [pathway, setPathway] = useState<string>(existing?.pathway ?? "");
  const [outcome, setOutcome] = useState<string>(existing?.outcome ?? "approved");
  const [approx, setApprox] = useState(existing?.approx ?? false);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [lots, setLots] = useState<Lot[]>(() => (existing?.lots.length ? existing.lots.map((l) => ({ label: s(l.label), area_m2: s(l.area_m2), frontage_m: s(l.frontage_m), gfa_m2: s(l.gfa_m2) })) : []));
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className={existing ? buttonClass.quiet : buttonClass.secondary} onClick={() => setOpen(true)}>
        {existing ? "Change" : "Add a precedent"}
      </button>
    );
  const save = () =>
    start(async () => {
      const raw = { ...form, route, pathway: pathway || null, outcome, approx, notes, lots: lots.map((l) => ({ ...l, label: l.label || null })) };
      const r = await savePrecedentAction(raw, existing ? { id: existing.id, updatedAt: existing.updated_at } : undefined).catch(() => ({ ok: false as const, error: "Something went wrong. Try again." }));
      if (!r.ok) return setProblems("errors" in r && r.errors ? r.errors : [r.error]);
      setProblems([]);
      setOpen(false);
      router.refresh();
    });
  const select = (label: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <label className="block text-sm">
      {label}
      <select className={inputClass} value={value} onChange={(e) => set(e.target.value)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="w-full space-y-3 rounded-lg border-2 border-tan/60 bg-white/70 p-3" data-testid="precedent-form">
      <div className="grid gap-2 sm:grid-cols-2">
        {FIELDS.map(([k, label, mode]) => (
          <label key={k} className="block text-sm">
            {label}
            <input className={inputClass} inputMode={mode as "decimal" | "url" | undefined} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
        {select("Route", route, setRoute, ROUTES.map((r) => [r, ROUTE_LABELS[r]]))}
        {select("Pathway", pathway, setPathway, [["", "Not stated"], ...PATHWAYS.map((p): [string, string] => [p, PATHWAY_LABELS[p]])])}
        {select("Outcome", outcome, setOutcome, OUTCOMES.map((o) => [o, OUTCOME_LABELS[o]]))}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={approx} onChange={(e) => setApprox(e.target.checked)} />
          Figures are approximate
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Approved lots</legend>
        {lots.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
            {(["label", "area_m2", "frontage_m", "gfa_m2"] as const).map((k) => (
              <label key={k} className="block text-sm">
                {{ label: "Lot", area_m2: "Area (m²)", frontage_m: "Frontage (m)", gfa_m2: "Floor area (m²)" }[k]}
                <input className={inputClass} inputMode={k === "label" ? undefined : "decimal"} value={l[k]} onChange={(e) => setLots(lots.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
              </label>
            ))}
            <button type="button" className={buttonClass.quiet} onClick={() => setLots(lots.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className={buttonClass.secondary} onClick={() => setLots([...lots, { label: "", area_m2: "", frontage_m: "", gfa_m2: "" }])}>
          Add a lot
        </button>
      </fieldset>
      <label className="block text-sm">
        Notes (no names or contact details)
        <textarea className={inputClass} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {problems.length > 0 && (
        <Notice tone="error">
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className={buttonClass.secondary} onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Admins only; asks first, naming the precedent. */
export function DeletePrecedent({ id, address }: { id: string; address: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!asking)
    return (
      <button type="button" className={buttonClass.quiet} onClick={() => setAsking(true)}>
        Delete
      </button>
    );
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>Delete the precedent at {address}? This can&apos;t be undone.</span>
      <button
        type="button"
        className={buttonClass.danger}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deletePrecedentAction(id);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
      >
        Delete
      </button>
      <button type="button" className={buttonClass.quiet} onClick={() => setAsking(false)}>
        Keep it
      </button>
      {error && <span className="text-[#8f3a25]">{error}</span>}
    </div>
  );
}
