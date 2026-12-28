"use client";

import { buttonClass, inputClass } from "@/components/ui";
import type { BandBasis, RuleValue } from "@/lib/rules/types";

/**
 * The value of a rule as a form (D5c): one figure, steps, words, or the
 * figures of the less common kinds as they were read. Numbers stay text until
 * saved; the server checks the result (readValue).
 */
type Step = { limit: string; under: boolean; value: string };
export type ValueForm = { kind: "number" | "bands" | "text" | "other"; number: string; basis: BandBasis; from: string; steps: Step[]; text: string; other: RuleValue | null; figures: Record<string, string> };

const BASES: Record<BandBasis, string> = { whole_site: "the site's area (m²)", per_lot: "each dwelling's lot area (m²)", bedrooms: "bedrooms", lot_width: "each lot's width (m)", height_map: "the mapped height limit (m)" };
const show = (n: number | undefined) => (n === undefined ? "" : String(n));
const num = (s: string): number | undefined => (s.trim() && Number.isFinite(Number(s.replace(/,/g, ""))) ? Number(s.replace(/,/g, "")) : undefined);

/** Every figure inside a value, by its path. The wall height a side setback is worked out for is fixed, so it isn't offered. */
function figuresOf(v: unknown, path = ""): [string, number][] {
  if (typeof v === "number") return [[path, v]];
  if (!v || typeof v !== "object") return [];
  return Object.entries(v).flatMap(([k, x]) => figuresOf(x, path ? `${path}.${k}` : k));
}
const NAMES: Record<string, string> = { under: "frontage under (m)", upTo: "wall height up to (m)", value: "setback (m)", per: "plus, for each metre above (m)", above: "above this wall height (m)", share: "Share of the lot's depth (0.25 is 25%)", max: "Most (m)", perM2: "For each m² of lot", plus: "Plus", minLot: "Lots from (m²)", maxLot: "Lots up to (m²)" };
const nameOf = (path: string) => {
  const p = path.split(".");
  const [band, step] = [p.indexOf("bands"), p.indexOf("steps")];
  return [band >= 0 ? `Row ${Number(p[band + 1]) + 1}` : null, step >= 0 ? `step ${Number(p[step + 1]) + 1}` : null, NAMES[p.at(-1)!] ?? p.at(-1)].filter(Boolean).join(", ");
};

export function startForm(v: RuleValue | null, levy: boolean): ValueForm {
  const f: ValueForm = { kind: "number", number: "", basis: levy ? "whole_site" : "per_lot", from: "", steps: [{ limit: "", under: false, value: "" }], text: "", other: null, figures: {} };
  if (!v) return levy ? { ...f, kind: "bands" } : f;
  if (v.type === "number") return { ...f, number: show(v.value) };
  if (v.type === "text") return { ...f, kind: "text", text: v.text };
  if (v.type === "bands") return { ...f, kind: "bands", basis: v.basis, from: show(v.from), steps: v.bands.map((b) => ({ limit: show(b.upTo ?? b.under), under: b.under !== undefined, value: show(b.value) })) };
  return { ...f, kind: "other", other: v, figures: Object.fromEntries(figuresOf(v).filter(([k]) => k !== "height").map(([k, n]) => [k, show(n)])) };
}

/** Back to a rule's value; anything not filled in is left out, and the server refuses what isn't complete. */
export function readForm(f: ValueForm): unknown {
  if (f.kind === "number") return { type: "number", value: num(f.number) };
  if (f.kind === "text") return { type: "text", text: f.text };
  if (f.kind === "bands") return { type: "bands", basis: f.basis, from: num(f.from), bands: f.steps.map((s) => ({ ...(num(s.limit) !== undefined ? { [s.under ? "under" : "upTo"]: num(s.limit) } : {}), value: num(s.value) })) };
  const out = structuredClone(f.other) as unknown as Record<string, unknown>;
  for (const [path, s] of Object.entries(f.figures)) {
    const keys = path.split(".");
    const last = keys.pop()!;
    let at = out;
    for (const k of keys) at = at[k] as Record<string, unknown>;
    at[last] = num(s);
  }
  return out;
}

export function ValueFields({ form: f, unit, levy, onChange }: { form: ValueForm; unit: string; levy: boolean; onChange: (f: ValueForm) => void }) {
  const step = (i: number, patch: Partial<Step>) => onChange({ ...f, steps: f.steps.map((s, n) => (n === i ? { ...s, ...patch } : s)) });
  const u = levy ? (f.kind === "bands" ? "%" : "$ for each additional dwelling") : unit;
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="block font-medium">Kind of value</span>
        <select className={inputClass} value={f.kind} onChange={(e) => onChange({ ...f, kind: e.target.value as ValueForm["kind"] })}>
          <option value="number">{levy ? "An amount for each additional dwelling" : "One figure"}</option>
          <option value="bands">{levy ? "A percentage, in steps by building cost" : "Steps"}</option>
          {!levy && <option value="text">Words (information only)</option>}
          {f.other && <option value="other">As it was read, with its figures</option>}
        </select>
      </label>
      {f.kind === "number" && (
        <label className="block space-y-1">
          <span className="block font-medium">Value{u && ` (${u})`}</span>
          <input className={inputClass} inputMode="decimal" value={f.number} onChange={(e) => onChange({ ...f, number: e.target.value })} required />
        </label>
      )}
      {f.kind === "text" && (
        <label className="block space-y-1">
          <span className="block font-medium">Words</span>
          <textarea className={`${inputClass} min-h-20 py-2`} value={f.text} onChange={(e) => onChange({ ...f, text: e.target.value })} maxLength={300} required />
        </label>
      )}
      {f.kind === "bands" && (
        <div className="space-y-2">
          {!levy && (
            <label className="block space-y-1">
              <span className="block font-medium">Steps by</span>
              <select className={inputClass} value={f.basis} onChange={(e) => onChange({ ...f, basis: e.target.value as BandBasis })}>
                {(Object.keys(BASES) as BandBasis[]).map((b) => (
                  <option key={b} value={b}>
                    {BASES[b]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {f.steps.map((s, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              {!levy && (
                <label className="space-y-1">
                  <span className="block font-medium">Step {i + 1}</span>
                  <select className={inputClass} value={s.under ? "under" : "upTo"} onChange={(e) => step(i, { under: e.target.value === "under" })}>
                    <option value="upTo">up to</option>
                    <option value="under">under</option>
                  </select>
                </label>
              )}
              <label className="space-y-1">
                <span className="block font-medium">{levy ? `Step ${i + 1}: cost up to ($)` : "Limit"} (blank for no limit)</span>
                <input className={`${inputClass} max-w-48`} inputMode="decimal" value={s.limit} onChange={(e) => step(i, { limit: e.target.value })} />
              </label>
              <label className="space-y-1">
                <span className="block font-medium">Value{u && ` (${u})`}</span>
                <input className={`${inputClass} max-w-40`} inputMode="decimal" value={s.value} onChange={(e) => step(i, { value: e.target.value })} required />
              </label>
              {f.steps.length > 1 && (
                <button type="button" className={buttonClass.quiet} aria-label={`Remove step ${i + 1}`} onClick={() => onChange({ ...f, steps: f.steps.filter((_, n) => n !== i) })}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" className={buttonClass.quiet} onClick={() => onChange({ ...f, steps: [...f.steps, { limit: "", under: false, value: "" }] })}>
            Add a step
          </button>
        </div>
      )}
      {f.kind === "other" && (
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.keys(f.figures).length === 0 && <p>From the LEP&apos;s own map. Choose another kind to give a figure.</p>}
          {Object.entries(f.figures).map(([k, v]) => (
            <label key={k} className="space-y-1">
              <span className="block font-medium">{nameOf(k)}</span>
              <input className={inputClass} inputMode="decimal" value={v} onChange={(e) => onChange({ ...f, figures: { ...f.figures, [k]: e.target.value } })} />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
