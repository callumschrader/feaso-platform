"use client";

import { inputClass } from "@/components/ui";
import { AREA_LABELS, AREA_METHODS, type AreaMethod } from "@/lib/councils/areas";

/** How the council's rules differ by area, if they do. */
export function AreaFields({ method, area, onMethod, onArea }: { method: AreaMethod; area: string; onMethod: (m: AreaMethod) => void; onArea: (a: string) => void }) {
  return (
    <>
      <label className="block space-y-1 text-sm">
        <span className="block font-medium">Do the rules differ by area?</span>
        <select className={inputClass} value={method} onChange={(e) => onMethod(e.target.value as AreaMethod)}>
          {AREA_METHODS.map((m) => (
            <option key={m} value={m}>
              {AREA_LABELS[m]}
            </option>
          ))}
        </select>
      </label>
      {method === "clause_map" && (
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Area on the map this draft is for</span>
          <input className={inputClass} value={area} onChange={(e) => onArea(e.target.value)} maxLength={60} placeholder="e.g. Area 2" />
        </label>
      )}
      {method === "suburbs" && (
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Areas, one a line, with their suburbs</span>
          <textarea className={`${inputClass} min-h-24 py-2`} value={area} onChange={(e) => onArea(e.target.value)} maxLength={4000} placeholder="Former council A: Suburb one, Suburb two" />
          <span className="block text-olive/75">A record only: a rule for one of these areas is shown for information, and never tests a site.</span>
        </label>
      )}
    </>
  );
}
