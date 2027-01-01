import { describe, expect, it } from "vitest";
import { continueTo } from "./continue";
import { siteGates } from "./gates";
import { evaluateSite } from "./results";
import { fullHref, stepCounts } from "./routes";
import { benchmarkBundle } from "./test-bundle";
import type { ToResolve } from "./to-resolve";
import type { SiteBundle } from "./types";

const ID = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-12T00:00:00Z");
const go = (b: SiteBundle, editor = true, resolve?: ToResolve) => {
  const s = siteGates(b, evaluateSite(b, NOW), "2026-12-12");
  return continueTo(ID, b.site.status, resolve ?? s.resolve, editor ? s.gates : null);
};
const NONE: ToResolve = { count: 0, items: [], checkLater: [], groups: [] };

describe("Continue", () => {
  it("Full feasibility: the first step with something open", () => {
    const b = benchmarkBundle(1, { site: { frontage_accepted: false } });
    const s = siteGates(b, evaluateSite(b, NOW), "2026-12-12");
    expect(stepCounts(s.resolve.items).site).toBeGreaterThan(0);
    for (const editor of [true, false]) expect(go(b, editor)).toEqual({ label: "Full feasibility → Site and planning", href: `/sites/${ID}/full/site` });
    const sales = { ...s.resolve, items: s.resolve.items.slice(0, 1).map((i) => ({ ...i, field: "sales" })) };
    expect(go(b, true, sales)).toEqual({ label: "Full feasibility → Sales", href: fullHref(ID, "sales") });
  });

  it("every step clear: what else holds the gate, else the review", () => {
    const b = benchmarkBundle(1, { site: { research_status: "none" }, sales: [], inputs: { priceOverride: 0 } });
    const gates = siteGates(b, evaluateSite(b, NOW), "2026-12-12").gates;
    const only = (id: string | null) => ({ ...gates, full: { ...gates.full, items: gates.full.items.map((i) => ({ ...i, state: i.id === id ? ("open" as const) : ("done" as const) })) } });
    expect(continueTo(ID, "full", NONE, only("full.research"))).toEqual({ label: "Full feasibility → Research", href: `/sites/${ID}/research#research` });
    expect(continueTo(ID, "full", NONE, only("full.sales"))).toEqual({ label: "Full feasibility → Sales", href: `/sites/${ID}/full/sales#sales` });
    for (const g of [only(null), null]) expect(continueTo(ID, "full", NONE, g)).toEqual({ label: "Full feasibility → Finance and review", href: `/sites/${ID}/full/finance` });
  });

  it("Quick screen: its first open item, always on the quick screen", () => {
    const at = benchmarkBundle(1, { site: { status: "screening", zone: null, site_area_m2: null } });
    const blank = { ...at, scenario: { ...at.scenario!, mode: "quick" } };
    expect(go(blank)!.label).toBe("Quick screen");
    expect(go(blank)!.href).toMatch(new RegExp(`^/sites/${ID}/quick#`));
    expect(go(blank, false)).toEqual({ label: "Quick screen", href: `/sites/${ID}/quick` });
  });

  it("Prior to offer: the first section its gate waits for; a reader just the page", () => {
    const b = benchmarkBundle(1, { site: { status: "prior_to_offer" } });
    expect(go(b)).toEqual({ label: "Prior to offer → Documents", href: `/sites/${ID}/prior#documents` });
    expect(go(b, false)).toEqual({ label: "Prior to offer", href: `/sites/${ID}/prior` });
  });

  it("Offer made: the offer pack, for those who can see it; nothing once it's over", () => {
    expect(go(benchmarkBundle(1, { site: { status: "offer" } }))).toEqual({ label: "Offer made → Offer pack", href: `/sites/${ID}/prior#offer-pack` });
    expect(go(benchmarkBundle(1, { site: { status: "offer" } }), false)).toBeNull();
    for (const status of ["acquired", "not_proceeding"]) expect(go(benchmarkBundle(1, { site: { status } }))).toBeNull();
  });
});
