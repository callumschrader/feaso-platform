/**
 * Every To resolve item's "Go to it" must land on something: an anchor, and an
 * element with that id on the page it names. Renders each Full feasibility
 * step (the editor and the read-only view) and the quick screen on the
 * server, as the page does, and looks for the id in the HTML. Items that
 * point to other pages (Research, Prior to offer, a document) are checked
 * against the ids those pages' source files set.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { evaluateSite } from "@/lib/sites/results";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { benchmarkBundle, CONTROLS } from "@/lib/sites/test-bundle";
import type { ResolveItem } from "@/lib/sites/to-resolve";
import { FULL_STEPS, type FullStep } from "@/lib/sites/routes";
import type { SiteBundle } from "@/lib/sites/types";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: () => {
    throw new Error("redirect");
  },
}));
// Server actions: never called while rendering.
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { SiteWorkspace } = await import("./workspace");
const { CostsPanel, FinancePanel, ProductPanel, SalesPanel, SitePanel } = await import("./panels");
const { LiveStage } = await import("./live-stage");
const { siteGates } = await import("@/lib/sites/gates");

const NOW = new Date("2026-12-22T00:00:00Z");
const AT = "2026-12-07T10:00:00.000Z";
const SOURCE = (s: string) => ({ source: s, sourceUrl: "https://portal.spatial.nsw.gov.au/x", accepted: false, runId: "run-1", at: AT });
const fact = (value: string | number) => ({ value, source: "NSW Planning Portal", sourceUrl: null, authority: "map", accepted: false, runId: "run-1", at: AT, by: null });

/** A site with every kind of site-step item open: researched values, checklist items, facts, controls and measurements unconfirmed. */
function unconfirmedSite(mode: "full" | "screening"): SiteBundle {
  const b = benchmarkBundle(1, {
    site: {
      status: mode,
      address: "43 Prince Edward Avenue, Earlwood",
      lot_dp: "1/DP12345",
      council: "Canterbury-Bankstown LEP 2023",
      pathway: "DA",
      lat: -33.92,
      lng: 151.13,
      frontage_accepted: false,
      frontage_source: "Placeholder",
      site_area_accepted: false,
      site_area_source: "Placeholder",
      controls: { ...CONTROLS, maxFSR: { value: 0.5, source: "Research", accepted: false } },
      checks: { "Flood planning area": { s: "Issue", n: "On the map", sev: "deal" } },
      field_meta: {
        location: SOURCE("NSW address point for 43 PRINCE EDWARD AVENUE EARLWOOD, 7 Dec 2026"),
        zone: SOURCE("NSW Planning Portal"),
        council: SOURCE("NSW Planning Portal"),
        lotDp: SOURCE("NSW cadastre"),
        pathway: SOURCE("Research"),
        permissibility: SOURCE("Research"),
        checks: { "Flood planning area": SOURCE("NSW Planning Portal") },
      },
      facts: { localProvisions: fact("Area 2"), lotSizeMap: fact(450), siteType: fact("interior") },
    },
    sales: benchmarkBundle(1).sales.map((s, i) => (i === 0 ? { ...s, source: "claude", accepted: false, licensed: true } : s)),
  });
  return { ...b, scenario: { ...b.scenario!, mode: mode === "full" ? "full" : "quick" } };
}

/** A site with gaps: no address, zone, permissibility or purchase price. */
function gapSite(): SiteBundle {
  return benchmarkBundle(1, { site: { address: null, zone: null, permissibility: null }, inputs: { purchase: undefined } });
}

const pending = (field: string, label: string) => ({ field, label, value: "R3", display: "R3", source: "NSW Planning Portal", sourceUrl: null, current: "R2", outcome: "pending" });

/** A site with flags: not researched, prohibited, failing standards (one with a variation), checklist allowances, a kept dwelling, differences to review, possible duplicates and a lookup (pathway). */
function flagSite(): SiteBundle {
  const sales = benchmarkBundle(1).sales;
  const b = benchmarkBundle(1, {
    site: {
      research_status: "none",
      permissibility: "Prohibited",
      frontage_m: 6,
      controls: { ...CONTROLS, maxHt: { value: 5, source: "LEP", accepted: true } },
      variations: { frontage: { clause: "cl 4.6", note: "Corner lot" } },
      checks: {
        "Bushfire prone land": { s: "Issue", n: "", sev: "allow" },
        "Contamination (previous uses)": { s: "Issue", n: "Old service station next door", sev: "allow", cost: 20000, months: 1, phase: "approval" },
      },
    },
    inputs: { scenario: "Sell one, keep one", purchase: 9_000_000 },
    sales: [...sales, { ...sales[0], id: "sale-dup" }],
  });
  return {
    ...b,
    planning: { id: "run-p", status: "ok", started_at: AT, finished_at: AT, step_planning: {}, proposals: [pending("zone", "Zone")] as never, updated_at: AT },
    researchRun: { id: "run-r", status: "ok", started_at: AT, finished_at: AT, error: null, steps: {}, step_claude: {}, step_sales: {}, proposals: [pending("zone", "Zone")] as never, updated_at: AT },
  };
}

/** A site with no sales and a value the engine refuses (no gap explains it): "Can't calculate". */
function engineSite(mode: "full" | "screening"): SiteBundle {
  const b = benchmarkBundle(1, { site: { status: mode }, inputs: { buildRate: -5 }, sales: [] });
  return { ...b, scenario: { ...b.scenario!, mode: mode === "full" ? "full" : "quick" } };
}

const SITES: [string, SiteBundle][] = [
  ["unconfirmed, full", unconfirmedSite("full")],
  ["unconfirmed, quick screen", unconfirmedSite("screening")],
  ["gaps", gapSite()],
  ["flags", flagSite()],
  ["no sales", benchmarkBundle(1, { sales: [], inputs: { priceOverride: 0 } })],
  ["engine, full", engineSite("full")],
  ["engine, quick screen", engineSite("screening")],
];

const resultsOf = (b: SiteBundle) => evaluateSite(b, NOW);
const TODAY = "2026-12-22";
const stageOf = (b: SiteBundle) => siteGates(b, resultsOf(b), TODAY);
const itemsOf = (b: SiteBundle) => stageOf(b).resolve.items;

function split(href: string): { path: string; anchor: string } {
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
function pageHtml(b: SiteBundle, path: string): string[] {
  pathname = path;
  const id = b.site.id;
  const results = resultsOf(b);
  const inputs = buildEngineRequest(b).inputs as Record<string, unknown>;
  const full = path.match(/\/full\/([a-z]+)$/);
  if (full?.[1] === "pathway") return [readFileSync(join(process.cwd(), "src/app/(app)/sites/[id]/pathway-step.tsx"), "utf8")];
  if (full) {
    const step = full[1] as FullStep;
    const editor = withLive(b, <SiteWorkspace bundle={b} token="t" view="full" step={step} results={results} source="saved" stale={false} planning={null} pathway={<div id="pathway-options" />} />);
    const panel = { bundle: b, inputs, proposedHeight: 8.5, results };
    const Panel = { site: SitePanel, product: ProductPanel, costs: CostsPanel, finance: FinancePanel, pathway: null, sales: null }[step];
    // As full/[step]/page.tsx: the read-only Finance step has the results section after the panel.
    const readOnly =
      step === "sales" ? withLive(b, <SalesPanel {...panel} canSeeLicensed />) : step === "finance" ? withLive(b, <><FinancePanel {...panel} /><section id="results" /></>) : Panel ? withLive(b, <Panel {...panel} />) : "";
    return readOnly ? [editor, readOnly] : [editor];
  }
  if (path === `/sites/${id}/quick`) return [withLive(b, <SiteWorkspace bundle={b} token="t" view="quick" step="site" results={results} source="saved" stale={false} planning={null} />)];
  throw new Error(`no renderer for ${path}`);
}

/** ids set literally in a page's own source files (Research, Prior to offer, a document review). */
function sourceIds(dir: string): Set<string> {
  const root = join(process.cwd(), "src/app/(app)/sites/[id]");
  const files = [...readdirSync(join(root, dir), { recursive: true }).map((f) => join(root, dir, String(f))), join(root, "planning-panel.tsx"), join(root, "research-panel.tsx"), join(root, "panels.tsx")].filter((f) => f.endsWith(".tsx"));
  const ids = new Set<string>();
  for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/\bid="([a-z0-9-]+)"/g)) ids.add(m[1]);
  return ids;
}

describe("To resolve: every Go to it lands on a row", () => {
  for (const [name, b] of SITES) {
    describe(name, () => {
      const items = itemsOf(b);
      const id = b.site.id;
      it("has items to check", () => expect(items.length).toBeGreaterThan(0));

      const cache = new Map<string, string[]>();
      const html = (path: string) => cache.get(path) ?? (cache.set(path, pageHtml(b, path)), cache.get(path)!);
      const otherPage = (path: string) => (path.startsWith(`/sites/${id}/research`) ? "research" : path.startsWith(`/sites/${id}/prior`) ? "prior" : null);

      for (const item of items as ResolveItem[]) {
        it(`${item.id} → ${item.href.replace(id, ":id")}`, () => {
          const { path, anchor } = split(item.href);
          expect(anchor, `${item.id} links to ${item.href} with no anchor`).not.toBe("");
          const other = otherPage(path);
          if (other) {
            expect(sourceIds(other).has(anchor) || sourceIds(other === "prior" ? "prior" : "research").has(anchor), `no id="${anchor}" on the ${other} page`).toBe(true);
            return;
          }
          const pages = html(path);
          const kinds = pages.length > 1 ? ["editor", "read-only view"] : ["editor"];
          const missing = kinds.filter((_, i) => !pages[i].includes(`id="${anchor}"`));
          expect(missing, `no id="${anchor}" on ${path.replace(id, ":id")}`).toEqual([]);
        });
      }
    });
  }

  it("lists every kind of item at least once across the sites", () => {
    const ids = SITES.flatMap(([, b]) => itemsOf(b).map((i) => i.id));
    const kinds = [
      "unconfirmed:siteArea", "unconfirmed:maxFSR", "unconfirmed:zone", "unconfirmed:location", "unconfirmed:check:", "unconfirmed:fact:", "unconfirmed:sale:",
      "gaps:address", "gaps:zone", "gaps:permissibility", "gaps:purchase", "gaps:engine:",
      "flags:check:", "flags:fail:", "flags:variation:", "flags:allowance:", "flags:permissibility", "flags:Address not yet", "flags:No sales evidence", "flags:Retained dwelling",
      "differences:planning:", "differences:research:", "duplicates:", "pathway:assessment",
    ];
    for (const k of kinds) expect(ids.some((i) => i.startsWith(k)), k).toBe(true);
  });

  it("the Location row has the map link, opening in a new tab, in the editor and the read-only view", () => {
    const b = SITES[0][1];
    const link = 'href="https://www.google.com/maps/search/?api=1&amp;query=-33.920000,151.130000" target="_blank" rel="noopener noreferrer"';
    for (const page of pageHtml(b, `/sites/${b.site.id}/full/site`)) {
      const row = page.slice(page.indexOf('id="field-location"'));
      expect(row.slice(0, row.indexOf("</details>"))).toContain(link);
    }
  });

  it("the step page puts the read-only results under #results", () => {
    expect(readFileSync(join(process.cwd(), "src/app/(app)/sites/[id]/full/[step]/page.tsx"), "utf8")).toContain('<section id="results"');
  });

  it("the Prior to offer anchors the money flags use exist", () => {
    const prior = sourceIds("prior");
    for (const a of ["contributions", "quotes", "lender-terms"]) expect(prior.has(a), a).toBe(true);
  });

  it("covers every full feasibility step's renderer", () => {
    for (const step of FULL_STEPS) expect(() => pageHtml(SITES[0][1], `/sites/${SITES[0][1].site.id}/full/${step}`)).not.toThrow();
  });
});
