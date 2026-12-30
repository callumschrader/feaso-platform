import Link from "next/link";
import type { ReactNode } from "react";
import { Notice } from "@/components/ui";
import { pathwayLabel } from "@/lib/sites/overview";
import { researchHref, siteHref } from "@/lib/sites/routes";
import type { SitePageData } from "./site-data";
import { SiteNotFound } from "./site-not-found";
import { CheckLaterPanel } from "./check-later";
import { LiveStage } from "./live-stage";
import { AdoptionProvider } from "./pathway-adopt";
import { ShareControl } from "./share";
import { StageTracker } from "./stage-tracker";

export type SitePageKey = "overview" | "quick" | "full" | "prior" | "research";

/** Shown instead of a site page when the site can't be loaded or read. */
export function SiteLoadProblem({ kind }: { kind: "missing" | "error" }) {
  if (kind === "missing") return <SiteNotFound />;
  return <Notice tone="error">Couldn&apos;t load this site. Refresh the page to try again.</Notice>;
}

/** Breadcrumb, while the site loads (it needs no data). */
export function SitesCrumb({ name, trail = [] }: { name?: string; trail?: string[] }) {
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
      {trail.map((t) => (
        <span key={t}>
          <span aria-hidden className="px-1.5">
            ›
          </span>
          <span>{t}</span>
        </span>
      ))}
    </nav>
  );
}

const areaText = (v: number | null, unit: string, accepted: boolean) =>
  v === null ? null : `${v.toLocaleString("en-AU")} ${unit}${accepted ? "" : " (unconfirmed)"}`;

/**
 * The site's header (A2 after preview): name with two small links (Overview,
 * and Research for Analysts and Admins: Viewers can't read research runs), key
 * facts, and the stage tracker as the one navigation between stages. Inside a
 * stage, only that stage's own navigation (Full feasibility's step rail). The
 * gates and stage moves are for editors only.
 */
export function SiteFrame({ data, current, crumb, children }: { data: SitePageData; current: SitePageKey; crumb?: string; children: ReactNode }) {
  const s = data.bundle.site;
  const facts = [
    areaText(s.site_area_m2, "m²", s.site_area_accepted !== false),
    s.frontage_m === null ? null : `${areaText(s.frontage_m, "m", s.frontage_accepted !== false)} frontage`,
    s.zone,
    s.council,
  ].filter(Boolean);
  const links: [SitePageKey, string, string][] = [
    ["overview", "Overview", siteHref(s.id)],
    ...(data.author ? ([["research", "Research", researchHref(s.id)]] as [SitePageKey, string, string][]) : []),
  ];
  const trail = current === "full" ? ["Full feasibility", ...(crumb ? [crumb] : [])] : current === "prior" ? ["Prior to offer"] : current === "quick" ? ["Quick screen"] : current === "research" ? ["Research"] : [];
  return (
    <LiveStage resolve={data.stage.resolve} gates={data.stage.gates} edit={data.editable ? { siteId: s.id, token: data.token } : null} opensFiles={data.mayEdit}>
    <AdoptionProvider view={data.adoption} siteId={s.id} token={data.token}>
    <article className="space-y-6">
      <div className="space-y-3">
        <SitesCrumb name={s.name} trail={trail} />
        {data.viewOnly && (
          <p role="status" className="rounded-md border-2 border-tan bg-tan/15 px-4 py-3 font-medium break-words" data-testid="view-only">
            {data.viewOnly}
          </p>
        )}
        <header className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h1 className="text-3xl font-semibold break-words sm:text-4xl">{s.name}</h1>
            <nav aria-label="Site pages" className="flex gap-1 text-sm" data-testid="site-links">
              {links.map(([key, label, href]) => (
                <Link
                  key={key}
                  href={href}
                  aria-current={key === current ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center px-2 font-medium underline-offset-4 ${key === current ? "underline decoration-tan decoration-2" : "text-olive/75 hover:text-olive hover:underline"}`}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>
          {s.address && s.address !== s.name && <p className="text-olive/80">{s.address}</p>}
          {facts.length > 0 && (
            <p className="text-sm text-olive/75" data-testid="site-facts">
              {facts.join(" · ")}
            </p>
          )}
          {data.createdBy && <p className="text-sm text-olive/75" data-testid="created-by">{`Created by ${data.createdBy}`}</p>}
          <ul className="flex flex-wrap items-center gap-2 text-sm" aria-label="Site details">
            {data.bundle.scenario && (
              <li className="rounded-full bg-olive/10 px-3 py-1" data-testid="site-type">
                {pathwayLabel(data.bundle.scenario.dev_type, data.adoption?.adopted?.label)}
              </li>
            )}
            {data.sharing ? (
              <li>
                <ShareControl siteId={s.id} view={data.sharing} />
              </li>
            ) : (
              <li className="rounded-full bg-olive/10 px-3 py-1">Shared with you</li>
            )}
          </ul>
          {!data.bundle.scenario && <Notice tone="info">This site has no scenario yet.</Notice>}
        </header>
        <StageTracker siteId={s.id} token={data.token} status={s.status} editable={data.mayEdit} page={current} archive={data.archive} />
        <CheckLaterPanel />
      </div>
      {children}
    </article>
    </AdoptionProvider>
    </LiveStage>
  );
}
