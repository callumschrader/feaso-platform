"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A row of tabs that scrolls sideways on a narrow screen. When there's more
 * past an edge, that edge fades out and shows an arrow (tap it to scroll).
 * The current tab (aria-current="page") is scrolled into view.
 */
export function ScrollRow({ label, children, watch }: { label: string; children: ReactNode; watch?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setMore({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    const cur = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (cur) {
      const left = cur.offsetLeft - el.offsetLeft;
      if (left < el.scrollLeft || left + cur.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0, left - 48);
    }
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [watch]);

  const nudge = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * Math.max(120, (scroller.current?.clientWidth ?? 0) * 0.6), behavior: "smooth" });
  const edge = "absolute inset-y-0 flex w-14 items-center text-xl font-semibold text-olive/70 hover:text-olive";

  return (
    <nav aria-label={label} className="relative -mx-4" data-scroll-row data-more={`${more.left ? "left" : ""}${more.left && more.right ? " " : ""}${more.right ? "right" : ""}`}>
      <div ref={scroller} className="overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      {more.left && (
        <button type="button" tabIndex={-1} aria-label="Scroll left" onClick={() => nudge(-1)} className={`${edge} left-0 justify-start bg-gradient-to-r from-cream from-45% to-transparent pl-2`}>
          ‹
        </button>
      )}
      {more.right && (
        <button type="button" tabIndex={-1} aria-label="Scroll right" onClick={() => nudge(1)} className={`${edge} right-0 justify-end bg-gradient-to-l from-cream from-45% to-transparent pr-2`}>
          ›
        </button>
      )}
    </nav>
  );
}
