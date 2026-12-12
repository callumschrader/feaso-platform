import { describe, expect, it } from "vitest";
import { buildEngineRequest } from "./engine-request";
import { pathwayLabel, sectionSummaries, verdictWhy } from "./overview";
import { evaluateSite } from "./results";
import { benchmarkBundle, CONTROLS, townhouseBundle } from "./test-bundle";
import { fieldHref, fullHref, legacyTabHref, quickHref, readFullTab, researchHref, checkAnchor, workHref } from "./routes";

const NOW = new Date("2026-12-12T00:00:00Z");
const line = (b: ReturnType<typeof benchmarkBundle>, key: string, canReadResearch = true) =>
  sectionSummaries(b, buildEngineRequest(b).inputs, { canReadResearch }).find((s) => s.key === key)!.line;

describe("sectionSummaries", () => {
  it("one line per section, in the mock-up's order", () => {
    const b = benchmarkBundle(1);
    expect(sectionSummaries(b, buildEngineRequest(b).inputs, { canReadResearch: true }).map((s) => s.title)).toEqual([
      "Planning and controls",
      "Product",
      "Sales",
      "Costs",
      "Finance and programme",
      "Research",
    ]);
  });

  it("planning: zone, height, FSR, min lot; unconfirmed values say so", () => {
    const b = benchmarkBundle(1, { site: { controls: { ...CONTROLS, maxFSR: { value: 0.5, source: "x", accepted: false } } } });
    const l = line(b, "planning");
    expect(l.startsWith("R2 Low Density · height")).toBe(true);
    expect(l).toContain("FSR 0.5:1 (unconfirmed)");
    expect(line(benchmarkBundle(1, { site: { zone: null } }), "planning").startsWith("Zone not entered")).toBe(true);
  });

  it("product, sales, costs, finance", () => {
    const b = benchmarkBundle(1);
    expect(line(b, "product")).toBe("2 × 4 bed · Attached side-by-side · Torrens · Standard");
    expect(line(b, "sales")).toMatch(/^\d+ comparables · \d+ used in price/);
    expect(line(b, "costs")).toMatch(/^Purchase \$[\d,]+ · build \$[\d,]+\/m²$/);
    expect(line(b, "finance")).toMatch(/^LVR \d+% · [\d.]+% · \d+ \+ \d+ \+ \d+ months$/);
    expect(line(townhouseBundle(), "product")).toMatch(/^4 × 4 bed · Terraces facing street · Strata/);
  });

  it("research: Viewers get a word only; others the run and the lookup dates", () => {
    const b = benchmarkBundle(1);
    expect(line(b, "research", false)).toBe("Researched");
    expect(line(b, "research")).toBe("Not researched yet");
    const at = "2026-12-10T01:00:00Z";
    const withRuns = { ...b, researchRun: { id: "r", status: "ok", started_at: at, finished_at: at, error: null, steps: {}, step_claude: {}, step_sales: {}, proposals: [], updated_at: at }, planning: { id: "p", status: "ok", started_at: at, finished_at: at, step_planning: {}, proposals: [], updated_at: at } };
    expect(sectionSummaries(withRuns, buildEngineRequest(b).inputs, { canReadResearch: true }).at(-1)!.line).toBe("Research run 10 Dec 2026 · planning lookup 10 Dec 2026");
  });
});

describe("verdictWhy", () => {
  it("explains a Marginal held by unconfirmed values (counted once each)", () => {
    const b = benchmarkBundle(1, { site: { frontage_accepted: false, checks: {} } });
    const r = evaluateSite(b, NOW);
    expect(verdictWhy(r, "full")).toBe("Held at Marginal by 1 unconfirmed value");
  });
  it("incomplete results, none, or the verdict's first reason", () => {
    expect(verdictWhy(null, "full")).toBeNull();
    const r = evaluateSite(benchmarkBundle(1, { site: { site_area_m2: null } }), NOW);
    expect(verdictWhy(r, "full")).toBe("Can't calculate yet: values are missing");
    const q = evaluateSite(benchmarkBundle(1), NOW);
    expect(verdictWhy(q, "quick")).toBe(q.quick!.reasons[0] ?? null);
  });
});

describe("pathwayLabel", () => {
  it("duplex shows as Dual occupancy (Package A); townhouses as Townhouses", () => {
    expect(pathwayLabel("duplex")).toBe("Dual occupancy");
    expect(pathwayLabel("townhouses")).toBe("Townhouses");
    expect(pathwayLabel(null)).toBe("—");
  });
});

describe("routes", () => {
  const id = "abc";
  it("builds each page's link", () => {
    expect(quickHref(id, "q-area")).toBe("/sites/abc/quick#q-area");
    expect(fullHref(id, "sales", "sales")).toBe("/sites/abc/full?tab=sales#sales");
    expect(researchHref(id)).toBe("/sites/abc/research");
    expect(workHref(id, "full")).toBe("/sites/abc/full?tab=site");
    expect(workHref(id, "quick")).toBe("/sites/abc/quick");
  });
  it("old ?tab= links go to their new home", () => {
    expect(legacyTabHref(id, "research")).toBe("/sites/abc/research");
    expect(legacyTabHref(id, "costs")).toBe("/sites/abc/full?tab=costs");
    expect(legacyTabHref(id, ["sales"])).toBe("/sites/abc/full?tab=sales");
    expect(legacyTabHref(id, undefined)).toBeNull();
    expect(legacyTabHref(id, "nonsense")).toBeNull();
  });
  it("reads the full tab, defaulting to Site & planning", () => {
    expect(readFullTab("finance")).toBe("finance");
    expect(readFullTab("research")).toBe("site");
    expect(readFullTab(undefined)).toBe("site");
  });
  it("field links: quick screen fields in quick mode, Site & planning otherwise", () => {
    expect(fieldHref(id, "quick", "frontage")).toBe("/sites/abc/quick#q-frontage");
    expect(fieldHref(id, "full", "frontage")).toBe("/sites/abc/full?tab=site#field-frontage");
    expect(fieldHref(id, "quick", "maxFSR")).toBe("/sites/abc/full?tab=site#field-maxFSR");
    expect(fieldHref(id, "full", "purchase")).toBe("/sites/abc/full?tab=costs#cost-purchase");
    expect(fieldHref(id, "full", "lotDp")).toBe("/sites/abc/full?tab=site#site-lot_dp");
    expect(fieldHref(id, "full", "check:Flood planning")).toBe(`/sites/abc/full?tab=site#${checkAnchor("Flood planning")}`);
    expect(checkAnchor("Heritage item or conservation area")).toBe("field-check-heritage-item-or-conservation-area");
  });
});
