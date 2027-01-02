import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import type { PathwayEvaluation } from "../pathways/types";
import { PACKS } from "../rules/packs";
import { adoptPreviews, certificateKeys, planAdopt, planUndo } from "./adopt";
import { adoptedOf } from "./adopted";
import { approvalExtras, planApproval, readFloodCertification, readLodgement, readVariationCertificate, type ApprovalKey } from "./approvals";
import { approvalsView } from "./approvals-view";
import { buildEngineRequest } from "./engine-request";
import { offerConditions } from "./offer-conditions";
import { pathwayAssessment, pathwayDrift, pathwayEvaluation } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite, requestHash, verdictFor } from "./results";
import { benchmarkBundle, sized } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const TODAY = "2027-03-20";
const ctx = { userId: "u1", at: "2027-03-20T02:00:00.000Z", today: TODAY };
const save = (b: SiteBundle, key: ApprovalKey, raw: unknown) => {
  const p = planApproval(b, key, raw, ctx);
  if (!p.ok) throw new Error(p.errors.join("; "));
  return p.bundle;
};
const errors = (key: ApprovalKey, raw: unknown, today = TODAY) => {
  const p = planApproval(benchmarkBundle(0), key, raw, { ...ctx, today });
  return p.ok ? [] : p.errors;
};
const BOTH = ["cl 3B.8(2)", "cl 3B.18(5)"];
const approved = { outcome: "approved", date: "2027-03-15", standards: BOTH, conditions: "" };

describe("recording the answers", () => {
  it("an application is lodged by today, or planned from today", () => {
    expect(readLodgement(save(benchmarkBundle(0), "lodgement", { application: "CDC", date: "2027-01-31" }))).toEqual({ application: "CDC", date: "2027-01-31", planned: false });
    expect(errors("lodgement", { application: "DA", date: "2027-03-21" })).toEqual([expect.stringMatching(/can't have been lodged in the future/)]);
    expect(errors("lodgement", { application: "DA", date: "2027-03-19", planned: true })).toEqual([expect.stringMatching(/can't be in the past/)]);
    expect(errors("lodgement", { application: "DA", date: "2027-02-30" })).toEqual(["Give the day"]);
    expect(errors("lodgement", { application: "DA", date: "2037-02-20", planned: true })).toHaveLength(1);
    expect(errors("lodgement", {})).toHaveLength(2);
  });

  it("a variation certificate: at most 3 standards, from 1 Feb 2027, and width never without parking", () => {
    expect(readVariationCertificate(save(benchmarkBundle(0), "variationCertificate", approved))).toEqual({ outcome: "approved", date: "2027-03-15", standards: BOTH, conditions: null });
    expect(errors("variationCertificate", { ...approved, standards: [...BOTH, "trees", "pools"] })).toEqual([expect.stringMatching(/at most 3/)]);
    expect(errors("variationCertificate", { ...approved, date: "2027-01-20" })).toEqual([expect.stringMatching(/before 1 Feb 2027/)]);
    expect(errors("variationCertificate", { ...approved, standards: ["cl 3B.8(2)"] })).toEqual([expect.stringMatching(/both the width and the parking/)]);
    expect(errors("variationCertificate", { ...approved, standards: ["cl 3B.10"] })).toEqual(["Tick the standards it covers"]);
  });

  it("deemed approval is never assumed: it needs the fee's day, who holds the CDC, and the time to have run out", () => {
    const deemed = { ...approved, outcome: "deemed", date: "2027-03-16", feePaid: "2027-03-01", holder: "certifier" };
    expect(errors("variationCertificate", deemed)).toEqual([]);
    expect(errors("variationCertificate", { ...deemed, holder: "council" })).toEqual([expect.stringMatching(/20 days/)]);
    expect(errors("variationCertificate", { ...deemed, feePaid: "", holder: "" })).toHaveLength(2);
  });

  it("contact details never stay in the conditions: Viewers can read them", () => {
    const b = save(benchmarkBundle(0), "variationCertificate", { ...approved, conditions: "Fence to the east, call 0412 345 678 or a@b.com" });
    expect(readVariationCertificate(b)!.conditions).toMatch(/Fence to the east/);
    expect(JSON.stringify(b.site.facts)).not.toMatch(/0412|a@b\.com/);
  });

  it("flood certification answers all five, and anything unread is not stated", () => {
    const answers = { storage: "clear", floodway: "clear", flowPath: "clear", highHazard: "clear", highRisk: "not stated" };
    const b = save(benchmarkBundle(0), "floodCertification", { by: "council", date: "2027-03-01", answers });
    expect(readFloodCertification(b)!.answers).toEqual(answers);
    expect(errors("floodCertification", { by: "council", date: "2027-03-01", answers: { storage: "clear" } })).toEqual(["Answer all five categories"]);
    const odd = { ...b, site: { ...b.site, facts: { floodCertification: { value: { by: "council", date: "2027-03-01", answers: { storage: "ok" } } } } as Json } };
    expect(Object.values(readFloodCertification(odd)!.answers)).toEqual(Array(5).fill("not stated"));
  });

  it("a planned day never reads as a lodgement", () => {
    const b = save(benchmarkBundle(0), "lodgement", { application: "CDC", date: "2027-04-01", planned: true });
    expect(approvalsView(b, null, TODAY).sources.lodgement).toMatch(/^Planned, not lodged: CDC on 1 Apr 2027\. .*nothing here counts as lodged/);
    expect(approvalsView(b, null, "2027-04-02").sources.lodgement).toMatch(/That day has passed, so today's rules apply/);
    expect(approvalsView(save(b, "lodgement", { application: "CDC", date: "2027-03-01" }), null, TODAY).sources.lodgement).toMatch(/^CDC lodged 1 Mar 2027/);
  });

  it("nothing recorded adds nothing, and taking one off leaves the site as it was", () => {
    const b = benchmarkBundle(0);
    expect(approvalExtras(b)).toEqual({});
    const on = save(b, "lodgement", { application: "DA", date: "2027-01-31" });
    expect(requestHash(buildEngineRequest(on))).toBe(requestHash(buildEngineRequest(b)));
    expect(approvalExtras(save(on, "lodgement", null))).toEqual({});
  });
});

/** The narrow Earlwood site: 624 m², 14.02 m wide, attached, one car space each. */
async function narrow(): Promise<SiteBundle> {
  const at = "2027-03-10T02:00:00.000Z";
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(at), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0);
  b.site = { ...b.site, site_area_m2: 624, frontage_m: 14.02, zone: null, controls: {}, gate_waivers: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", at, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: at, finished_at: at, updated_at: at, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  b.scenario = { ...b.scenario!, product: { ...(b.scenario!.product as object), type: "Attached side-by-side", cars: "1" } as Json };
  return sized(b);
}
const KEY = "dual_occ_torrens:CDC";
const evalOf = (b: SiteBundle) => pathwayEvaluation(b, TODAY) as Extract<PathwayEvaluation, { state: "evaluated" }>;
const adopt = (b: SiteBundle) => planAdopt(b, evalOf(b), KEY, "Faster if granted", ctx)!.bundle;

describe("adopting an option that needs a variation certificate", () => {
  it("is offered, marked, but never ranked or recommended", async () => {
    const b = await narrow();
    const ev = evalOf(b);
    expect(certificateKeys(ev)).toEqual([KEY]);
    expect(ev.ranking).not.toContain(KEY);
    expect(adoptPreviews(b, ev).find((p) => p.key === KEY)).toMatchObject({ certificate: true, recommended: false });
  });

  it("keeps the verdict at Marginal at best, carries the offer condition, and undoes cleanly", async () => {
    const b = await narrow();
    const a = adopt(b);
    expect(adoptedOf(a)!.decision.mayRefuse).toBe(true);
    expect((a.site.variations as Record<string, { clause: string }>).frontage.clause).toBe("Codes SEPP Sch 12 cl 1 and 19");
    const r = evaluateSite(a);
    expect(verdictFor(r.summary, "full")).not.toBe("Go");
    const ev = evalOf(a);
    expect(pathwayDrift(a, ev)).toBeNull();
    expect(pathwayAssessment(a, ev).state).toBe("done");
    const c = offerConditions(a, toResolve(a, r, { today: TODAY }), ev, TODAY).map((x) => x.text).join("\n");
    expect(c).toMatch(/Subject to the council granting a variation certificate for complying development/);
    const back = planUndo(a)!.bundle;
    expect([adoptedOf(back), (back.site.variations as Record<string, unknown>).frontage]).toEqual([null, undefined]);
  });

  it("once granted, says to adopt again; then the width passes with no variation", async () => {
    const granted = save(adopt(await narrow()), "variationCertificate", approved);
    expect(pathwayDrift(granted, evalOf(granted))).toMatch(/Adopt it again/);
    const again = adopt(granted);
    expect(adoptedOf(again)!.decision.mayRefuse).toBeUndefined();
    expect((again.site.controls as Record<string, { value: number }>).minFront.value).toBe(12);
    expect((again.site.variations as Record<string, unknown>).frontage).toBeUndefined();
  });

  it("if refused, the adopted pathway no longer passes", async () => {
    const refused = save(adopt(await narrow()), "variationCertificate", { ...approved, outcome: "refused" });
    expect(pathwayDrift(refused, evalOf(refused))).toMatch(/no longer passes/);
  });

  it("the form ticks the standards the site needs, and opens from 1 Feb", async () => {
    const b = await narrow();
    expect(approvalsView(b, evalOf(b), TODAY)).toMatchObject({ needed: BOTH, open: true, max: 3 });
    expect(approvalsView(b, null, "2027-01-31")).toMatchObject({ needed: [], open: false });
  });
});
