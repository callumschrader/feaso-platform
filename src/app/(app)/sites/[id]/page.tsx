import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { legacyTabHref } from "@/lib/sites/routes";
import { SiteOverview } from "./overview";
import { SiteFrame, SiteLoadProblem, SitesCrumb } from "./site-chrome";
import { loadSitePage } from "./site-data";

export const metadata: Metadata = { title: "Site · JACulator" };

// Research started from the banner carries on after its server action returns (after()), for up to 5 minutes.
export const maxDuration = 300;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The site overview (Package A1). Old /sites/[id]?tab=x links go to their new page. */
export default function SitePage({ params, searchParams }: Props) {
  return (
    // params are request-time data under cacheComponents, so they're read inside Suspense.
    <Suspense fallback={<Loading />}>
      <SiteContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Loading() {
  return (
    <div className="space-y-2">
      <SitesCrumb />
      <p className="text-olive/70">Loading site…</p>
    </div>
  );
}

async function SiteContent({ params, searchParams }: Props) {
  // URL data first: the route's shared App Shell is rendered without params,
  // so it stops here, before any session code runs.
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const moved = legacyTabHref(id, sp.tab);
  if (moved) redirect(moved);
  const load = await loadSitePage(id);
  if (load.kind !== "ok") return <SiteLoadProblem kind={load.kind} />;
  return (
    <SiteFrame data={load.data} current="overview">
      <SiteOverview data={load.data} />
    </SiteFrame>
  );
}
