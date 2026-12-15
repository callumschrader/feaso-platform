"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A dropdown menu built on <details>/<summary>, so it works from the keyboard
 * (Enter or Space on the button) and needs no ARIA juggling. It closes:
 *  - on re-clicking its button (the browser's own <details> behaviour);
 *  - on a click or tap anywhere outside it;
 *  - on Escape, returning focus to its button;
 *  - after choosing an item in it (a link or a button), unless `keepOpen`.
 * Use it for every dropdown or popover in the app.
 */
export function Menu({
  label,
  summaryClassName,
  className = "relative",
  children,
  testId,
  keepOpen = false,
}: {
  label: ReactNode;
  summaryClassName: string;
  className?: string;
  children: ReactNode;
  testId?: string;
  keepOpen?: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const close = (focus: boolean) => {
      if (!d.open) return;
      d.open = false;
      if (focus) d.querySelector("summary")?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (!d.contains(e.target as Node)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && d.open) {
        e.preventDefault();
        close(true);
      }
    };
    // Focus moving out (Tab past the last item) closes it too.
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget && !d.contains(e.relatedTarget as Node)) close(false);
    };
    const onChoose = (e: MouseEvent) => {
      if (keepOpen) return;
      const t = e.target as HTMLElement;
      if (t.closest("summary")) return;
      if (t.closest("a, button")) d.open = false;
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    d.addEventListener("focusout", onFocusOut);
    d.addEventListener("click", onChoose);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      d.removeEventListener("focusout", onFocusOut);
      d.removeEventListener("click", onChoose);
    };
  }, [keepOpen]);
  return (
    <details ref={ref} className={className} data-testid={testId} data-menu>
      <summary className={`${summaryClassName} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{label}</summary>
      {children}
    </details>
  );
}
