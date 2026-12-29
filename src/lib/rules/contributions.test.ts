import { describe, expect, it } from "vitest";
import { chargedPack, leviedOn, PACK_PLAN, planView } from "./contributions";
import { packById, PACKS } from "./packs";
import type { Contribution, OtherPlan, RulePack } from "./types";
import { packIssues } from "./validate";

const row = (id: string, area: Contribution["area"], over: Partial<Contribution> = {}): Contribution => ({ id, label: id, ...(area ? { area } : {}), perAdditionalDwelling: 10_000, status: "Confirmed", checked: "2026-12-29", note: "", ...over });
const HPC = row("hpc", undefined, { perAdditionalDwelling: 13_000, status: "VERIFY" });
const EAST = { name: "East", suburbs: ["Easton", "Port Easton"] };
const WEST = { name: "West", suburbs: ["Westville", "Border"] };
const PRECINCT = { name: "Precinct", suburbs: ["Border"], part: true as const };
const OTHER: OtherPlan = { title: "Harbour Plan 2020", land: "the harbour precinct", suburbs: ["Easton"], url: "https://x.gov.au/a.pdf" };
const pack = (contributions: Contribution[], otherPlans?: OtherPlan[]): RulePack => ({ ...structuredClone(packById("RANDWICK")!), id: "MADEUP", name: "Madeup", contributions, ...(otherPlans ? { otherPlans } : {}) });
const SPLIT = pack([row("levy", EAST), row("levy_2", WEST, { perAdditionalDwelling: 20_000 }), row("levy_3", PRECINCT, { perAdditionalDwelling: 30_000 }), HPC]);
const at = (suburb: string | null, zone = "R2") => ({ suburb, zone });
const total = (p: RulePack, suburb: string | null, answer: Parameters<typeof planView>[2] = null) => leviedOn(chargedPack(p, planView(p, at(suburb), answer)?.charged), 1_000_000).total;

describe("a pack with one plan for the whole council", () => {
  it.each(PACKS.filter((p) => p.kind === "council").map((p) => [p.id, p] as const))("%s: nothing to choose, and the same contributions as before", (_, p) => {
    expect(planView(p, at("Easton"), null)).toBeNull();
    expect(chargedPack(p, undefined)).toBe(p);
    const fixed = p.contributions.reduce((n, c) => n + (c.perAdditionalDwelling ?? 0), 0);
    expect(leviedOn(p, null)).toMatchObject({ fixed, total: fixed, dearerOf: [], plan: null, rows: p.contributions });
    // Randwick's 1% on $1m; a fixed amount for each additional dwelling elsewhere.
    expect(leviedOn(p, 1_000_000).total).toBe(p.id === "RANDWICK" ? 10_000 + fixed : fixed);
  });
});

describe("several plans, by suburb", () => {
  it("one plan covers the whole suburb: used, with nothing to ask", () => {
    expect(planView(SPLIT, at("PORT EASTON"), null)).toMatchObject({ charged: { areas: ["East"], elsewhere: false }, by: "suburb", chosen: { label: "East" }, open: null });
    expect(total(SPLIT, "Easton")).toBe(23_000);
  });
  it("two may apply: the dearer one until a person checks, then theirs", () => {
    const v = planView(SPLIT, at("Border"), null)!;
    expect(v).toMatchObject({ charged: { areas: ["West", "Precinct"] }, chosen: null, open: expect.stringMatching(/West and Precinct may each apply in Border/) });
    expect(leviedOn(chargedPack(SPLIT, v.charged), null)).toMatchObject({ total: 43_000, plan: "Precinct", dearerOf: ["West", "Precinct"] });
    expect(total(SPLIT, "Border", { plan: "area:West", suburb: "Border" })).toBe(33_000);
  });
  it("two additional dwellings double the amount for each, and a house pays only a levy", () => {
    expect(leviedOn(chargedPack(SPLIT, { areas: ["East"], elsewhere: false }), null, 2).total).toBe(46_000);
    expect(leviedOn(pack([row("levy", undefined, { perAdditionalDwelling: null, percentOfCost: [{ percent: 1 }] }), HPC]), 500_000, 0).total).toBe(5_000);
  });
  it("only part of the suburb is covered: the plan is used, but asked about", () => {
    const p = pack([row("levy", EAST), row("levy_2", PRECINCT)]);
    expect(planView(p, at("Border"), null)).toMatchObject({ charged: { areas: ["Precinct"] }, open: expect.stringMatching(/only part of Border/) });
  });
  it("in none, or the suburb isn't known: the dearest, and asked", () => {
    expect(planView(SPLIT, at("Faraway"), null)?.open).toMatch(/none of the plans in these rules lists Faraway/);
    expect(planView(SPLIT, at(null), null)?.open).toMatch(/suburb isn't known/);
    expect([total(SPLIT, "Faraway"), total(SPLIT, null)]).toEqual([43_000, 43_000]);
  });
  it("an answer is asked again when the suburb changes or a later version drops the plan", () => {
    expect(planView(SPLIT, at("Border"), { plan: "area:West", suburb: "Easton" })?.open).toBeTruthy();
    expect(planView(SPLIT, at("Border"), { plan: "area:North", suburb: "Border" })?.open).toBeTruthy();
    expect(planView(SPLIT, at("border"), { plan: "area:Precinct", suburb: "Border" })).toMatchObject({ by: "person", open: null });
  });
});

describe("land under a plan the pack doesn't hold", () => {
  const p = pack([row("levy", undefined), HPC], [OTHER, { ...OTHER, title: "Centre Plan", zones: ["E2"] }]);
  it("is asked about, on the pack's own plan until then", () => {
    const v = planView(p, at("Easton"), null)!;
    expect(v.open).toMatch(/Harbour Plan 2020, which these rules don't hold/);
    expect(v.others.map((o) => [o.title, o.ruledOut])).toEqual([["Harbour Plan 2020", false], ["Centre Plan", true]]);
    expect(total(p, "Easton")).toBe(23_000);
  });
  it("confirmed: the council's amount is left out, the State's stays", () => {
    expect(planView(p, at("Easton"), { plan: "other:Harbour Plan 2020", suburb: "Easton" })).toMatchObject({ charged: { areas: [], elsewhere: true }, open: null });
    expect(total(p, "Easton", { plan: "other:Harbour Plan 2020", suburb: "Easton" })).toBe(13_000);
    expect(total(p, "Easton", { plan: PACK_PLAN, suburb: "Easton" })).toBe(23_000);
  });
  it("only part of the suburb: asked, on the pack's own plan until then; all of it: that plan, with nothing to ask", () => {
    const covers = (part?: boolean) => pack([row("levy", undefined), HPC], [{ ...OTHER, ...(part === undefined ? {} : { part }) }]);
    expect(planView(covers(true), at("Easton"), null)).toMatchObject({ charged: { elsewhere: false }, chosen: null, open: expect.stringMatching(/covers only part of Easton/) });
    expect(planView(covers(false), at("easton"), null)).toMatchObject({ charged: { areas: [], elsewhere: true }, chosen: { key: "other:Harbour Plan 2020" }, by: "suburb", open: null });
    expect([total(covers(true), "Easton"), total(covers(false), "Easton"), total(covers(false), "Westville")]).toEqual([23_000, 13_000, 23_000]);
    // Nobody said how much (a version from before the question): asked, never assumed.
    expect(planView(covers(), at("Easton"), null)).toMatchObject({ charged: { elsewhere: false }, open: expect.stringMatching(/some land in Easton/) });
    // A person's answer still wins, and an unknown suburb is still asked.
    expect(planView(covers(false), at("Easton"), { plan: PACK_PLAN, suburb: "Easton" })).toMatchObject({ charged: { elsewhere: false }, by: "person" });
    expect(planView(covers(false), at(null), null)?.open).toBeTruthy();
    // One of the pack's own plans lists the suburb too: two claims, so asked.
    expect(planView(pack([row("levy", EAST)], [{ ...OTHER, part: false }]), at("Easton"), null)?.open).toMatch(/East and Harbour Plan 2020 may each apply/);
  });
  it("ruled out by the zone, or another suburb: nothing to ask", () => {
    const centre = pack([row("levy", undefined), HPC], [{ ...OTHER, zones: ["E2"] }]);
    expect(planView(centre, at("Easton"), null)).toMatchObject({ open: null, by: "suburb", chosen: { key: PACK_PLAN } });
    expect(planView(centre, at("Easton", "E2"), null)?.open).toBeTruthy();
    expect(planView(centre, at(null), null)?.open).toBeNull();
    expect(planView(p, at("Westville"), null)).toMatchObject({ open: null, others: [] });
  });
  it("needs its suburbs before the pack is valid", () => {
    const issues = (o: Partial<OtherPlan>) => packIssues({ ...p, otherPlans: [{ ...OTHER, ...o }] }, [...PACKS.map((x) => x.id), "MADEUP"]);
    expect(issues({})).toEqual([]);
    expect(issues({ suburbs: [] }).join()).toMatch(/name and suburbs/);
    expect(issues({ url: "x.pdf" }).join()).toMatch(/https/);
    expect(issues({ zones: [] }).join()).toMatch(/zones/);
    expect(packIssues({ ...p, newer: [] }, PACKS.map((x) => x.id)).join()).toMatch(/kept apart/);
  });
});
