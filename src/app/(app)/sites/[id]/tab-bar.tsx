"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { ScrollRow } from "@/components/scroll-row";
import { fullHref } from "@/lib/sites/routes";
import { TABS, type Tab } from "./tabs";

/** The full-analysis tabs. On a phone the row scrolls sideways, with a fade and an arrow at an edge with more. */
export function TabBar({ siteId, tab, onNavigate }: { siteId: string; tab: Tab; onNavigate?: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <ScrollRow label="Full analysis sections" watch={tab}>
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
    </ScrollRow>
  );
}
