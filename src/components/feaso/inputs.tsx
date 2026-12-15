"use client";

import type { ReactNode } from "react";
import { inputClass } from "@/components/ui";

/**
 * Compact labelled inputs for the editing forms. Labels are real <label>s,
 * touch targets are at least 44 px, and an edited field is marked in words
 * ("changed") as well as colour.
 */

type Base = { id: string; label: ReactNode; hint?: ReactNode; changed?: boolean };

function Shell({ id, label, hint, changed, children }: Base & { children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] sm:items-center" data-row>
      <label htmlFor={id} className="text-sm text-olive/85">
        {label}
        {changed && <span className="ml-2 rounded bg-tan/25 px-1.5 text-xs font-medium">changed</span>}
        {hint && (
          <span id={`${id}-hint`} className="block text-xs text-olive/60">
            {hint}
          </span>
        )}
      </label>
      {children}
    </div>
  );
}

export function NumberInput({
  id,
  label,
  hint,
  changed,
  value,
  onChange,
  unit,
  placeholder,
}: Base & { value: string; onChange: (v: string) => void; unit?: string; placeholder?: string }) {
  const bad = value.trim() !== "" && !Number.isFinite(Number(value.replace(/[\s,$]/g, "")));
  return (
    <Shell id={id} label={label} hint={hint} changed={changed}>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          className={`${inputClass} text-right tabular-nums ${bad ? "border-[#a9472f]" : ""}`}
          value={value}
          placeholder={placeholder}
          aria-invalid={bad || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && <span className="w-12 shrink-0 text-sm text-olive/70">{unit}</span>}
      </div>
    </Shell>
  );
}

export function TextInput({ id, label, hint, changed, value, onChange }: Base & { value: string; onChange: (v: string) => void }) {
  return (
    <Shell id={id} label={label} hint={hint} changed={changed}>
      <input id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} />
    </Shell>
  );
}

export function SelectInput({
  id,
  label,
  hint,
  changed,
  value,
  onChange,
  options,
}: Base & { value: string; onChange: (v: string) => void; options: readonly (string | [value: string, label: string])[] }) {
  return (
    <Shell id={id} label={label} hint={hint} changed={changed}>
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined}>
        {options.map((o) => {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    </Shell>
  );
}

/** A bordered list of inputs, like the read-only Fields list. */
export function InputList({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">{children}</div>;
}
