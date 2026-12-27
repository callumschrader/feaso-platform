import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { CERTIFICATE_ANSWER, CONTRACT_ANSWER } from "../documents/test-documents";
import { validateDocument } from "../documents/validate";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { acceptAll, decideRows, entryFor, openFindings, parseDecisions, reviewDone, stillOpen, undoRow, planApply, readStepDocument, reviewOf, startingDecisions, type Decisions, type ReviewRecord, type StepDocument } from "./document-review";
import { buildEngineRequest } from "./engine-request";
import { readCertificate, readFacts } from "./facts";
import { readFieldMeta } from "./field-meta";
import { siteGates } from "./gates";
import { listBasis } from "./list-block";
import { pathwayInputs } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { canonicalJson, evaluateSite } from "./results";
import { benchmarkBundle, townhouseBundle } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { DocumentRunRow, Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-20T02:00:00.000Z";
const ctx = { runId: "doc-run", userId: "u", at: AT };
const PAGES = [1, 2, 3, 4, 5, 6, 7, 8];
const FLOOD = "Flood planning area";
const out = (a: unknown) => validateDocument(a, PAGES).output;
const item = (r: ReturnType<typeof reviewOf>, id: string) => r.items.find((i) => i.id === id)!;
const apply = (b: SiteBundle, a: unknown, change: Decisions = {}) => {
  const r = reviewOf(b, out(a));
  return planApply(b, r, { ...startingDecisions(r.items), ...change }, ctx);
};

describe("reviewOf", () => {
  it("a certificate: same, new, constraints and information", () => {
    const r = reviewOf(benchmarkBundle(0), out(CERTIFICATE_ANSWER));
    expect(r.match).toBe("match");
    expect(Object.fromEntries(r.items.map((i) => [i.id, i.group]))).toMatchObject({
      "value:zone": "same",
      "value:lep": "new",
      "value:lotDp": "new",
      "check:Flood planning area": "checklist",
      "topic:complyingDevelopment": "info",
    });
    expect(item(r, "check:Bushfire prone land").check?.action).toBe("clear");
    expect(item(r, `check:${FLOOD}`).check).toMatchObject({ action: "issue", note: expect.stringContaining("s10.7 certificate dated 2026-11-03, p. 4") });
  });

  it("a contract: old plan units are converted and differ, so a person decides", () => {
    const r = reviewOf(benchmarkBundle(0), out(CONTRACT_ANSWER));
    expect(item(r, "value:siteArea")).toMatchObject({ group: "differs", display: "607 m² (from 24 perch)", current: "600 m²" });
    expect(item(r, "value:frontage")).toMatchObject({ group: "differs", current: "15 m" });
    expect(startingDecisions(r.items)).not.toHaveProperty("value:siteArea");
    expect(r.match).toBe("unknown"); // The site has no Lot / DP to compare.
  });

  it("another lot is a mismatch", () => {
    expect(reviewOf(benchmarkBundle(0, { site: { lot_dp: "Lot 9 DP 999" } }), out(CONTRACT_ANSWER)).match).toBe("mismatch");
  });

  it("dual occupancy says nothing about a townhouse site", () => {
    expect(item(reviewOf(townhouseBundle(), out(CERTIFICATE_ANSWER)), "value:dualOccupancy")).toMatchObject({ group: "info", why: "Not this site's development type" });
  });

  it("one document showing no easement, or part of an item, clears nothing", () => {
    const clear = (a: object, topic: string, page: number) => ({ ...a, findings: [{ topic, status: "not affected", class: null, detail: "", page, quote: "Not affected by any such matter" }] });
    for (const [t, a] of [
      ["easement", clear(CONTRACT_ANSWER, "easement", 6)],
      ["contamination", clear(CERTIFICATE_ANSWER, "contamination", 3)],
    ] as const) {
      const r = reviewOf(benchmarkBundle(0), out(a));
      expect(r.items.filter((i) => i.id.startsWith("check:")).map((i) => i.group), t).toEqual(["info"]);
      expect(r.checks).toEqual([]);
    }
  });
});

describe("decisions", () => {
  const r = reviewOf(benchmarkBundle(0), out(CONTRACT_ANSWER));
  it("a difference is never decided for the person: left out, it stays open; Accept all skips it and anything needing a cost", () => {
    const sent = parseDecisions(startingDecisions(r.items), r.items);
    expect(sent.ok && Object.keys(sent.decisions)).not.toContain("value:siteArea");
    expect(parseDecisions({ "value:siteArea": {} }, r.items)).toEqual({ ok: false, errors: ["Site area: accept or reject it"] });
    expect(parseDecisions(null, r.items).ok).toBe(false);
    const all = acceptAll(r.items);
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((i) => i.group === "differs" || i.group === "info" || i.check?.action === "issue")).toBe(false);
    expect(r.items.some((i) => i.check?.action === "issue")).toBe(true);
  });
  it("bad figures and an empty note are refused; unknown ids are ignored", () => {
    const base = { ...startingDecisions(r.items), "value:siteArea": { accept: false }, "value:frontage": { accept: false } };
    const id = "check:Easements / Sydney Water sewer or stormwater assets";
    const bad = (d: object) => parseDecisions({ ...base, [id]: { accept: true, severity: "allow", note: "Easement at rear", ...d } }, r.items).ok;
    expect(bad({ cost: 20000, months: 2 })).toBe(true);
    expect([bad({ cost: -1 }), bad({ cost: "20000" }), bad({ months: 1.5 }), bad({ months: 999 }), bad({ note: " " })]).toEqual([false, false, false, false, false]);
    const ok = parseDecisions({ ...base, "value:zone": { accept: true } }, r.items);
    expect(ok.ok && Object.keys(ok.decisions)).not.toContain("value:zone");
  });
});

describe("entryFor", () => {
  const check = { item: FLOOD, action: "issue" as const, note: "Flood controls apply", severity: "allow" as const, phase: "approval" };
  it("an allowance with no figures waits as Needs review; with figures it's an Issue; a deal-breaker needs none", () => {
    expect(entryFor(check, { accept: true, severity: "allow", cost: null, months: null }, undefined)).toEqual({ s: "Needs review", n: "Flood controls apply" });
    expect(entryFor(check, { accept: true, severity: "allow", cost: 30000, months: 1, phase: "approval" }, undefined)).toMatchObject({ s: "Issue", sev: "allow", cost: 30000, months: 1 });
    expect(entryFor(check, { accept: true, severity: "stop" }, undefined)).toEqual({ s: "Issue", sev: "stop", n: "Flood controls apply" });
  });
  it("a person's Issue keeps its choice and figures; the finding joins the note once", () => {
    const was = { s: "Issue", sev: "allow", cost: 5000, months: 0, phase: "approval", n: "Mine" } as const;
    const once = entryFor({ ...check, action: "note" }, { accept: true }, was);
    expect(once).toEqual({ ...was, n: "Mine Flood controls apply" });
    expect(entryFor({ ...check, action: "note" }, { accept: true }, once)).toEqual(once);
  });
});

describe("planApply", () => {
  it("writes only what was accepted, confirmed, with its source and authority", () => {
    const b = benchmarkBundle(0);
    const p = apply(b, CONTRACT_ANSWER, { "value:siteArea": { accept: true }, "value:frontage": { accept: false } });
    expect(p.patch).toMatchObject({ site_area_m2: 607, site_area_accepted: true, site_area_source: "Deposited plan, p. 5", lot_dp: "Lot 12 DP 34567" });
    expect(p.patch).not.toHaveProperty("frontage_m");
    expect(readFacts(p.bundle.site.facts).siteArea).toMatchObject({ authority: "plan", accepted: true, value: 607 });
    expect(p.record.items.find((i) => i.id === "value:frontage")!.decision).toBe("rejected");
    expect(b.site.site_area_m2).toBe(600);
  });

  it("rejecting everything writes nothing", () => {
    const r = reviewOf(benchmarkBundle(0), out(CERTIFICATE_ANSWER));
    expect(planApply(benchmarkBundle(0), r, Object.fromEntries(r.items.map((i) => [i.id, { accept: false }])), ctx).patch).toEqual({});
  });

  it("no quote from a document reaches the site, which Viewers can read", () => {
    for (const a of [CERTIFICATE_ANSWER, CONTRACT_ANSWER]) {
      const text = JSON.stringify(apply(benchmarkBundle(0), a, { "value:siteArea": { accept: true }, "value:frontage": { accept: true } }).patch);
      for (const q of [...a.values, ...a.findings].map((x) => x.quote).filter((q) => !text.includes("Local Environmental Plan") || !q.includes("Local Environmental Plan"))) expect(text).not.toContain(q);
    }
  });

  it("a deal-breaker moves the verdict only once applied", () => {
    const b = benchmarkBundle(0);
    const now = new Date(AT);
    expect(evaluateSite(b, now).summary!.verdictFull).toBe("marginal");
    expect(evaluateSite(apply(b, CONTRACT_ANSWER).bundle, now).summary!.verdictFull).toBe("no-go");
  });
});

describe("after the certificate is applied", () => {
  const lookup = () => lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });

  it("a later lookup never replaces it", async () => {
    const l = await lookup();
    const changed = { ...CERTIFICATE_ANSWER, values: CERTIFICATE_ANSWER.values.map((v) => (v.key === "zone" ? { ...v, text: "R3 Medium Density Residential", quote: "Zone R3 Medium Density Residential" } : v)) };
    const b = apply(benchmarkBundle(0), changed, { "value:zone": { accept: true } }).bundle;
    expect(b.site.zone).toBe("R3 Medium Density Residential");
    const fill = planFill(b.site, planningProposals(l, interpret(l.layers, "2026-12-20", l.lmr?.screen ?? null), b), "later", AT, PACKS);
    const by = Object.fromEntries(fill.proposals.map((p) => [p.field, p.outcome]));
    expect(by.zone).toBe("outranked");
    expect(by[`check:${FLOOD}`]).toBe("outranked");
    expect({ ...b.site, ...fill.patch }).toMatchObject({ zone: "R3 Medium Density Residential" });
    expect(readFieldMeta(({ ...b.site, ...fill.patch } as SiteRow).field_meta).fields.zone?.authority).toBe("s10.7");
  });

  it("its findings drive the pathway land tests; affected with no class is never read as clear", async () => {
    const l = await lookup();
    const b = benchmarkBundle(0);
    b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
    const land = (x: SiteBundle) => pathwayInputs(x)!.site.land;
    expect(land(b).flood?.certificate).toBeUndefined();
    const after = land(apply(b, CERTIFICATE_ANSWER).bundle);
    expect(after.flood).toMatchObject({ status: "found", certificate: true });
    expect(after.bushfire).toEqual({ status: "not found", classes: [], certificate: true });
    expect(after.acidSulfate).toEqual({ status: "found", classes: ["Class 5"], certificate: true });
    const noClass = { ...CERTIFICATE_ANSWER, findings: [{ topic: "aircraftNoise", status: "affected", class: null, detail: "Aircraft noise affects the land", page: 4, quote: "The land is affected by aircraft noise" }] };
    const x = apply(b, noClass).bundle;
    expect(readCertificate(x.site.facts)!.findings.aircraftNoise).toEqual({ status: "affected", class: null });
    expect(land(x).airportNoise?.status).not.toBe("not found");
  });
});

describe("row by row, with Undo (D1)", () => {
  const figures = (b: SiteBundle) => ({ verdict: null, incomplete: false, marginOnCost: b.site.site_area_m2, maxOffer: null, pathway: null });
  const o = out(CERTIFICATE_ANSWER);
  const b = benchmarkBundle(0);
  const start = startingDecisions(reviewOf(b, o).items);
  const decide = (at: SiteBundle, had: ReviewRecord | null, ids: string[], accept = true) => decideRows(at, o, had, Object.fromEntries(ids.map((i) => [i, { ...start[i], accept }])), ctx, figures);
  const ACID = "check:Acid sulfate soils";
  /** As the database gives it back. */
  const stored = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  it("a row saves on its own; the rest stay open and the review isn't done", () => {
    const p = decide(b, null, ["value:zone"]);
    expect(Object.keys(p.patch).sort()).toEqual(["field_meta", "zone"]);
    expect(p.record.items.map((i) => [i.id, i.decision])).toEqual([["value:zone", "applied"]]);
    const left = stillOpen(p.bundle, o, p.record.items);
    expect(left.length).toBe(p.record.left);
    expect(left.map((i) => i.id)).not.toContain("value:zone");
    const step = { output: o, review: p.record } as unknown as StepDocument;
    expect([reviewDone(step), openFindings(step)]).toEqual([false, p.record.left]);
  });

  it("deciding every row, in any order, ends where deciding them together does", () => {
    const ids = reviewOf(b, o).items.filter((i) => i.group !== "info").map((i) => i.id);
    const together = decide(b, null, ids);
    let site = b;
    let record: ReviewRecord | null = null;
    for (const id of [...ids].reverse()) {
      const p: ReturnType<typeof decide> = decide(site, record, [id]);
      [site, record] = [p.bundle, p.record];
    }
    expect(record!.left).toBe(0);
    expect(canonicalJson(site.site)).toBe(canonicalJson(together.bundle.site));
    expect(reviewDone({ output: o, review: record } as unknown as StepDocument)).toBe(true);
  });

  it("Undo puts back exactly what was there and opens the row again, whatever was decided after it", () => {
    const ids = reviewOf(b, o).items.filter((i) => i.group !== "info").map((i) => i.id);
    let { bundle, record } = stored(decide(b, null, ids));
    for (const id of ids) {
      const p = undoRow(bundle, o, record, id, ctx)!;
      expect(p, id).not.toBeNull();
      ({ bundle, record } = stored({ bundle: p.bundle, record: p.record }));
      expect(record.items.map((i) => i.id)).not.toContain(id);
    }
    const clean = (s: SiteBundle["site"]) => canonicalJson({ ...s, field_meta: readFieldMeta(s.field_meta), facts: readFacts(s.facts) });
    expect(clean(bundle.site)).toBe(clean(b.site));
    expect(record.left).toBe(ids.length);
  });

  it("a value edited since stays: nothing to undo", () => {
    const p = decide(b, null, [ACID]);
    const edited = { ...p.bundle, site: { ...p.bundle.site, checks: { ...(p.bundle.site.checks as object), "Acid sulfate soils": { s: "Clear / complies", n: "Tested" } } as Json } };
    expect(undoRow(edited, o, p.record, ACID, ctx)).toBeNull();
    // Reviews from before D1 kept nothing to put back.
    expect(undoRow(p.bundle, o, { at: AT, by: "u", items: [{ id: ACID, label: "x", display: "x", decision: "applied" }] }, ACID, ctx)).toBeNull();
  });

  it("leaving a finding out writes nothing, and can be undone too", () => {
    const p = decide(b, null, ["value:zone"], false);
    expect(p.patch).toEqual({});
    expect(p.record.items[0]).toMatchObject({ decision: "rejected", figures: { before: figures(b), after: figures(b) } });
    expect(undoRow(b, o, p.record, "value:zone", ctx)).toMatchObject({ patch: {}, record: { items: [] } });
  });
});

describe("findings waiting for review", () => {
  const step: StepDocument = { schema: 1, promptVersion: "t", model: "m", fallbackModel: null, kind: "certificate", pages: [1], output: out(CERTIFICATE_ANSWER), issues: [], review: null };
  const run = (s: StepDocument) => ({ id: "run-d", document_id: "d", status: "ok", error: null, started_at: AT, updated_at: AT, step_document: s as unknown as Json }) as DocumentRunRow;
  const reviewed = { ...step, review: { at: AT, by: "u", items: [] } };

  it("are one To resolve item, linked to the review, that blocks no gate", () => {
    const b = benchmarkBundle(0);
    const results = evaluateSite(b, new Date(AT));
    const open = { ...b, documentRuns: [run(step)] };
    const found = toResolve(open, results).items.filter((i) => i.field === "documents");
    expect(found).toEqual([expect.objectContaining({ id: "differences:document:run-d", href: `/sites/${b.site.id}/prior/run-d`, text: expect.stringContaining("8 findings to review") })]);
    expect(toResolve({ ...b, documentRuns: [run(reviewed)] }, results).items.filter((i) => i.field === "documents")).toEqual([]);
    const differences = (x: SiteBundle) => JSON.stringify(siteGates(x, results)).match(/"id":"full\.differences"[^}]*/)?.[0];
    expect(differences(b)).toBeDefined();
    expect(differences(open)).toBe(differences(b));
  });

  it("reading a document changes neither the engine request nor another site's list block", () => {
    const b = benchmarkBundle(0);
    const open = { ...b, documentRuns: [run(step)] };
    expect(buildEngineRequest(open)).toEqual(buildEngineRequest(b));
    expect(listBasis({ ...b, documentRuns: [] }, null, "2026-12-20")).toBe(listBasis(b, null, "2026-12-20"));
    expect(listBasis(open, null, "2026-12-20")).not.toBe(listBasis(b, null, "2026-12-20"));
  });

  it("an unknown shape is nothing to review", () => {
    expect([openFindings(step), openFindings(reviewed), openFindings(null)]).toEqual([8, 0, 0]);
    expect(readStepDocument({ schema: 2, kind: "certificate" })).toBeNull();
  });
});
