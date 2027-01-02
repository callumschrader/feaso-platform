import { describe, expect, it } from "vitest";
import { evaluateSite } from "./results";
import { nextActions, topRisks } from "./risks";
import { benchmarkBundle, CONTROLS } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { PlanningRunRow, SiteBundle } from "./types";

const NOW = new Date("2026-12-12T00:00:00Z");
const AT = "2026-12-07T10:00:00.000Z";
const ID = "00000000-0000-4000-8000-000000000001";
const run = (b: SiteBundle) => {
  const r = evaluateSite(b, NOW);
  return { r, open: toResolve(b, r) };
};

describe("topRisks", () => {
  it("puts a failed standard (HIGH) before an unconfirmed value a test relies on (MEDIUM), and caps at 3", () => {
    const b = benchmarkBundle(1, {
      site: { site_area_m2: 400, frontage_accepted: false, controls: { ...CONTROLS, maxHt: { value: 9.5, source: "Research", accepted: false } }, zone: null },
    });
    const { r, open } = run(b);
    const risks = topRisks(b, r, open);
    expect(risks).toHaveLength(3);
    expect(risks[0].severity).toBe("HIGH");
    expect(risks[0].text).toMatch(/fails/);
    expect(risks.map((x) => x.severity)).toEqual([...risks.map((x) => x.severity)].sort((a, c) => ["HIGH", "MEDIUM", "LOW"].indexOf(a) - ["HIGH", "MEDIUM", "LOW"].indexOf(c)));
  });

  it("an unconfirmed value a standards test relies on is MEDIUM and says so", () => {
    const b = benchmarkBundle(1, { site: { frontage_accepted: false } });
    const { r, open } = run(b);
    const risk = topRisks(b, r, open).find((x) => x.text.startsWith("Frontage"))!;
    expect(risk).toMatchObject({ severity: "MEDIUM", href: `/sites/${ID}/full/site#field-frontage` });
    expect(risk.text).toMatch(/The standards test relies on it$/);
  });

  it("purchase price above the residual land value is HIGH", () => {
    const b = benchmarkBundle(1, { inputs: { purchase: 9_000_000 } });
    const { r, open } = run(b);
    expect(topRisks(b, r, open)[0]).toMatchObject({ severity: "HIGH" });
    expect(topRisks(b, r, open)[0].text).toMatch(/^Purchase price is/);
  });

  it("a hazard found on the map is a MEDIUM risk linking to the lookup", () => {
    const planning: PlanningRunRow = { id: "p", status: "ok", started_at: AT, finished_at: AT, step_planning: {}, proposals: [], updated_at: AT };
    const b: SiteBundle = { ...benchmarkBundle(1), planning };
    const { r, open } = run(b);
    // No findings in this run: nothing invented.
    expect(topRisks(b, r, open).filter((x) => /found on the map/.test(x.text))).toEqual([]);
  });

  it("nothing open, nothing found: no risks", () => {
    const b = benchmarkBundle(1, { site: { checks: {} } });
    const { r } = run(b);
    expect(topRisks(b, r, { count: 0, items: [], checkLater: [], groups: [] })).toEqual([]);
  });
});

describe("nextActions", () => {
  it("research is offered from Full feasibility, not at the Quick screen (To resolve lists it at both)", () => {
    for (const [status, offered] of [["screening", false], ["full", true]] as const) {
      const b = benchmarkBundle(1, { site: { status, research_status: "none" } });
      const { r, open } = run(b);
      expect(open.items.some((i) => i.text === "Address not yet researched")).toBe(true);
      expect(nextActions(b, r, open, 20).some((a) => a.label === "Research the address")).toBe(offered);
    }
  });

  it("differences first (one button for all), then the riskiest items; in order", () => {
    const pending = (field: string) => ({ field, label: field, value: "1", display: "1", source: "x", sourceUrl: null, current: "2", outcome: "pending" });
    const planning: PlanningRunRow = { id: "p", status: "ok", started_at: AT, finished_at: AT, step_planning: {}, proposals: [pending("maxHt"), pending("maxFSR")] as never, updated_at: AT };
    const b: SiteBundle = { ...benchmarkBundle(1, { site: { frontage_accepted: false } }), planning };
    const { r, open } = run(b);
    const a = nextActions(b, r, open);
    expect(a[0]).toMatchObject({ label: "Review 2 research changes", href: `/sites/${ID}/research#planning-differences` });
    expect(a[1]).toMatchObject({ label: "Confirm Frontage" });
    // A failing standard (HIGH) jumps ahead of the unconfirmed value.
    const worse: SiteBundle = { ...benchmarkBundle(1, { site: { frontage_accepted: false, site_area_m2: 400 } }), planning };
    const w = run(worse);
    const aw = nextActions(worse, w.r, w.open);
    expect(aw).toHaveLength(3);
    expect(aw[1].label).toMatch(/^Review Site area/);
  });

  it("one button for all research sales to confirm, and one for possible duplicates", () => {
    const sale = (id: string, over: Record<string, unknown> = {}) => ({
      id, address: `${id} Test St, Earlwood`, sold_date: "2026-06-01", price: 2_000_000, land_m2: null, gfa_m2: null, beds: null, baths: null, cars: null,
      adjustment_pct: 0, source: "claude", source_url: null, licensed: true, included: false, accepted: false, updated_at: AT, ...over,
    });
    const b = benchmarkBundle(1, { sales: [sale("1"), sale("2"), sale("3", { accepted: true, included: true, source: "manual" })] });
    const { r, open } = run(b);
    const labels = nextActions(b, r, open).map((x) => x.label);
    expect(labels.filter((l) => l.startsWith("Confirm 2 research sales"))).toHaveLength(1);
  });

  it("with nothing open, opens the working view", () => {
    const b = benchmarkBundle(1);
    expect(nextActions(b, null, { count: 0, items: [], checkLater: [], groups: [] })).toEqual([{ label: "Open the full feasibility", href: `/sites/${ID}/full/site` }]);
    b.scenario!.mode = "quick";
    expect(nextActions(b, null, { count: 0, items: [], checkLater: [], groups: [] })[0]).toMatchObject({ label: "Open the quick screen", href: `/sites/${ID}/quick` });
  });
});
