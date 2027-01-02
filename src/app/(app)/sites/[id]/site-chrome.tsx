import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Notice } from "@/components/ui";
import { pathwayLabel } from "@/lib/sites/overview";
import { continueTo } from "@/lib/sites/continue";
import { researchState, type ResearchState } from "@/lib/sites/research-state";
import { claudeConfigured } from "@/lib/research/client.server";
import { loadSpendNotice } from "@/components/spend-notice";
import type { SitePageData } from "./site-data";
import { SiteNotFound } from "./site-not-found";
import { CheckLaterPanel } from "./check-later";
import { LiveStage } from "./live-stage";
import { AdoptionProvider } from "./pathway-adopt";
import { ResearchBanner } from "./research-banner";
import { ShareControl } from "./share";
import { SiteTabs } from "./site-tabs";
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

/** Where research stands. Only the banner needs the budget, so only it asks; its button waits for the answer. */
function ResearchSlot({ data, state, onResearch }: { data: SitePageData; state: ResearchState; onResearch: boolean }) {
  const s = data.bundle.site;
  // A new run, or its end, starts the component again.
  const key = `${state.running?.runId ?? ""}:${state.show}`;
  const props = { siteId: s.id, state, onResearch, available: claudeConfigured(), hasAddress: !!s.address?.trim() };
  if (state.show !== "banner" || onResearch) return <ResearchBanner key={key} {...props} spend={null} />;
  return (
    <Suspense fallback={<ResearchBanner {...props} spend={null} />}>
      <BannerWithBudget key={key} {...props} orgId={data.user.membership.orgId} isAdmin={data.role === "admin"} />
    </Suspense>
  );
}

async function BannerWithBudget({ orgId, isAdmin, ...props }: Omit<Parameters<typeof ResearchBanner>[0], "spend"> & { orgId: string; isAdmin: boolean }) {
  const spend = await loadSpendNotice(orgId);
  return <ResearchBanner {...props} spend={{ ...spend, isAdmin }} />;
}

/**
 * The site's header: name and key facts, the two tabs (Overview, and Research
 * for Analysts and Admins: Viewers can't read research runs), where research
 * stands, and the stage tracker as the one navigation between stages. Inside a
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
  const research = researchState(data.bundle, { author: data.author, editable: data.editable });
  const go = current === "overview" ? continueTo(s.id, s.status, data.stage.resolve, data.editable ? data.stage.gates : null) : null;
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
          <h1 className="text-3xl font-semibold break-words sm:text-4xl">{s.name}</h1>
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
        <SiteTabs siteId={s.id} current={current} research={data.author ? research.badge : null} />
        {go && (
          <Link href={go.href} className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-olive px-5 py-2 text-lg font-semibold text-cream hover:bg-olive/90" data-testid="continue">
            <span>{`Continue: ${go.label}`}</span>
            <span aria-hidden>›</span>
          </Link>
        )}
        <ResearchSlot data={data} state={research} onResearch={current === "research"} />
        <StageTracker siteId={s.id} token={data.token} status={s.status} editable={data.mayEdit} page={current} archive={data.archive} />
        <CheckLaterPanel />
      </div>
      {children}
    </article>
    </AdoptionProvider>
    </LiveStage>
  );
}
