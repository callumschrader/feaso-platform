"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import { SourceLink } from "@/components/source-link";
import { sourceText } from "@/lib/sites/format";
import { rowItems, rowStatus, rowTone, type RowWord } from "@/lib/sites/rows";
import { canCheckLater } from "@/lib/sites/check-later";
import { CheckLaterButton } from "./check-later";
import { useLiveStage, useOpenRow } from "./live-stage";

/**
 * One row per value (A2b, the StepView mock-up): label, value, status word and
 * a chevron. Opening it shows the sources, the reasoning, the edit controls
 * and the Confirmed box. A native <details>, so it works without JavaScript,
 * its controls are in the server's HTML, and "Go to it" opens it (reveal()).
 *
 * The status word comes only from the live To resolve items for the row's
 * fields (rows.ts), so it agrees with the rail, the close-out lists and the
 * gate. Rows carry data-own-status, so RowFlags doesn't add its pill as well.
 */

const WORD_CLASS = { good: "text-[#2F5238]", warn: "text-[#7A4A0E]", bad: "text-[#A23B2A]", plain: "text-olive/60" } as const;

export function RowWordTag({ word }: { word: RowWord }) {
  return (
    <span className={`text-xs font-bold tracking-wide whitespace-nowrap uppercase ${WORD_CLASS[rowTone(word)]}`} data-row-word={word}>
      {word}
    </span>
  );
}

type RowProps = {
  /** The row's anchor (field-<key>, a checklist anchor): "Go to it" and #… links open it. */
  id?: string;
  /** To resolve fields this row answers for (its status word). */
  fields?: readonly string[];
  /** To resolve item ids this row answers for, where the field is shared (a sale's row). */
  ids?: readonly string[];
  label: ReactNode;
  value: ReactNode;
  /** Rows with a Confirmed box: whether it's ticked. Leave out for rows without one. */
  confirmed?: boolean;
  /** Edited and not yet saved. */
  changed?: boolean;
  /** A word of the row's own (a standards test's result), in place of the To resolve one. */
  word?: RowWord | null;
  /** The word when To resolve has nothing for the row (a sale: Used or Not used). */
  fallback?: RowWord;
  /** What opening the row shows. Without it (and nothing to resolve elsewhere) the row doesn't open. */
  children?: ReactNode;
  data?: Record<`data-${string}`, string>;
};

const ROW = "block scroll-mt-4 px-3";
const HEAD = "flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2";

export function ValueRow({ id, fields = [], ids = [], label, value, confirmed, changed, word, fallback, children, data }: RowProps) {
  const live = useLiveStage();
  const pathname = usePathname();
  const open = useOpenRow();
  const items = rowItems(live?.resolve.items ?? [], fields, ids);
  const shown = word !== undefined ? word : (rowStatus({ items, later: rowItems(live?.resolve.checkLater ?? [], fields, ids).length, confirmed }) ?? fallback ?? null);
  // Items whose place is another page (a difference to review on the Research page, say).
  const elsewhere = items.filter((i) => i.href && i.href.split("#")[0] !== pathname);
  const head = (chevron: boolean) => (
    <>
      <span className="min-w-0 text-[15px]">
        {label}
        {changed && <span className="ml-2 rounded bg-tan/25 px-1.5 text-xs font-medium">changed</span>}
      </span>
      <span className="ml-auto flex min-w-0 items-center gap-3">
        <strong className="min-w-0 text-right font-semibold break-words tabular-nums">{value}</strong>
        {shown && <RowWordTag word={shown} />}
        {chevron ? (
          <span aria-hidden className="inline-block w-3 text-center text-lg leading-none transition-transform group-open:rotate-90">
            ›
          </span>
        ) : (
          <span aria-hidden className="inline-block w-3" />
        )}
      </span>
    </>
  );
  if (!children && !elsewhere.length) {
    return (
      <div id={id} className={ROW} data-row="" data-own-status="" {...data}>
        <div className={HEAD}>{head(false)}</div>
      </div>
    );
  }
  return (
    <details id={id} className={`group ${ROW}`} data-row="" data-own-status="" {...data}>
      <summary className={`${HEAD} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{head(true)}</summary>
      <div className="mb-3 space-y-3 rounded-lg bg-cream/80 p-3 text-sm">
        {elsewhere.map((i) => (
          <p key={i.id} className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="min-w-0">{i.text}</span>
            <a
              href={i.href}
              className={`${buttonClass.quiet} shrink-0`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                open(i.href);
              }}
            >
              Go to it ›
            </a>
          </p>
        ))}
        {children}
        {items.filter(canCheckLater).map((i) => (
          <p key={i.id} className="flex flex-wrap justify-end">
            <CheckLaterButton item={i} />
          </p>
        ))}
      </div>
    </details>
  );
}

/** A group of rows: a light heading, then the rows in one bordered list. */
export function RowGroup({ title, intro, children, id }: { title?: string; intro?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-4 space-y-2">
      {title && <h3 className="text-lg font-semibold">{title}</h3>}
      {intro && <div className="text-sm text-olive/80">{intro}</div>}
      <div className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">{children}</div>
    </section>
  );
}

/* ---------------- Inside a row ---------------- */

/** A value's source: its description (no raw URL) and, with a link, one source chip. */
export function RowSource({ source, url }: { source: string | null | undefined; url?: string | null }) {
  const text = sourceText(source, url);
  if (!text && !url) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-olive/80">
      {text && <span>Source: {text}</span>}
      <SourceLink url={url} />
    </p>
  );
}

/** The reasoning behind a value: plain text, in a row. */
export function RowNote({ children }: { children: ReactNode }) {
  return <div className="text-olive/85">{children}</div>;
}

type FieldBase = { id: string; label: ReactNode; hint?: ReactNode };

function FieldShell({ id, label, hint, children }: FieldBase & { children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-olive/70">
          {hint}
        </p>
      )}
    </div>
  );
}

export function RowText({ id, label, hint, value, onChange, type = "text" }: FieldBase & { value: string; onChange: (v: string) => void; type?: "text" | "date" }) {
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <input id={id} type={type} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} />
    </FieldShell>
  );
}

export function RowNumber({ id, label, hint, value, onChange, unit }: FieldBase & { value: string; onChange: (v: string) => void; unit?: string }) {
  const bad = value.trim() !== "" && !Number.isFinite(Number(value.replace(/[\s,$]/g, "")));
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <div className="flex max-w-xs items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          className={`${inputClass} text-right tabular-nums ${bad ? "border-[#a9472f]" : ""}`}
          value={value}
          aria-invalid={bad || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && <span className="w-12 shrink-0 text-olive/70">{unit}</span>}
      </div>
    </FieldShell>
  );
}

export function RowSelect({
  id,
  label,
  hint,
  value,
  onChange,
  options,
}: FieldBase & { value: string; onChange: (v: string) => void; options: readonly (string | readonly [value: string, label: string])[] }) {
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <select id={id} className={`${inputClass} max-w-md`} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined}>
        {options.map((o) => {
          const [v, l] = typeof o === "string" ? [o, o] : o;
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    </FieldShell>
  );
}

/** The Confirmed box. */
export function RowConfirm({ id, checked, onChange, label = "Confirmed" }: { id: string; checked: boolean; onChange: (on: boolean) => void; label?: ReactNode }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2 font-medium">
      <input id={id} type="checkbox" className="size-5 accent-olive" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
