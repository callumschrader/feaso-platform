"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { MAX_RISK_MONTHS, PHASE_LABELS, RISK_PHASES } from "@/lib/engine/core/risk";
import { ALLOWANCE_TYPES, phaseFor, type DefaultAllowance } from "@/lib/sites/default-allowances";
import { saveAllowances } from "./actions";

type Row = { id: number; type: string; description: string; cost: string; months: string; phase: string };

/** The organisation's default allowances (D4): an editable list, one per type. */
export function AllowancesForm({ list, seen }: { list: DefaultAllowance[]; seen: string }) {
  const router = useRouter();
  const next = useRef(list.length);
  const [rows, setRows] = useState<Row[]>(list.map((d, id) => ({ id, type: d.type, description: d.description, cost: String(d.cost), months: String(d.months), phase: d.phase })));
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const change = (id: number, patch: Partial<Row>) => (setSaved(false), setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r))));
  const save = () =>
    start(async () => {
      const r = await saveAllowances(rows.map(({ type, description, cost, months, phase }) => ({ type, description, cost, months, phase })), seen).catch(() => ({ ok: false as const, errors: ["Couldn't save. Try again."] }));
      setErrors(r.ok ? [] : r.errors);
      setSaved(r.ok);
      if (r.ok) router.refresh();
    });
  return (
    <div className="space-y-4" data-testid="default-allowances">
      {rows.length === 0 && <p className="text-olive/80">None set. An &ldquo;allow for it&rdquo; choice starts blank, and stays Needs review until someone enters figures.</p>}
      <ul className="space-y-4">
        {rows.map((r, n) => {
          const id = `allowance-${r.id}`;
          return (
            <li key={r.id} className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4" data-allowance={r.type || "new"}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label htmlFor={`${id}-type`} className="block text-sm">
                  <span className="font-medium">Item type</span>
                  <select id={`${id}-type`} className={inputClass} value={r.type} onChange={(e) => change(r.id, { type: e.target.value, phase: e.target.value ? phaseFor(e.target.value) : r.phase })}>
                    <option value="">Choose…</option>
                    {ALLOWANCE_TYPES.map((t) => (
                      <option key={t.type} value={t.type} disabled={rows.some((x) => x.id !== r.id && x.type === t.type)}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor={`${id}-description`} className="block text-sm">
                  <span className="font-medium">Description</span>
                  <input id={`${id}-description`} className={inputClass} value={r.description} maxLength={200} onChange={(e) => change(r.id, { description: e.target.value })} />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label htmlFor={`${id}-cost`} className="block text-sm">
                  <span className="font-medium">Cost ex GST ($)</span>
                  <input id={`${id}-cost`} className={inputClass} inputMode="numeric" value={r.cost} onChange={(e) => change(r.id, { cost: e.target.value })} />
                </label>
                <label htmlFor={`${id}-months`} className="block text-sm">
                  <span className="font-medium">Months (up to {MAX_RISK_MONTHS})</span>
                  <input id={`${id}-months`} className={inputClass} inputMode="numeric" value={r.months} onChange={(e) => change(r.id, { months: e.target.value })} />
                </label>
                <label htmlFor={`${id}-phase`} className="block text-sm">
                  <span className="font-medium">Phase</span>
                  <select id={`${id}-phase`} className={inputClass} value={r.phase} onChange={(e) => change(r.id, { phase: e.target.value })}>
                    {RISK_PHASES.map((p) => (
                      <option key={p} value={p}>
                        {PHASE_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="button" className={buttonClass.quiet} onClick={() => (setSaved(false), setRows((rs) => rs.filter((x) => x.id !== r.id)))} aria-label={`Remove row ${n + 1}`}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      {errors.length > 0 && (
        <Notice tone="error">
          <ul>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Notice>
      )}
      {saved && <Notice tone="success">Saved. Existing sites haven&apos;t changed.</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.secondary} onClick={() => (setSaved(false), setRows((rs) => [...rs, { id: next.current++, type: "", description: "", cost: "", months: "", phase: "approval" }]))}>
          Add an allowance
        </button>
        <button type="button" className={buttonClass.primary} disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save allowances"}
        </button>
      </div>
    </div>
  );
}
