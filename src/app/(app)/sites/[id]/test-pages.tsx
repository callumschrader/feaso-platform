/**
 * Test helper: a site's pages as HTML, rendered on the server as the app does,
 * and whether a "Go to it" lands on them. The test file using it mocks
 * next/navigation with ./test-nav, and ./actions (never called while rendering).
 */
import { approvalsView } from "@/lib/sites/approvals-view";
import { packsOf } from "@/lib/rules/versions";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { siteGates } from "@/lib/sites/gates";
import { duplexBeds, readPlanningRun, ruleSiteOf, siteAreaOf } from "@/lib/sites/planning-view";
import { evaluateSite, type StoredResults } from "@/lib/sites/results";
import type { FullStep } from "@/lib/sites/routes";
import type { SiteBundle } from "@/lib/sites/types";
import { adoptionView } from "@/lib/sites/adopt";
import { councilChecks } from "@/lib/sites/pathways";
import { historyLines } from "@/lib/sites/pathway-history";
import { readResearchRun } from "@/lib/sites/research-run-view";
import { researchState } from "@/lib/sites/research-state";
import { AdoptionProvider } from "./pathway-adopt";
import { PathwayStep } from "./pathway-step";
import { PathwaysPanel } from "./pathways-panel";
import { ResearchRunPanel } from "./research-panel";
import { LiveStage } from "./live-stage";
import { CostsPanel, FinancePanel, ProductPanel, QuickInputs, SalesPanel, SitePanel } from "./panels";
import { PlanningPanel } from "./planning-panel";
import { AppraisalRow } from "./price-breakdown";
import { nav } from "./test-nav";
import { SiteWorkspace } from "./workspace";

export const NOW = new Date("2026-12-22T00:00:00Z");
const cached = new WeakMap<SiteBundle, StoredResults>();
export const resultsOf = (b: SiteBundle): StoredResults => cached.get(b) ?? (cached.set(b, evaluateSite(b, NOW)), cached.get(b)!);
export const TODAY = "2026-12-22";
export const stageOf = (b: SiteBundle) => siteGates(b, resultsOf(b), TODAY);

export function split(href: string): { path: string; anchor: string } {
  const i = href.indexOf("#");
  return i < 0 ? { path: href, anchor: "" } : { path: href.slice(0, i), anchor: href.slice(i + 1) };
}

function withLive(b: SiteBundle, node: React.ReactNode): string {
  const stage = stageOf(b);
  return renderToStaticMarkup(
    <LiveStage resolve={stage.resolve} gates={stage.gates}>
      {node}
    </LiveStage>,
  );
}

/** The HTML of one page, as an editor and as someone who can't edit (both get "Go to it"). */
export function pageHtml(b: SiteBundle, path: string): string[] {
  nav.pathname = path;
  const id = b.site.id;
  const results = resultsOf(b);
  const inputs = buildEngineRequest(b).inputs as Record<string, unknown>;
  const full = path.match(/\/full\/([a-z]+)$/);
  // As site-chrome.tsx and full/[step]/page.tsx: the real step, never its source (an id in a branch that isn't shown can't be landed on).
  const pathwayStep = (editable: boolean) => {
    const stage = stageOf(b);
    const view = adoptionView(b, stage.evaluation, { editable });
    return (
      <AdoptionProvider view={view} siteId={id} token="t">
        <PathwayStep siteId={id} devType={b.scenario?.dev_type ?? null} stage={stage} author adopted={view?.adopted?.label ?? null} history={historyLines(b)} approvals={{ view: approvalsView(b, stage.evaluation, "2027-02-15"), token: "t", today: "2027-02-15", editable: true }} />
      </AdoptionProvider>
    );
  };
  if (full) {
    const step = full[1] as FullStep;
    // As full/[step]/page.tsx: the Sales step's appraisal section.
    const appraisal = <AppraisalRow bundle={b} people={{}} />;
    const editor = withLive(b, <SiteWorkspace bundle={b} token="t" view="full" step={step} results={results} source="saved" stale={false} planning={null} pathway={step === "pathway" ? pathwayStep(true) : null} appraisal={appraisal} />);
    const panel = { bundle: b, inputs, proposedHeight: 8.5, results };
    const Panel = { site: SitePanel, product: ProductPanel, costs: CostsPanel, finance: FinancePanel, pathway: null, sales: null }[step];
    // As full/[step]/page.tsx: the read-only Finance step has the results section after the panel.
    const readOnly =
      step === "pathway" ? withLive(b, pathwayStep(false)) : step === "sales" ? withLive(b, <><SalesPanel {...panel} canSeeLicensed />{appraisal}</>) : step === "finance" ? withLive(b, <><FinancePanel {...panel} /><section id="results" /></>) : Panel ? withLive(b, <Panel {...panel} />) : "";
    return readOnly ? [editor, readOnly] : [editor];
  }
  if (path === `/sites/${id}/quick`) {
    // As quick/page.tsx: the planning lookup's panel comes with it, for the editor and the read-only view alike.
    const planning = (editable: boolean) => <PlanningPanel siteId={id} token="t" view={readPlanningRun(b.planning, packsOf(b), undefined, siteAreaOf(b.site), duplexBeds(b), ruleSiteOf(b))} editable={editable} hasAddress={!!b.site.address?.trim()} />;
    return [
      withLive(b, <SiteWorkspace bundle={b} token="t" view="quick" step="site" results={results} source="saved" stale={false} planning={planning(true)} />),
      withLive(b, <>{planning(false)}<QuickInputs bundle={b} inputs={inputs} proposedHeight={8.5} results={results} /><aside id="results" /></>),
    ];
  }
  if (path === `/sites/${id}/research`) {
    // As research/page.tsx.
    return [true, false].map((editable) =>
      withLive(
        b,
        <>
          <PlanningPanel siteId={id} token="t" view={readPlanningRun(b.planning, packsOf(b), undefined, siteAreaOf(b.site), duplexBeds(b), ruleSiteOf(b))} editable={editable} hasAddress={!!b.site.address?.trim()} />
          <PathwaysPanel evaluation={stageOf(b).evaluation} />
          <ResearchRunPanel siteId={id} token="t" view={readResearchRun(b.researchRun ?? null, b.sales)} editable={editable} hasAddress={!!b.site.address?.trim()} council={councilChecks(b)} available lookupAgeDays={null} state={researchState(b, { author: true, editable, now: NOW })} early={b.site.status === "screening"} spend={editable ? { message: null, blocked: false, isAdmin: false } : null} legacy={null} />
        </>,
      ),
    );
  }
  throw new Error(`no renderer for ${path}`);
}

const idsOf = new Map<string, Set<string>>();
/** ids set literally in Prior to offer's source files: its page loads its own rows, so it isn't rendered here. */
export function sourceIds(dir: string): Set<string> {
  const was = idsOf.get(dir);
  if (was) return was;
  const root = join(process.cwd(), "src/app/(app)/sites/[id]");
  const files = [...readdirSync(join(root, dir), { recursive: true }).map((f) => join(root, dir, String(f))), join(root, "planning-panel.tsx"), join(root, "research-panel.tsx"), join(root, "panels.tsx")].filter((f) => f.endsWith(".tsx"));
  const ids = new Set<string>();
  for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/\bid="([a-z0-9-]+)"/g)) ids.add(m[1]);
  idsOf.set(dir, ids);
  return ids;
}

/** Why a "Go to it" doesn't land, or null when it does. Pages are rendered once per site. */
export function landing(b: SiteBundle): (href: string) => string | null {
  const id = b.site.id;
  const pages = new Map<string, string[]>();
  return (href) => {
    const { path, anchor } = split(href);
    // A document's review is a page of its own.
    if (/\/prior\/[^/]+$/.test(path)) return null;
    if (!anchor) return `${href} has no anchor`;
    const other = path === `/sites/${id}/prior` ? "prior" : null;
    if (other) return sourceIds(other).has(anchor) ? null : `no id="${anchor}" on the ${other} page`;
    if (!pages.has(path)) pages.set(path, pageHtml(b, path));
    const missing = pages.get(path)!.flatMap((html, i) => (html.includes(`id="${anchor}"`) ? [] : [i ? "read-only view" : "editor"]));
    return missing.length ? `no id="${anchor}" on ${path.replace(id, ":id")} (${missing.join(", ")})` : null;
  };
}
