import Link from "next/link";
import type { ReactNode } from "react";
import { ScrollRow } from "@/components/scroll-row";
import { Notice } from "@/components/ui";
import { statusLabel } from "@/lib/sites/labels";
import { pathwayLabel } from "@/lib/sites/overview";
import { fullHref, quickHref, researchHref, siteHref } from "@/lib/sites/routes";
import type { SitePageData } from "./site-data";
import { SiteNotFound } from "./site-not-found";

export type SitePageKey = "overview" | "quick" | "full" | "research";

/** Shown instead of a site page when the site can't be loaded or read. */
export function SiteLoadProblem({ kind }: { kind: "missing" | "error" }) {
  if (kind === "missing") return <SiteNotFound />;
  return <Notice tone="error">Couldn&apos;t load this site. Refresh the page to try again.</Notice>;
}

/** Breadcrumb, while the site loads (it needs no data). */
export function SitesCrumb({ name }: { name?: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-olive/75">
      <Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
        Sites
      </Link>
      {name && (
        <>
          <span aria-hidden className="px-1.5">
            ›
          </span>
          <span>{name}</span>
        </>
      )}
    </nav>
  );
}

const areaText = (v: number | null, unit: string, accepted: boolean) =>
  v === null ? null : `${v.toLocaleString("en-AU")} ${unit}${accepted ? "" : " (unconfirmed)"}`;

/**
 * The site's header (name, key facts, pathway, status) and the site menu:
 * Overview · Quick screen · Full analysis · Research. Research is for
 * Analysts and Admins only (Viewers can't read research runs).
 */
export function SiteFrame({ data, current, children }: { data: SitePageData; current: SitePageKey; children: ReactNode }) {
  const s = data.bundle.site;
  const facts = [
    areaText(s.site_area_m2, "m²", s.site_area_accepted !== false),
    s.frontage_m === null ? null : `${areaText(s.frontage_m, "m", s.frontage_accepted !== false)} frontage`,
    s.zone,
    s.council,
  ].filter(Boolean);
  const links: [SitePageKey, string, string][] = [
    ["overview", "Overview", siteHref(s.id)],
    ["quick", "Quick screen", quickHref(s.id)],
    ["full", "Full analysis", fullHref(s.id)],
    ...(data.author ? ([["research", "Research", researchHref(s.id)]] as [SitePageKey, string, string][]) : []),
  ];
  return (
    <article className="space-y-6">
      <div className="space-y-2">
        <SitesCrumb name={s.name} />
        <header className="space-y-2">
          <h1 className="text-3xl font-semibold break-words sm:text-4xl">{s.name}</h1>
          {s.address && s.address !== s.name && <p className="text-olive/80">{s.address}</p>}
          {facts.length > 0 && (
            <p className="text-sm text-olive/75" data-testid="site-facts">
              {facts.join(" · ")}
            </p>
          )}
          <ul className="flex flex-wrap gap-2 text-sm" aria-label="Site details">
            {data.bundle.scenario && (
              <li className="rounded-full bg-olive/10 px-3 py-1" data-testid="site-type">
                {pathwayLabel(data.bundle.scenario.dev_type)}
              </li>
            )}
            <li className="rounded-full bg-olive/10 px-3 py-1" data-testid="site-stage">
              {statusLabel(s.status)}
            </li>
            <li className="rounded-full bg-olive/10 px-3 py-1">{data.mode === "full" ? "Full analysis" : "Quick screen"}</li>
            <li className="rounded-full bg-olive/10 px-3 py-1">{s.visibility === "organisation" ? "Shared with the organisation" : "Private"}</li>
          </ul>
          {!data.bundle.scenario && <Notice tone="info">This site has no scenario yet.</Notice>}
        </header>
        <ScrollRow label="Site" watch={current}>
          <ul className="flex gap-1 border-b-2 border-olive/10">
            {links.map(([key, label, href]) => (
              <li key={key}>
                <Link
                  href={href}
                  aria-current={key === current ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center px-3 font-medium whitespace-nowrap ${
                    key === current ? "-mb-0.5 border-b-4 border-tan" : "text-olive/75 hover:text-olive"
                  }`}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </ScrollRow>
      </div>
      {children}
    </article>
  );
}
