import { describe, expect, it } from "vitest";
import { addressMoved, researchState } from "./research-state";
import { benchmarkBundle } from "./test-bundle";
import type { Json, ResearchRunRow, SiteBundle } from "./types";

const NOW = new Date("2027-01-02T02:00:00Z");
const AT = "2026-12-20T03:00:00.000Z";
const ADDRESS = "43 Prince Edward Ave, Earlwood";
const done = { status: "done" };
const run = (over: Partial<ResearchRunRow> = {}): ResearchRunRow => ({
  id: "r1",
  status: "partial",
  started_at: AT,
  finished_at: AT,
  error: null,
  steps: { planning: done, claude: done, sales_research: done, sales: done },
  step_claude: {},
  step_sales: {},
  proposals: [],
  inputs: { address: ADDRESS, product: { beds: 4, baths: 3, gfaEach: 150 } },
  updated_at: AT,
  ...over,
});
const site = (over: Partial<SiteBundle["site"]> = {}, rest: Partial<SiteBundle> = {}, inputs: Record<string, unknown> = {}): SiteBundle => ({
  ...benchmarkBundle(0, { site: { address: ADDRESS, ...over }, inputs: { gfaEach: 150, ...inputs } }),
  ...rest,
});
const as = (b: SiteBundle, editable = true, author = true) => researchState(b, { author, editable, now: NOW });

describe("what shows", () => {
  it("not run: nothing at the Quick screen, the banner from Full feasibility, a line once waived", () => {
    expect(as(site({ status: "screening" }))).toMatchObject({ badge: "not-run", show: "none", canRun: true });
    expect(as(site())).toMatchObject({ badge: "not-run", show: "banner" });
    const waived = { "full.research": { reason: "Know the street", by: null, at: AT } } as Json;
    expect(as(site({ gate_waivers: waived }))).toMatchObject({ badge: "not-run", show: "line", waived: true });
  });

  it("run: one line with its date, whatever its gaps", () => {
    for (const status of ["ok", "partial"]) expect(as(site({}, { researchRun: run({ status }) }))).toMatchObject({ badge: "done", show: "line", lastAt: AT, reasons: [], failed: null });
  });

  it("imported research counts as run", () => {
    const research = { id: "i", status: "ok", started_at: AT, finished_at: AT, step_claude: {} };
    expect(as(site({}, { research }))).toMatchObject({ badge: "done", show: "line", imported: true, lastAt: AT });
  });

  it("a Viewer gets nothing; a view-only Analyst a line once it's run, never a button", () => {
    const b = site({}, { researchRun: run() });
    expect(as(b, false, false).show).toBe("none");
    expect(as(b, false)).toMatchObject({ show: "line", canRun: false });
    expect(as(site(), false)).toMatchObject({ show: "none", canRun: false });
  });

  it("a first try that failed keeps the banner, and says so", () => {
    const b = site({}, { researchRun: run({ status: "failed", error: "Research budget used." }) });
    expect(as(b)).toMatchObject({ badge: "not-run", show: "banner", hasResults: false, failed: { at: AT, error: "Research budget used." } });
  });

  it("a later try never hides good research: running, or failed", () => {
    const later = { id: "r2", started_at: NOW.toISOString(), finished_at: null, error: null, steps: {} };
    const going = as(site({}, { researchRun: run(), researchTry: { ...later, status: "running" } }));
    expect(going).toMatchObject({ badge: "running", show: "line", hasResults: true, running: { runId: "r2" }, reasons: [] });
    const failed = as(site({}, { researchRun: run(), researchTry: { ...later, status: "failed", error: "overloaded" } }));
    expect(failed).toMatchObject({ badge: "done", show: "line", lastAt: AT, failed: { error: "overloaded" } });
  });
});

describe("when a re-run is suggested", () => {
  const reasons = (b: SiteBundle, editable = true) => as(b, editable).reasons;
  const ran = (over: Partial<ResearchRunRow> = {}) => ({ researchRun: run(over) });

  it("the address changed, not just its spelling", () => {
    expect(reasons(site({ address: "45 Prince Edward Ave, Earlwood" }, ran()))).toEqual(["the address has changed since"]);
    expect(as(site({ address: "45 Prince Edward Ave, Earlwood" }, ran())).badge).toBe("rerun");
    for (const same of ["43 PRINCE EDWARD AVENUE EARLWOOD NSW 2206", "43 Prince Edward Avenue"]) expect(addressMoved(ADDRESS, same)).toBe(false);
    expect(addressMoved("4 Smith St", "43 Smith St")).toBe(true);
  });

  it("over three months old", () => {
    const at = (day: string) => ran({ finished_at: `${day}T03:00:00.000Z` });
    expect(reasons(site({}, at("2026-10-02")))).toEqual([]);
    expect(reasons(site({}, at("2026-10-01")))).toEqual(["it's over 3 months old"]);
  });

  it("the product moved by more than one bedroom or 25% in floor area; older runs didn't record it", () => {
    const beds = (n: string) => {
      const b = site({}, ran());
      return { ...b, scenario: { ...b.scenario!, product: { ...(b.scenario!.product as object), beds: n } as Json } };
    };
    expect(reasons(beds("5"))).toEqual([]);
    expect(reasons(beds("2"))).toEqual(["the product has changed since"]);
    expect(reasons(site({}, ran(), { gfaEach: 187 }))).toEqual([]);
    expect(reasons(site({}, ran(), { gfaEach: 190 }))).toEqual(["the product has changed since"]);
    expect(reasons(site({}, ran({ inputs: { address: ADDRESS } }), { gfaEach: 400 }))).toEqual([]);
  });

  it("half of it failed", () => {
    const steps = (claude: string, sales: string) => ran({ steps: { planning: done, claude: { status: claude }, sales_research: { status: sales }, sales: done } });
    expect(reasons(site({}, steps("done", "failed")))).toEqual(["the sales half didn't finish"]);
    expect(reasons(site({}, steps("failed", "done")))).toEqual(["the planning half didn't finish"]);
  });

  it("only to someone who can run it, from Full feasibility to Offer made", () => {
    const old = ran({ finished_at: "2026-06-01T00:00:00.000Z" });
    for (const status of ["full", "prior_to_offer", "offer"]) expect(reasons(site({ status }, old))).toHaveLength(1);
    for (const status of ["screening", "acquired"]) expect(as(site({ status }, old))).toMatchObject({ badge: "done", reasons: [] });
    expect(as(site({}, old), false)).toMatchObject({ badge: "done", reasons: [] });
  });
});
