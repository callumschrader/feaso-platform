"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BADGE_TEXT, type ResearchBadge } from "@/lib/sites/research-state";
import { researchHref, siteHref } from "@/lib/sites/routes";
import { useLiveStage } from "./live-stage";
import type { SitePageKey } from "./site-chrome";
import { guardLeave } from "./unsaved";

/** One line on what each tab is for. */
export const TAB_INTRO: Partial<Record<SitePageKey, string>> = {
  overview: "Where this site stands: the verdict, what's still to resolve and what to do next.",
  research: "What the planning maps, council rules and web research found, with sources. Accept or reject differences here.",
};

/**
 * The site's two tabs (owner, 2 Jan 2027). Neither is active on a stage's own
 * page: the stage line marks where you are. `research` is null for Viewers,
 * who can't read research. The Overview count is the To resolve box's, and
 * follows unsaved changes as the stage line does.
 */
export function SiteTabs({ siteId, current, research }: { siteId: string; current: SitePageKey; research: ResearchBadge | null }) {
  const count = useLiveStage()?.resolve.count ?? 0;
  return (
    <div className="space-y-2">
      <nav aria-label="Site pages" className={`grid border-b-4 border-olive ${research ? "grid-cols-2" : "grid-cols-1"} gap-1 sm:flex`} data-testid="site-links">
        <Tab href={siteHref(siteId)} active={current === "overview"} label="Overview">
          <span data-testid="overview-badge" data-count={count}>
            {count ? (
              <>
                {count}
                <span className="sr-only"> to resolve</span>
              </>
            ) : (
              <>
                <span aria-hidden>✓</span>
                <span className="sr-only">Nothing to resolve</span>
              </>
            )}
          </span>
        </Tab>
        {research && (
          <Tab href={researchHref(siteId)} active={current === "research"} label="Research">
            <span data-testid="research-badge" data-state={research}>
              {BADGE_TEXT[research]}
            </span>
          </Tab>
        )}
      </nav>
      {TAB_INTRO[current] && (
        <p className="text-sm text-olive/80" data-testid="tab-intro">
          {TAB_INTRO[current]}
        </p>
      )}
    </div>
  );
}

function Tab({ href, active, label, children }: { href: string; active: boolean; label: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      onClick={guardLeave}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-12 flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-t-lg border-2 border-b-0 px-3 py-1.5 font-semibold sm:px-6 ${
        active ? "border-olive bg-olive text-cream" : "border-olive/25 bg-white/60 text-olive hover:bg-white"
      }`}
    >
      {label}
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${active ? "bg-cream text-olive" : "bg-olive/15 text-olive"}`}>{children}</span>
    </Link>
  );
}
