/** Checklist issues across the site screens: saving, To resolve, gates, differences, pathways, the Sites list. */
import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { planAdopt, planUndo } from "./adopt";
import { applyEdit, parseEdit, type SiteEdit } from "./edit";
import { buildEngineRequest, siteAllowances } from "./engine-request";
import { allowanceText, checkText } from "./format";
import { siteGates } from "./gates";
import { resultsToStore, sinceArchived } from "./list-block";
import { sectionSummaries } from "./overview";
import { pathwayEvaluation } from "./pathways";
import { acceptPatch, planFill, planningProposals, type Proposal } from "./proposals";
import { evaluateSite, requestHash } from "./results";
import { nextActions, topRisks } from "./risks";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-20T02:00:00.000Z";
const NOW = new Date(AT);
const TODAY = "2026-12-20";
const ACID = "Acid sulfate soils";
const FLOOD = "Flood planning area";
const ACID_OK = { s: "Issue", n: "Management plan", sev: "allow", cost: 40000, months: 2, phase: "construction" };
const FLOOD_STOP = { s: "Issue", n: "Floodway", sev: "stop" };
const withChecks = (checks: Json, b: SiteBundle = benchmarkBundle(1)): SiteBundle => ({ ...b, site: { ...b.site, checks } });

async function earlwood(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: NOW, backoffMs: 0, attempts: 1 });
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, site_area_m2: null, frontage_m: null, site_area_accepted: false, frontage_accepted: false, zone: null, controls: {} };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}

describe("saving an Issue", () => {
  const parse = (e: Record<string, unknown>, item = ACID) => parseEdit("site", { checks: { [item]: e } });
  const errors = (e: Record<string, unknown>, item = ACID) => {
    const r = parse(e, item);
    return r.ok ? [] : r.errors;
  };
  it("keeps the choice, cost, months, phase and firm tick", () => {
    expect(parse({ ...ACID_OK, firm: true })).toEqual({ ok: true, value: { checks: { [ACID]: { ...ACID_OK, firm: true } } } });
    expect(parse({ ...ACID_OK, cost: null, phase: undefined, firm: false })).toEqual({ ok: true, value: { checks: { [ACID]: { ...ACID_OK, cost: 0 } } } });
    expect(parse(FLOOD_STOP, FLOOD)).toEqual({ ok: true, value: { checks: { [FLOOD]: FLOOD_STOP } } });
  });
  it("an allowance with no figures yet waits as Needs review (D4)", () => {
    for (const n of ["Management plan", ""]) expect(parse({ ...ACID_OK, n, cost: null, months: null })).toMatchObject({ ok: true, value: { checks: n ? { [ACID]: { s: "Needs review", n } } : {} } });
  });
  it("says what's missing or wrong", () => {
    expect(errors({ ...ACID_OK, n: "" })).toEqual([`${ACID}: say what the allowance is for in the note`]);
    expect(errors({ ...ACID_OK, cost: Number.NaN })).toEqual([`${ACID} cost allowance: must be a number`]);
    expect(errors({ ...ACID_OK, cost: -5 })).toHaveLength(1);
    expect(errors({ ...ACID_OK, months: 25 })).toHaveLength(1);
    expect(errors({ ...ACID_OK, months: 1.5 })).toHaveLength(1);
    expect(errors({ ...ACID_OK, phase: "sales" })).toEqual([`${ACID}: choose Approval or Construction`]);
    expect(errors({ s: "Issue", n: "", sev: "stop" }, FLOOD)).toEqual([`${FLOOD}: give the reason it's a deal-breaker in the note`]);
    expect(errors({ s: "Issue", n: "abc", sev: "maybe" })).toHaveLength(1);
  });
  it("an Issue from before the two choices can still be saved as it is, even with no note", () => {
    expect(parse({ s: "Issue", n: "" })).toEqual({ ok: true, value: { checks: { [ACID]: { s: "Issue", n: "" } } } });
  });
  it("another status carries no allowance", () => {
    expect(parse({ ...ACID_OK, s: "Clear / complies" })).toEqual({ ok: true, value: { checks: { [ACID]: { s: "Clear / complies", n: "Management plan" } } } });
  });
  it("ticking the quote keeps the item's source", () => {
    const b = benchmarkBundle(0, { site: { checks: { [ACID]: ACID_OK }, field_meta: { checks: { [ACID]: { source: "Portal", accepted: true } } } } });
    expect(applyEdit(b, { checks: { [ACID]: { ...ACID_OK, firm: true } } } as SiteEdit).sitePatch).not.toHaveProperty("field_meta");
  });
});

describe("the engine request", () => {
  it("an older Issue is sent as it always was; an allowance changes the request", () => {
    const old = withChecks({ [ACID]: { s: "Issue", n: "Class 5" } });
    expect(buildEngineRequest(old).checks).toEqual({ [ACID]: { s: "Issue", n: "Class 5" } });
    expect(requestHash(buildEngineRequest(withChecks({ [ACID]: ACID_OK })))).not.toBe(requestHash(buildEngineRequest(old)));
  });
  it("counts in the quick figures too, for townhouses, and while the site values are incomplete", () => {
    for (const b of [benchmarkBundle(1), townhouseBundle()]) {
      const [was, now] = [evaluateSite(b, NOW), evaluateSite(withChecks({ [ACID]: ACID_OK }, b), NOW)];
      expect(now.summary!.profit!).toBeLessThan(was.summary!.profit! - 40000);
      expect(now.analysis!.months).toBe(was.analysis!.months! + 2);
    }
    const bare = withChecks({ [ACID]: ACID_OK });
    const r = evaluateSite({ ...bare, site: { ...bare.site, site_area_m2: null } }, NOW);
    expect([r.status, r.analysis?.risk?.cost]).toEqual(["incomplete", 40000]);
  });
});

describe("To resolve", () => {
  const items = (checks: Json) => toResolve(withChecks(checks), evaluateSite(withChecks(checks), NOW)).items.filter((i) => i.field.startsWith("check:"));
  it("an allowance closes the item; firming it up waits on the Check later list until the quote or report is in (D4)", () => {
    const later = (checks: Json) => toResolve(withChecks(checks), evaluateSite(withChecks(checks), NOW)).checkLater;
    expect(items({ [ACID]: ACID_OK })).toEqual([]);
    expect(later({ [ACID]: ACID_OK })).toEqual([
      expect.objectContaining({ id: `flags:allowance:${ACID}`, status: "Flag", text: `${ACID}: firm up the allowance (quote/report), $40,000 and 2 months (Construction)`, href: expect.stringContaining("#field-check-acid-sulfate-soils") }),
    ]);
    expect(later({ [ACID]: { ...ACID_OK, firm: true } })).toEqual([]);
  });
  it("a deal-breaker and an incomplete allowance stay flagged", () => {
    expect(items({ [FLOOD]: FLOOD_STOP }).map((i) => i.text)).toEqual([`${FLOOD}: deal-breaker: Floodway`]);
    expect(items({ [ACID]: { ...ACID_OK, cost: 0, months: 0 } }).map((i) => i.short)).toEqual([`${ACID} — allowance not complete`]);
  });
  it("an allowance not firmed up blocks no gate", () => {
    const open = (b: SiteBundle) => Object.values(siteGates(b, evaluateSite(b, NOW), TODAY).gates).map((g) => g.items.filter((i) => i.state === "open").map((i) => i.id));
    expect(open(withChecks({ [ACID]: ACID_OK }))).toEqual(open(withChecks({ [ACID]: { ...ACID_OK, firm: true } })));
  });
  it("a deal-breaker is a HIGH risk, an allowance a MEDIUM one with nothing to do now", () => {
    const b = withChecks({ [ACID]: ACID_OK, [FLOOD]: FLOOD_STOP });
    const r = evaluateSite(b, NOW);
    const open = toResolve(b, r);
    const risks = topRisks(b, r, open, 50);
    expect(risks.find((x) => x.text.startsWith(FLOOD))!.severity).toBe("HIGH");
    expect(risks.find((x) => x.text.startsWith(ACID))!.severity).toBe("MEDIUM");
    expect(nextActions(b, r, open, 20).map((a) => a.label)).not.toContain(`Firm up ${ACID}`);
  });
});

describe("accepting a lookup or research difference", () => {
  const found = { field: `check:${ACID}`, label: ACID, value: { s: "Needs review", n: "Class 4 on the map." }, source: "Portal", sourceUrl: null, display: "", outcome: "pending" } as unknown as Proposal;
  const accept = (entry: Json) => {
    const b = withChecks({ [ACID]: entry });
    return { ...b.site, ...acceptPatch(b.site, found, "r2", AT) } as SiteRow;
  };
  it("adds the finding to the note and keeps the choice, cost, months and phase", () => {
    const site = accept(ACID_OK);
    expect(site.checks).toEqual({ [ACID]: { ...ACID_OK, n: "Management plan Class 4 on the map." } });
    expect(planFill(site, [found], "r3", AT, PACKS).proposals[0].outcome).toBe("same");
  });
  it("a deal-breaker stays one", () => expect(accept({ ...FLOOD_STOP }).checks).toMatchObject({ [ACID]: { sev: "stop", n: "Floodway Class 4 on the map." } }));
  it("any other status is replaced, as before", () => expect(accept({ s: "Clear / complies", n: "No" }).checks).toEqual({ [ACID]: { s: "Needs review", n: "Class 4 on the map." } }));
});

describe("pathways", () => {
  it("every option's residual land value carries the allowances; adopting and undoing leave them alone", async () => {
    const b = await earlwood();
    const r = withChecks({ ...(b.site.checks as Record<string, Json>), [ACID]: ACID_OK }, b);
    const [was, now] = [pathwayEvaluation(b, TODAY), pathwayEvaluation(r, TODAY)];
    if (was?.state !== "evaluated" || now?.state !== "evaluated") throw new Error("not evaluated");
    for (const [i, o] of now.options.entries()) if (o.money) expect(o.money.rlv, o.key).toBeLessThan(was.options[i].money!.rlv - 30000);
    expect(now.options.map((o) => [o.state, o.gfa, o.months, o.contributions])).toEqual(was.options.map((o) => [o.state, o.gfa, o.months, o.contributions]));
    const adopted = planAdopt(r, now, now.ranking[0], null, { userId: null, at: AT })!.bundle;
    expect((adopted.scenario!.inputs as Record<string, unknown>).mApprove).toBe(now.options.find((o) => o.key === now.ranking[0])!.months.approve);
    expect(siteAllowances(adopted)).toEqual(siteAllowances(r));
    expect(evaluateSite(adopted, NOW).analysis!.risk!.cost).toBe(40000);
    const undone = planUndo(adopted)!.bundle;
    expect(requestHash(buildEngineRequest(undone))).toBe(requestHash(buildEngineRequest(r)));
  });
});

describe("the Sites list", () => {
  it("a snapshot taken under the last list version survives the new one", () => {
    const b = { ...benchmarkBundle(1), site: { ...benchmarkBundle(1).site, status: "not_proceeding" } } as SiteBundle;
    const stored = JSON.parse(JSON.stringify(resultsToStore(b, NOW, { archive: true })));
    stored.list.version = 1;
    const old = { ...b, scenario: { ...b.scenario!, results: stored as Json } };
    expect(resultsToStore(old, new Date("2026-12-21T00:00:00Z")).list!.archived).toEqual(stored.list.archived);
    const later = withChecks({ [FLOOD]: FLOOD_STOP }, old);
    const r = evaluateSite(later, NOW);
    expect(sinceArchived(later, r, siteGates(later, r, TODAY))!.items.map((i) => i.id)).toContain(`flags:check:${FLOOD}`);
  });
});

describe("wording", () => {
  it("names the choice, and the allowance", () => {
    expect([checkText({ s: "Issue" }), checkText(FLOOD_STOP), checkText(ACID_OK), checkText({ s: "N/A" }), checkText(undefined)]).toEqual(["Issue – deal-breaker", "Issue – deal-breaker", "Issue – allow for it", "N/A", ""]);
    expect(allowanceText({ cost: 0, months: 1, phase: "approval" })).toBe("1 month (Approval)");
  });
  it("the overview's cost and finance lines include them", () => {
    const b = withChecks({ [ACID]: ACID_OK });
    const line = (k: string) => sectionSummaries(b, buildEngineRequest(b).inputs, { canReadResearch: true }).find((s) => s.key === k)!.line;
    expect(line("costs")).toContain("risk allowances $40,000");
    expect(line("finance")).toContain("+2 months risk allowance");
  });
});
