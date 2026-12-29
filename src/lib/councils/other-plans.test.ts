import { describe, expect, it } from "vitest";
import type { PlanLine } from "./plans.ts";
import { packById } from "../rules/packs.ts";
import { otherPlans, parseSettled, readSettled, withOtherPlans, type SettledPlan } from "./other-plans.ts";

const WHO = { by: "u", at: "2026-12-29T00:00:00Z" };
const HARBOUR = "Harbour Contributions Plan 2020";
const parse = (raw: object) => parseSettled({ title: HARBOUR, ...raw }, [HARBOUR], WHO);
const plan = (over: Partial<SettledPlan> = {}): SettledPlan => ({ title: HARBOUR, land: "the harbour precinct", suburbs: ["Easton"], url: null, none: null, ...WHO, ...over });
const line = (over: Partial<PlanLine> = {}): PlanLine => ({ documentId: null, title: HARBOUR, role: "other", by: "app", why: "", evidence: [], missing: true, land: "the harbour precinct", suburbs: ["Easton"], url: null, ...over });

describe("what a person says about a plan", () => {
  it("its land, tidied", () => {
    expect(parse({ suburbs: "Easton, easton\n Port  Easton", zones: "e2, MU1", land: "The precinct", url: "https://x.gov.au/p.pdf" })).toEqual({ ok: true, plan: { title: HARBOUR, land: "The precinct", suburbs: ["easton", "Port Easton"], part: false, zones: ["E2", "MU1"], url: "https://x.gov.au/p.pdf", none: null, ...WHO } });
  });
  it("only part of its suburbs, when ticked; kept in the pack and in its note", () => {
    const r = parse({ suburbs: "Easton", part: true });
    if (!r.ok) throw new Error(r.error);
    expect(r.plan.part).toBe(true);
    const { kept } = otherPlans([line({ by: "person", land: null, part: r.plan.part, suburbs: r.plan.suburbs })], []);
    expect(kept).toEqual([{ title: HARBOUR, land: null, suburbs: ["Easton"], part: true, url: null }]);
    expect(withOtherPlans(packById("RANDWICK")!, kept).gaps.join()).toMatch(/Harbour Contributions Plan 2020 \(part of Easton\)/);
  });
  it("suburbs are checked against the State's list and take its spelling", () => {
    const known = { inside: ["Easton"], near: ["Border"] };
    const said = (suburbs: string) => parseSettled({ title: HARBOUR, suburbs }, [HARBOUR], WHO, known);
    expect(said("easton, BORDER")).toMatchObject({ ok: true, plan: { suburbs: ["Easton", "Border"] } });
    expect(said("Easton, Eastom")).toEqual({ ok: false, error: "Eastom: not a suburb in or beside this council. Check the spelling." });
  });
  it("or why it has no bearing", () => expect(parse({ none: "Industrial land only" })).toMatchObject({ ok: true, plan: { none: "Industrial land only", suburbs: [] } }));
  it.each([[{ suburbs: "" }, /suburbs/], [{ none: " " }, /why/], [{ suburbs: "Easton", zones: "centre" }, /codes/], [{ suburbs: "Easton", url: "x.pdf" }, /https/], [{ title: "Another", suburbs: "Easton" }, /Reload/]])("%o is refused", (raw, why) => {
    expect(parse(raw)).toMatchObject({ ok: false, error: expect.stringMatching(why) });
  });
  it("anything malformed in the row is asked about again", () => expect(readSettled([plan(), { title: "x", suburbs: [] }, 3, null])).toEqual([plan()]));
});

describe("what goes into the pack", () => {
  it("another plan with its land, marked missing only where the app expected it and nobody has said", () => {
    expect(otherPlans([line()], []).kept).toEqual([{ title: HARBOUR, land: "the harbour precinct", suburbs: ["Easton"], url: null, missing: true }]);
    expect(otherPlans([line({ by: "person" })], []).kept[0]).not.toHaveProperty("missing");
    expect(otherPlans([line({ missing: false, documentId: "d" })], []).kept[0]).not.toHaveProperty("missing");
    // Its suburbs aren't known, so no site could be asked.
    expect(otherPlans([line({ suburbs: [] })], []).kept).toEqual([]);
  });
  it("one that doesn't apply, or is used, isn't another plan", () => {
    expect(otherPlans([line({ role: "not_applicable" }), line({ title: "Used Plan 2016", role: "used", missing: false })], [])).toMatchObject({ kept: [], dropped: [{ title: HARBOUR }] });
  });
  it("an update keeps what the current pack says, unless the plan is uploaded or a person says otherwise", () => {
    const base = [{ title: HARBOUR, land: null, suburbs: ["Easton"], part: true, url: null }];
    expect(otherPlans([line({ suburbs: ["Weston"] })], base).kept).toEqual(base);
    expect(otherPlans([line({ role: "used", missing: false, documentId: "d" })], base).kept).toEqual([]);
    expect(otherPlans([line({ role: "not_applicable", by: "person" })], base).kept).toEqual([]);
    expect(otherPlans([line({ by: "person", suburbs: ["Weston"] })], base).kept).toMatchObject([{ suburbs: ["Weston"] }]);
  });
});

describe("in the pack", () => {
  const RW = packById("RANDWICK")!;
  const kept = [{ title: HARBOUR, land: "the harbour precinct", suburbs: ["Easton"], url: null }];
  it("on each council levy's note and as a gap, once, however often it's published", () => {
    const once = withOtherPlans(RW, kept);
    const twice = withOtherPlans(once, kept);
    expect(twice).toEqual(once);
    expect(once.contributions.find((c) => c.id === "hpc")?.note).not.toMatch(/Harbour/);
    for (const c of once.contributions.filter((x) => x.id !== "hpc")) expect(c.note).toMatch(/Not for land under another plan: Harbour Contributions Plan 2020 \(the harbour precinct\)\.$/);
    expect(once.gaps.filter((g) => /Harbour/.test(g))).toHaveLength(1);
    expect(once.otherPlans).toEqual(kept);
  });
  it("gone again when no plan is left, and a pack with none is untouched", () => {
    expect(withOtherPlans(RW, [])).toBe(RW);
    const back = withOtherPlans(withOtherPlans(RW, kept), []);
    expect(back).toEqual({ ...RW, contributions: RW.contributions.map((c) => ({ ...c, note: c.id === "hpc" ? c.note : c.note.trim() })) });
  });
});
