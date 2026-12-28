"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";

const EVENT = "council-folds";
const keyOf = (draftId: string) => `council-draft-folds:${draftId}`;
const read = (draftId: string): string => {
  try {
    return localStorage.getItem(keyOf(draftId)) ?? "";
  } catch {
    return "";
  }
};
const subscribe = (then: () => void) => {
  window.addEventListener(EVENT, then);
  window.addEventListener("storage", then);
  return () => {
    window.removeEventListener(EVENT, then);
    window.removeEventListener("storage", then);
  };
};
const listOf = (s: string) => s.split(",").filter(Boolean);

function save(draftId: string, closed: string[]) {
  try {
    localStorage.setItem(keyOf(draftId), closed.join(","));
  } catch {
    // Storage is off: nothing is remembered.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** A section that can be minimised, remembered for this draft in this browser. What's inside keeps its state while it's hidden. */
export function Fold({ draftId, id, title, intro, children }: { draftId: string; id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  const closed = listOf(useSyncExternalStore(subscribe, () => read(draftId), () => ""));
  const open = !closed.includes(id);
  return (
    <section id={id} className="scroll-mt-4 space-y-3" aria-label={title} data-fold={open ? "open" : "closed"}>
      <h2 className="text-xl font-semibold">
        <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 text-left" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => save(draftId, open ? [...closed, id] : closed.filter((x) => x !== id))}>
          <span>{title}</span>
          <span className="shrink-0 text-sm font-medium text-olive/75">{open ? "Minimise ▴" : "Expand ▾"}</span>
        </button>
      </h2>
      <div id={`${id}-body`} hidden={!open} className="space-y-3">
        {intro && <div className="text-sm text-olive/80">{intro}</div>}
        {children}
      </div>
    </section>
  );
}

export function FoldAll({ draftId, ids }: { draftId: string; ids: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={buttonClass.quiet} onClick={() => save(draftId, ids)}>
        Minimise all
      </button>
      <button type="button" className={buttonClass.quiet} onClick={() => save(draftId, [])}>
        Expand all
      </button>
    </div>
  );
}
