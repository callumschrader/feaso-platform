import { describe, expect, it } from "vitest";
import { inFilter, listHref, listSummary, parseListQuery, pipelineRow, sortHref, sortRows, stageCounts, type PipelineRow, type ScenarioListRow, type SiteListRow } from "./list";
import { LIST_VERSION } from "./list-block";
import { openHref } from "./routes";

const summary = { verdictQuick: "go", verdictFull: "marginal", profit: 808602.4, marginOnCost: 0.199, residualLandValue: 2100000 };

describe("listSummary", () => {
  it("shows the verdict for the scenario's current view, the margin and the max offer", () => {
    expect(listSummary({ mode: "quick", status: "ok", summary })).toEqual({ verdict: "go", incomplete: false, marginOnCost: 0.199, maxOffer: 2100000 });
    expect(listSummary({ mode: "full", status: "ok", summary }).verdict).toBe("marginal");
  });
  it("is empty when nothing is saved, and ignores malformed values", () => {
    const none = { verdict: null, incomplete: false, marginOnCost: null, maxOffer: null };
    expect(listSummary(null)).toEqual(none);
    expect(listSummary({ mode: "full", status: null, summary: null })).toEqual(none);
    expect(listSummary({ mode: "full", status: "ok", summary: { verdictFull: "maybe", marginOnCost: "1" } })).toEqual(none);
  });
  it("marks incomplete results, keeping any figures", () => {
    expect(listSummary({ mode: "full", status: "incomplete", summary: null }).incomplete).toBe(true);
    expect(listSummary({ mode: "full", status: "incomplete", summary: { marginOnCost: 0.1 } })).toEqual({ verdict: null, incomplete: true, marginOnCost: 0.1, maxOffer: null });
  });
});

const ID = "00000000-0000-4000-8000-000000000001";
const site = (o: Partial<SiteListRow> = {}): SiteListRow => ({
  id: ID,
  name: "1 Test St",
  address: "1 Test St",
  site_area_m2: 600,
  council: "Waverley",
  status: "full",
  updated_at: "2026-12-10T00:00:00+00:00",
  active_scenario_id: "s",
  pathway_decision: null,
  not_proceeding: null,
  ...o,
});
const list = { version: LIST_VERSION, basis: "b", toResolve: 4, step: "sales", pathway: { key: "dual_occ_torrens:DA", label: "Dual occupancy + Torrens (DA)" }, packId: "CB-Area2", pack: "Canterbury-Bankstown" };
const scenario = (o: Partial<ScenarioListRow> = {}): ScenarioListRow => ({
  id: "s",
  dev_type: "duplex",
  dev_pathway: null,
  mode: "full",
  status: "ok",
  summary,
  computedAt: "2026-12-12T00:00:00.000Z",
  list,
  ...o,
});
const current = { results: true, list: true };

describe("pipelineRow", () => {
  it("an editor's row: rule pack, recommendation, count, the overview, the later date", () => {
    expect(pipelineRow(site(), scenario(), current, false)).toMatchObject({
      council: "Canterbury-Bankstown",
      packed: true,
      pathway: { mark: "Recommended", text: "Dual occupancy + Torrens (DA)" },
      toResolve: 4,
      href: `/sites/${ID}`,
      address: null,
      updated: "2026-12-12T00:00:00.000Z",
      resultsOld: false,
      listOld: null,
    });
  });

  it("a Viewer's row has no count and no recommendation; an adopted pathway shows to everyone", () => {
    expect(pipelineRow(site(), scenario(), { results: true, list: false }, true)).toMatchObject({ pathway: null, toResolve: null, listOld: null });
    const snap = { inputs: {}, controls: {}, variations: {}, route: null, permissibility: null, meta: {}, title: null };
    const pathway_decision = {
      pathway: "semi_torrens",
      route: "DA",
      recommended: null,
      reason: null,
      lots: null,
      before: snap,
      wrote: { ...snap, rules: { values: {} }, gfaAccepted: false },
      by: null,
      at: null,
    };
    for (const viewer of [true, false]) {
      expect(pipelineRow(site({ pathway_decision }), scenario({ dev_pathway: "semi_torrens" }), current, viewer).pathway).toEqual({ mark: "Adopted", text: "Semi-detached (DA)" });
    }
  });

  it("no saved block: blanks, never zero or 'none'", () => {
    expect(pipelineRow(site(), scenario({ list: null }), { results: true, list: false }, false)).toMatchObject({ toResolve: null, pathway: null, council: "Waverley", packed: false, listOld: null });
    expect(pipelineRow(site(), null, null, false)).toMatchObject({ verdict: null, toResolve: null, resultsOld: false });
  });

  it("an old count and recommendation are never shown, only how to refresh them; old results are flagged separately", () => {
    expect(pipelineRow(site(), scenario(), { results: false, list: false }, false)).toMatchObject({ resultsOld: true, listOld: "open", toResolve: null, pathway: null, marginOnCost: 0.199 });
    expect(pipelineRow(site(), scenario(), { results: true, list: false }, false)).toMatchObject({ resultsOld: false, listOld: "open" });
    // Someone who can't edit the site can't refresh it.
    expect(pipelineRow(site(), scenario(), { results: true, list: false }, false, false)).toMatchObject({ listOld: "owner", toResolve: null });
    // A block saved under older rules counts as old before any check.
    expect(pipelineRow(site(), scenario({ list: { ...list, version: LIST_VERSION - 1 } }), null, false)).toMatchObject({ listOld: "open", toResolve: null });
    expect(pipelineRow(site(), scenario(), null, false)).toMatchObject({ resultsOld: false, listOld: null, toResolve: 4 });
  });

  it("townhouses, and nothing to recommend", () => {
    expect(pipelineRow(site(), scenario({ dev_type: "townhouses" }), current, true).pathway).toEqual({ mark: null, text: "Townhouses" });
    expect(pipelineRow(site(), scenario({ list: { ...list, pathway: { ...list.pathway!, close: true } } }), current, false).pathway).toMatchObject({ mark: "Too close to call" });
    expect(pipelineRow(site(), scenario({ list: { ...list, pathway: null } }), current, false).pathway).toEqual({ mark: null, text: "None recommended" });
    expect(pipelineRow(site(), scenario({ list: { ...list, pathway: null, held: true } }), current, false).pathway).toEqual({ mark: null, text: "No recommendation yet" });
  });

  it("the archive's reason shows only while the site is Not proceeding", () => {
    const not_proceeding = { reason: "Sold", from: "full", by: null, at: null };
    expect(pipelineRow(site({ status: "not_proceeding", not_proceeding }), scenario(), current, false).archive?.reason).toBe("Sold");
    expect(pipelineRow(site({ not_proceeding }), scenario(), current, false).archive).toBeNull();
  });
});

describe("openHref", () => {
  it("opens every site on its overview, whatever its stage", () => {
    expect(openHref("x")).toBe("/sites/x");
    for (const status of ["screening", "full", "prior_to_offer", "not_proceeding"]) expect(pipelineRow(site({ status }), scenario(), null, false).href).toBe(openHref(site().id));
  });
});

describe("filters", () => {
  it("active is the four working stages; closed sites have their own filters", () => {
    const statuses = ["screening", "full", "full", "prior_to_offer", "offer", "acquired", "not_proceeding", "not_proceeding"];
    expect(stageCounts(statuses.map((status) => ({ status })))).toEqual({ active: 5, screening: 1, full: 2, prior_to_offer: 1, offer: 1, acquired: 1, not_proceeding: 2 });
    expect(statuses.filter((s) => inFilter(s, "active"))).toHaveLength(5);
    expect(statuses.filter((s) => inFilter(s, "not_proceeding"))).toHaveLength(2);
  });

  it("the URL: defaults, unknown values, and back again", () => {
    expect(parseListQuery({})).toEqual({ stage: "active", sort: "stage", dir: "desc" });
    expect(parseListQuery({ stage: "sold", sort: "profit", dir: "up" })).toEqual({ stage: "active", sort: "stage", dir: "desc" });
    expect(parseListQuery({ stage: ["full", "offer"], sort: "site" })).toEqual({ stage: "full", sort: "site", dir: "asc" });
    expect(listHref(parseListQuery({}))).toBe("/");
    for (const url of ["/?stage=full", "/?sort=margin", "/?stage=acquired&sort=margin&dir=asc", "/?sort=stage&dir=asc"]) {
      expect(listHref(parseListQuery(Object.fromEntries(new URLSearchParams(url.slice(2)))))).toBe(url);
    }
  });

  it("a header sorts its way first, then the other way, keeping the filter", () => {
    expect(sortHref(parseListQuery({ stage: "full" }), "margin")).toBe("/?stage=full&sort=margin");
    expect(sortHref(parseListQuery({ stage: "full", sort: "margin" }), "margin")).toBe("/?stage=full&sort=margin&dir=asc");
  });
});

describe("sortRows", () => {
  const row = (name: string, o: Partial<PipelineRow>): PipelineRow => ({ ...pipelineRow(site({ name }), scenario(), current, false), ...o });
  const names = (rows: PipelineRow[]) => rows.map((r) => r.name);

  it("default: furthest stage first, then the most recently updated", () => {
    const rows = [
      row("a", { stage: "screening", updated: "2026-12-19T00:00:00Z" }),
      row("b", { stage: "offer", updated: "2026-12-01T00:00:00Z" }),
      row("c", { stage: "full", updated: "2026-12-02T00:00:00Z" }),
      row("d", { stage: "full", updated: "2026-12-03T00:00:00Z" }),
    ];
    expect(names(sortRows(rows, "stage", "desc"))).toEqual(["b", "d", "c", "a"]);
  });

  it("blanks go last in both directions", () => {
    const rows = [row("none", { marginOnCost: null }), row("low", { marginOnCost: 0.1 }), row("high", { marginOnCost: 0.3 })];
    expect(names(sortRows(rows, "margin", "desc"))).toEqual(["high", "low", "none"]);
    expect(names(sortRows(rows, "margin", "asc"))).toEqual(["low", "high", "none"]);
  });

  it("verdicts run Go, Marginal, No-go; names sort by their numbers", () => {
    const v = [row("n", { verdict: "no-go" }), row("g", { verdict: "go" }), row("m", { verdict: "marginal" })];
    expect(names(sortRows(v, "verdict", "asc"))).toEqual(["g", "m", "n"]);
    expect(names(sortRows([row("10 Ash St", {}), row("2 Ash St", {})], "site", "asc"))).toEqual(["2 Ash St", "10 Ash St"]);
  });
});
