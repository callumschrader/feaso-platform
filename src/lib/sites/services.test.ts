import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { validateServices } from "../documents/services";
import { CONTRACT_ANSWER, NONE_BYDA, POWER_BYDA, SEWER_BYDA } from "../documents/test-documents";
import { validateDocument } from "../documents/validate";
import { SERVICES_ITEM } from "./default-allowances";
import { acceptAll, decideRows, openFindings, reviewOf, startingDecisions, undoRow, type ReviewRecord, type StepDocument } from "./document-review";
import { bydaGroup } from "./documents-view";
import { offerConditions } from "./offer-conditions";
import { siteGates } from "./gates";
import { councilChecks } from "./pathways";
import { evaluateSite } from "./results";
import { BYDA_ITEM, bydaState, planBydaDone, planPole, poleReading, serviceRows } from "./services";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { planFill, planningProposals } from "./proposals";
import { benchmarkBundle, sized } from "./test-bundle";
import type { DocumentRow, DocumentRunRow, Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-27T02:00:00.000Z";
const TODAY = "2026-12-27";
const ctx = { userId: "u", at: AT, today: TODAY };
const output = (a: unknown) => validateServices(a, [1, 2]).output;
const step = (a: unknown, review: ReviewRecord | null = null): StepDocument => ({ schema: 1, promptVersion: "t", model: "m", fallbackModel: null, kind: "byda", pages: [1, 2], output: output(a), issues: [], review });
const run = (id: string, s: StepDocument) => ({ id, document_id: id, status: "ok", error: null, started_at: AT, updated_at: AT, step_document: s as unknown as Json }) as DocumentRunRow;
const DONE: ReviewRecord = { at: AT, by: "u", items: [] };
const withChecks = (checks: Json, b = benchmarkBundle(0)): SiteBundle => ({ ...b, site: { ...b.site, checks } });
const figures = () => ({ verdict: null, incomplete: false, marginOnCost: null, maxOffer: null, pathway: null });
const ID = `check:${SERVICES_ITEM}`;
const rowOf = (b: SiteBundle, a: unknown) => reviewOf(b, output(a)).items.find((i) => i.id === ID)!;
const MAJOR = { ...SEWER_BYDA, assets: [{ ...SEWER_BYDA.assets[0], major: true }] };
const DEFAULTS = { allowances: [{ type: "services:sewer", description: "Build over sewer", cost: 18000, months: 2, phase: "approval" }] } as unknown as Json;

describe("BYDA findings against the checklist", () => {
  it("a sewer in the site is allowed for, in approval, with no figures unless the organisation set some", () => {
    const b = benchmarkBundle(0);
    expect(rowOf(b, SEWER_BYDA).check).toMatchObject({ action: "issue", severity: "allow", phase: "approval" });
    expect(startingDecisions(reviewOf(b, output(SEWER_BYDA)).items)[ID]).toMatchObject({ cost: null, months: null });
    const set = { ...b, orgDefaults: DEFAULTS };
    expect(startingDecisions(reviewOf(set, output(SEWER_BYDA)).items)[ID]).toMatchObject({ cost: 18000, months: 2, phase: "approval" });
    expect(rowOf(b, POWER_BYDA).check!.phase).toBe("construction");
  });

  it("without figures it waits as Needs review; with them it's an allowance; Undo puts the item back", () => {
    const b = benchmarkBundle(0);
    const decide = (d: object) => decideRows(b, output(SEWER_BYDA), null, { [ID]: { accept: true, severity: "allow", ...d } }, { runId: "r", userId: "u", at: AT }, figures);
    const entry = (p: ReturnType<typeof decide>) => (p.bundle.site.checks as Record<string, unknown>)[SERVICES_ITEM];
    expect(entry(decide({}))).toMatchObject({ s: "Needs review" });
    const p = decide({ cost: 18000, months: 2 });
    expect(entry(p)).toMatchObject({ s: "Issue", sev: "allow", cost: 18000, months: 2, n: expect.stringContaining("BYDA response dated 2026-12-01") });
    expect(p.record.left).toBe(0);
    expect((undoRow(p.bundle, output(SEWER_BYDA), p.record, ID, ctx)!.bundle.site.checks as Record<string, unknown>)[SERVICES_ITEM]).toEqual((b.site.checks as Record<string, unknown>)[SERVICES_ITEM]);
  });

  it("a trunk main in the site needs a cost, even where a default is set", () => {
    const i = rowOf({ ...benchmarkBundle(0), orgDefaults: DEFAULTS }, MAJOR);
    expect(i.check).toMatchObject({ needsCost: true });
    expect(i.check!.prefill).toBeUndefined();
  });

  it("never clears the item: nothing found, in the street, or no assets is information", () => {
    for (const a of [NONE_BYDA, { ...SEWER_BYDA, assets: [SEWER_BYDA.assets[1]] }]) {
      expect(reviewOf(benchmarkBundle(0), output(a)).items.every((i) => i.group === "info")).toBe(true);
      expect(openFindings(step(a))).toBe(0);
    }
    expect(openFindings(step(SEWER_BYDA))).toBe(1);
  });

  it("an item marked as an issue keeps its choice; a Clear one, and anything needing a figure, is left out of Accept all", () => {
    const had = withChecks({ [SERVICES_ITEM]: { s: "Issue", sev: "allow", n: "Pier it", cost: 5000, months: 0, phase: "approval" } });
    expect(rowOf(had, MAJOR)).toMatchObject({ check: { action: "note" }, why: expect.stringContaining("check the choice") });
    const clear = reviewOf(withChecks({ [SERVICES_ITEM]: { s: "Clear / complies", n: "" } }), output(SEWER_BYDA)).items;
    expect(clear.find((i) => i.id === ID)!.current).toBe("Clear / complies");
    expect(acceptAll(clear).map((i) => i.id)).not.toContain(ID);
  });

  it("a second file adds to the note the first left under review", () => {
    const n = rowOf(withChecks({ [SERVICES_ITEM]: { s: "Needs review", n: "Sewer at the rear." } }), POWER_BYDA).check!.note;
    expect(n).toMatch(/^Sewer at the rear\. Ausgrid: Electricity/);
  });
});

describe("one place for services and easements", () => {
  const contract: StepDocument = { ...step(SEWER_BYDA), kind: "contract", output: validateDocument(CONTRACT_ANSWER, [1, 2, 3, 4, 5, 6, 7, 8]).output, review: DONE };
  const b = { documentRuns: [run("a", step(SEWER_BYDA)), run("c", contract), run("n", step(NONE_BYDA))] };
  it("lists BYDA assets beside the contract's sewer diagram and easements, those on the site first", () => {
    const rows = serviceRows(b);
    expect(rows.map((r) => r.from)).toEqual(expect.arrayContaining(["BYDA response", "Easement on title", "Restriction on title", "Sewer diagram"]));
    const on = rows.map((r) => r.onSite);
    expect(on).toEqual([...on].sort((x, y) => Number(y) - Number(x)));
    expect(rows.find((r) => r.runId === "a")!.reviewed).toBe(false);
    expect(rows.find((r) => r.runId === "c")!.reviewed).toBe(true);
  });
  it("Before You Dig is done only once every file read is reviewed", () => {
    expect(bydaState(b)).toEqual({ read: 2, open: 1, owners: ["Jemena", "Sydney Water"] });
    const site = benchmarkBundle(0);
    expect(planBydaDone(site, TODAY).ok).toBe(false);
    expect(planBydaDone({ ...site, ...b }, TODAY).ok).toBe(false);
    const p = planBydaDone({ ...site, documentRuns: [run("a", step(SEWER_BYDA, DONE))] }, TODAY);
    expect(p.ok && p.patch.checks).toMatchObject({ [BYDA_ITEM]: { s: "Clear / complies", n: "BYDA responses reviewed 2026-12-27: Sydney Water." } });
  });
  it("names each file by its asset owner once read", () => {
    const doc = { id: "a", kind: "byda", page_count: 2, mime_type: "application/pdf", created_at: AT, status: "stored" } as DocumentRow;
    expect(bydaGroup([doc], [run("a", step(SEWER_BYDA))], new Date(AT)).documents[0]).toMatchObject({ label: "BYDA response: Sydney Water", state: "review", open: 1 });
  });
});

describe("the council's power pole check", () => {
  /** A recorded Randwick lookup on the benchmark site: its pack asks about the pole. */
  const randwick = async (): Promise<SiteBundle> => {
    const l = await lookUpPlanning(replayFetch(["maroubra"]), FIXTURES.maroubra.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
    const b = sized(benchmarkBundle(0));
    b.site = { ...b.site, address: FIXTURES.maroubra.address, zone: null, council: null, controls: {} };
    b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch, facts: {} } as SiteRow;
    b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
    return b;
  };
  const pole = (b: SiteBundle) => councilChecks(b)?.checks.find((c) => c.byda);
  const reads = (a: unknown) => poleReading({ documentRuns: [run("a", step(a))] }, 15);

  it("suggests Yes only from a printed distance, and never No", () => {
    expect(reads(POWER_BYDA)?.suggest).toBe("yes");
    for (const patch of [{ distance: null }, { distance: 40, quote: "Pole 40 m" }, { sameSide: false }]) expect(reads({ ...POWER_BYDA, assets: [{ ...POWER_BYDA.assets[1], ...patch }] })?.suggest).toBeNull();
    expect(reads(SEWER_BYDA)?.text).toContain("Plans often leave poles out");
    expect(poleReading({ documentRuns: [] }, 15)).toBeNull();
  });

  it("No closes the check and its offer condition; Yes only once it's allowed for", async () => {
    const b = await randwick();
    expect(pole(b), "the Randwick pack covers this site").toBeDefined();
    const listed = (x: SiteBundle) => {
      const s = siteGates(x, evaluateSite(x, new Date(AT)), TODAY);
      return offerConditions(x, s.resolve, s.evaluation, TODAY).some((c) => /ausgrid pole/i.test(c.text));
    };
    const after = (raw: object) => {
      const p = planPole(b, { date: TODAY, ...raw }, ctx);
      if (!p.ok) throw new Error(p.errors.join());
      return p.bundle;
    };
    expect(listed(b)).toBe(true);
    expect([pole(after({ answer: "no" }))?.done, listed(after({ answer: "no" }))]).toEqual([true, false]);
    expect([pole(after({ answer: "unknown" }))?.done ?? false, listed(after({ answer: "unknown" }))]).toEqual([false, true]);
    expect(pole(after({ answer: "yes" }))?.done).toBe(false);
    const allowed = after({ answer: "yes", cost: "12,000", months: 1, phase: "construction" });
    expect(pole(allowed)?.done).toBe(true);
    expect((allowed.site.checks as Record<string, unknown>)[SERVICES_ITEM]).toMatchObject({ s: "Issue", sev: "allow", cost: 12000, months: 1, phase: "construction" });
    expect(planPole(allowed, { answer: "yes", date: TODAY, cost: 1 }, ctx).ok).toBe(false);
  });

  it("adds to an allowance already there, which needs firming up again, and leaves a deal-breaker alone", () => {
    const had = withChecks({ [SERVICES_ITEM]: { s: "Issue", sev: "allow", n: "Sewer", cost: 5000, months: 3, phase: "approval", firm: true } });
    const p = planPole(had, { answer: "yes", date: TODAY, cost: 10000, months: 1 }, ctx);
    expect(p.ok && (p.patch.checks as Record<string, unknown>)[SERVICES_ITEM]).toEqual({ s: "Issue", sev: "allow", n: expect.stringMatching(/^Sewer Power pole/), cost: 15000, months: 3, phase: "approval" });
    const stop = planPole(withChecks({ [SERVICES_ITEM]: { s: "Issue", sev: "stop", n: "Trunk main" } }), { answer: "yes", date: TODAY, cost: 1 }, ctx);
    expect(stop.ok && (stop.patch.checks as Record<string, unknown>)[SERVICES_ITEM]).toMatchObject({ sev: "stop" });
  });

  it("refuses a missing answer, a future day or a bad figure", () => {
    for (const raw of [{}, { answer: "yes" }, { answer: "no", date: "2027-01-01" }, { answer: "yes", date: TODAY, cost: -1 }, { answer: "yes", date: TODAY, months: 30 }]) expect(planPole(benchmarkBundle(0), raw, ctx).ok).toBe(false);
  });
});
