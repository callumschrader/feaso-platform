"use client";

import { useState } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { ContributionsArea } from "@/lib/councils/areas";
import { saveContributionsAreasAction } from "../actions";
import { useAction } from "../use-action";

type Row = { name: string; suburbs: string; documents: string[]; part: boolean };

/** Which contributions plan applies where, for a council with more than one. No map layer gives it, so it's by suburb. */
export function ContributionsAreas({ draftId, areas, plans }: { draftId: string; areas: ContributionsArea[]; plans: { id: string; title: string }[] }) {
  const a = useAction();
  const start = areas.map((x): Row => ({ name: x.name, suburbs: x.suburbs.join(", "), documents: x.contributions, part: !!x.part }));
  const [rows, setRows] = useState<Row[]>(start);
  const set = (i: number, patch: Partial<Row>) => setRows((l) => l.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return (
    <section id="contributions-areas" aria-label="Contributions areas" className="scroll-mt-4 space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-testid="contributions-areas">
      <h3 className="text-base font-semibold">Contributions areas</h3>
      <p>Only for a council with more than one contributions plan, such as one for each former council. The NSW planning maps don&apos;t show these areas, so list each one&apos;s suburbs. An address&apos;s suburb comes from the NSW suburb boundaries.</p>
      {rows.map((r, i) => (
        <fieldset key={i} className="space-y-2 border-t border-olive/10 pt-3" disabled={a.pending}>
          <legend className="sr-only">Area {i + 1}</legend>
          <label className="block space-y-1">
            <span className="block font-medium">Area</span>
            <input className={inputClass} value={r.name} onChange={(e) => set(i, { name: e.target.value })} maxLength={60} placeholder="e.g. Former council A" />
          </label>
          <label className="block space-y-1">
            <span className="block font-medium">Suburbs, with commas between them</span>
            <textarea className={`${inputClass} min-h-20 py-2`} value={r.suburbs} onChange={(e) => set(i, { suburbs: e.target.value })} maxLength={4000} />
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={r.part} onChange={(e) => set(i, { part: e.target.checked })} />
            The plan covers only part of these suburbs: someone checks its map for each site
          </label>
          <div>
            <p className="font-medium">Plan for this area</p>
            {plans.map((p) => (
              <label key={p.id} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-5" checked={r.documents.includes(p.id)} onChange={(e) => set(i, { documents: e.target.checked ? [...r.documents, p.id] : r.documents.filter((x) => x !== p.id) })} />
                {p.title}
              </label>
            ))}
          </div>
          <button type="button" className={buttonClass.quiet} onClick={() => setRows(rows.filter((_, n) => n !== i))}>
            Remove this area
          </button>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.secondary} disabled={a.pending} onClick={() => setRows([...rows, { name: "", suburbs: "", documents: [], part: false }])}>
          Add an area
        </button>
        {JSON.stringify(rows) !== JSON.stringify(start) && (
          <button type="button" className={buttonClass.primary} disabled={a.pending} onClick={() => a.run(() => saveContributionsAreasAction(draftId, rows))}>
            {a.pending ? "Saving…" : "Save contributions areas"}
          </button>
        )}
      </div>
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </section>
  );
}
