"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { fullHref } from "@/lib/sites/routes";
import { TABS, type Tab } from "./tabs";

/**
 * The full-analysis tabs. On a phone the bar scrolls sideways: a fade at an
 * edge shows there's more, and the current tab is scrolled into view.
 */
export function TabBar({ siteId, tab, onNavigate }: { siteId: string; tab: Tab; onNavigate?: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setMore({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [tab]);

  return (
    <nav aria-label="Full analysis sections" className="relative -mx-4">
      <div ref={scroller} className="overflow-x-auto px-4">
        <ul className="flex gap-1 border-b-2 border-olive/10">
          {TABS.map(([key, label]) => (
            <li key={key}>
              <Link
                href={fullHref(siteId, key)}
                onClick={onNavigate}
                aria-current={key === tab ? "page" : undefined}
                className={`inline-flex min-h-11 items-center px-3 font-medium whitespace-nowrap ${
                  key === tab ? "-mb-0.5 border-b-4 border-tan" : "text-olive/75 hover:text-olive"
                }`}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {more.left && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-cream" />}
      {more.right && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-cream" />}
    </nav>
  );
}
