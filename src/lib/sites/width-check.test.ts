import { describe, expect, it } from "vitest";
import { benchmarkBundle } from "./test-bundle";
import { siteGates } from "./gates";
import { evaluateSite } from "./results";
import { toResolve } from "./to-resolve";
import { widthProblem } from "./width-check";
import type { Json, SiteBundle, SiteRow } from "./types";

const fact = (value: unknown, authority = "cadastre", accepted = true) => ({ value, source: "x", authority, accepted });
const MAP = { widthAtBuildingLine: fact([{ setbackM: 3, widthM: 6.25 }, { setbackM: 4.5, widthM: 6.24 }]), frontages: fact([{ road: "A ST", role: "primary", lengthM: 6.1 }]) };
const site = (area: number, frontage: number, facts: object = {}, more: Partial<SiteRow> = {}): SiteBundle => {
  const b = benchmarkBundle(0);
  return { ...b, site: { ...b.site, site_area_m2: area, frontage_m: frontage, site_area_accepted: true, frontage_accepted: true, facts: facts as Json, ...more } };
};

describe("whether the width can be relied on", () => {
  it("188 m² with a confirmed 12.5 m, mapped at 6.24 m: caught by its depth and by the map", () => {
    const p = widthProblem(site(188, 12.5, MAP))!;
    expect(p).toContain("188 m² over a 12.5 m frontage makes the site only 15 m deep");
    expect(p).toContain("the map measures 6.1 m (street frontage) and 6.24 m (width at the building line)");
    expect(widthProblem(site(188, 12.5))).toMatch(/15 m deep$/);
  });
  it("corrected, it's fine", () => {
    expect(widthProblem(site(183.3, 6.095, MAP))).toBeNull();
  });
  it("more than 20% from the map is flagged, 20% isn't", () => {
    const w = (m: number) => ({ widthAtBuildingLine: fact([{ setbackM: 4.5, widthM: m }]) });
    expect(widthProblem(site(400, 12, w(10)))).toBeNull();
    expect(widthProblem(site(400, 12.01, w(10)))).toMatch(/the map measures 10 m/);
    expect(widthProblem(site(400, 8, w(10)))).toBeNull();
    expect(widthProblem(site(400, 7.99, w(10)))).not.toBeNull();
  });
  it("20 to 80 m deep is ordinary, and a townhouse site can be 150 m", () => {
    expect([widthProblem(site(200, 10)), widthProblem(site(800, 10))]).toEqual([null, null]);
    expect(widthProblem(site(199, 10))).toMatch(/only 19\.9 m deep/);
    const deep = site(810, 10);
    expect(widthProblem(deep)).toMatch(/makes the site 81 m deep/);
    expect(widthProblem({ ...deep, scenario: { ...deep.scenario!, dev_type: "townhouses" } })).toBeNull();
  });
  it("a deposited plan or survey settles the width, and the depth once the area has one too", () => {
    const plan = { ...MAP, frontage: fact(12.5, "plan") };
    expect(widthProblem(site(188, 12.5, plan))).toMatch(/15 m deep$/);
    expect(widthProblem(site(188, 12.5, { ...plan, siteArea: fact(188, "plan") }))).toBeNull();
    // Not while it's unticked, nor for an earlier figure.
    expect(widthProblem(site(188, 12.5, { ...plan, siteArea: fact(188, "plan") }, { frontage_accepted: false }))).not.toBeNull();
    expect(widthProblem(site(188, 13, { ...plan, siteArea: fact(188, "plan") }))).not.toBeNull();
  });
  it("blocks the full gate, where it can be settled, and is only listed on the Quick screen", () => {
    const b = site(188, 12.5, MAP);
    const { gates } = siteGates(b, evaluateSite(b), "2027-01-02");
    expect(gates.quick.items.find((i) => i.id === "quick.areaFrontage")!.state).toBe("done");
    expect(gates.quick.later.map((i) => i.id)).toContain("flags:width");
    expect(gates.full.items.find((i) => i.id === "full.unconfirmed")!.items.map((i) => i.id)).toContain("flags:width");
  });
  it("nothing to say without a frontage, and To resolve points at it", () => {
    expect(widthProblem(site(188, 0))).toBeNull();
    const b = site(188, 12.5, MAP);
    expect(toResolve(b, null).items.find((i) => i.id === "flags:width")).toMatchObject({ status: "Flag", field: "frontage", href: expect.stringContaining("field-frontage") });
  });
});
