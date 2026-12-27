import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { buildEngineRequest } from "./engine-request";
import { readFacts, writeFacts } from "./facts";
import { pathwayEvaluation, pathwayInputs } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import {
  evidenceExtras,
  floodEntry,
  floodLand,
  floodNote,
  hazardOf,
  parseFlood,
  parseFloodDecision,
  parseProposedLots,
  parseStreetLots,
  patternLines,
  planFlood,
  proposedWarnings,
  readStreetLots,
  streetAuthority,
  streetSource,
  type Flood,
  type StreetLots,
} from "./site-evidence";
import { benchmarkBundle } from "./test-bundle";
import type { Json, PlanningRunRow, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-22T02:00:00.000Z";
const TODAY = "2026-12-22";

/** 59 Neville St with its recorded lookup, the DP area and frontage, confirmed. */
async function neville(): Promise<SiteBundle> {
  const l = await lookUpPlanning(replayFetch(["neville"]), FIXTURES.neville.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0);
  b.site = { ...b.site, address: "59 Neville St, Marrickville", lot_dp: null, zone: null, controls: {}, site_area_m2: null, frontage_m: null };
  b.site = { ...b.site, ...planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS).patch } as SiteRow;
  b.site = { ...b.site, site_area_m2: 551.3, site_area_accepted: true, frontage_m: 11.53, frontage_accepted: true };
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: [] } as PlanningRunRow;
  return b;
}

const withFact = (b: SiteBundle, key: "streetLots" | "proposedLots" | "flood", value: unknown, authority: "cadastre" | "user" | "plan" | "flood_certificate" = "user", accepted = true): SiteBundle => {
  const facts = readFacts(b.site.facts);
  facts[key] = { value: value as Json, source: "test", sourceUrl: null, authority, accepted, runId: null, at: AT, by: "u" };
  return { ...b, site: { ...b.site, facts: writeFacts(facts) } };
};

/** Council's Neville St table (DA/2025/0378): 30 lots, 253–561 m², 5.6–13 m. A few of them. */
const NEVILLE: StreetLots = {
  street: "NEVILLE ST",
  alongM: 250,
  checkedAt: TODAY,
  notes: [],
  lots: [
    { id: "1", address: "70 Neville Street Marrickville", lotDp: null, area: 253.1, frontage: 6.77, counts: true, why: null, origin: "cadastre", distanceM: 147 },
    { id: "2", address: "74 Neville Street Marrickville", lotDp: null, area: 268.2, frontage: 6.86, counts: true, why: null, origin: "cadastre", distanceM: 134 },
    { id: "3", address: "55 Neville Street Marrickville", lotDp: null, area: 277.9, frontage: 5.81, counts: true, why: null, origin: "cadastre", distanceM: 15 },
    { id: "4", address: "102 Neville Street Marrickville", lotDp: null, area: 413.1, frontage: 10.76, counts: true, why: null, origin: "cadastre", distanceM: 20 },
    { id: "5", address: "53 Neville Street Marrickville", lotDp: null, area: 540.3, frontage: 11.46, counts: true, why: null, origin: "cadastre", distanceM: 23 },
    { id: "6", address: "61 Neville Street Marrickville", lotDp: null, area: 558.5, frontage: 11.56, counts: false, why: "Strata scheme (parent lot)", origin: "cadastre", distanceM: 11 },
    { id: "7", address: "67 Neville Street Marrickville", lotDp: null, area: 492.6, frontage: 3.37, counts: false, why: "Battle-axe lot", origin: "cadastre", distanceM: 46 },
  ],
};

describe("street lot survey", () => {
  it("parses what the browser sends back; a lot left out needs a reason", () => {
    expect(parseStreetLots(NEVILLE)).toEqual({ ok: true, value: NEVILLE });
    const bad = parseStreetLots({ ...NEVILLE, lots: [{ ...NEVILLE.lots[0], counts: false, why: "" }, { id: "x", origin: "user", counts: true, area: -1 }] });
    expect(bad.ok === false && bad.errors).toEqual(["Row 1 (70 Neville Street Marrickville): say why it's left out", "Row 2: area must be between 1 and 100,000 m²", "Row 2: a counted lot needs an area or a frontage", "Row 2: give the address"]);
    const none = parseStreetLots({ ...NEVILLE, lots: NEVILLE.lots.map((l) => ({ ...l, counts: false, why: "Not comparable" })) });
    expect(none.ok === false && none.errors).toEqual(["At least one lot must count"]);
  });

  it("is the cadastre's until a person changes or adds a row", () => {
    expect(streetAuthority(NEVILLE)).toBe("cadastre");
    expect(streetAuthority({ ...NEVILLE, lots: [...NEVILLE.lots, { id: "p", address: "59A Neville St", lotDp: null, area: 278.6, frontage: 5.801, counts: true, why: null, origin: "precedent", distanceM: null }] })).toBe("user");
    expect(streetAuthority({ ...NEVILLE, lots: NEVILLE.lots.map((l, i) => (i ? l : { ...l, area: 250, edited: true })) })).toBe("user");
    expect(streetSource(NEVILLE)).toBe("Street lot survey of NEVILLE ST (NSW cadastre), 2026-12-22: 7 lots, 5 counted");
  });

  it("feeds the evaluator its counted lots only", async () => {
    const b = withFact(await neville(), "streetLots", NEVILLE, "cadastre");
    expect(readStreetLots(b)!.value.lots).toHaveLength(7);
    expect(evidenceExtras(b)).toEqual({ streetLots: NEVILLE.lots.filter((l) => l.counts).map((l) => ({ area: l.area, frontage: l.frontage })), streetSurvey: { street: "NEVILLE ST", checkedAt: TODAY } });
  });

  it("59 Neville before and after the survey: the limit moves; leaning on 2 of 5 lots is Marginal", async () => {
    const before = patternLines(pathwayEvaluation(await neville(), TODAY));
    const after = patternLines(pathwayEvaluation(withFact(await neville(), "streetLots", NEVILLE, "cadastre"), TODAY));
    const area = (ls: typeof before) => ls.find((l) => l.test.includes("lot area"))!;
    expect(area(before)).toMatchObject({ detail: "275.65 / 193 m² (+42.8%)", pattern: { basis: "precedents" } });
    // Only 70 and 74 Neville (253.1, 268.2 m²) are as small as 275.65 m².
    expect(area(after)).toMatchObject({ detail: "275.65 / 253.1 m² (+8.9%)", result: "unconfirmed", pattern: { basis: "street", count: 5, min: 253.1, median: 277.9, atOrBelow: 2, reliesOnOutliers: true } });
    expect(area(after).test).toBe("Street lot pattern: lot area (smallest of 5 lots in Neville St)");
    expect(area(after).note).toMatch(/Only 2 of 5 surveyed lots/);
  });

  it("changes nothing the engine reads", async () => {
    const b = await neville();
    expect(JSON.stringify(buildEngineRequest(withFact(b, "streetLots", NEVILLE)))).toBe(JSON.stringify(buildEngineRequest(b)));
  });
});

describe("proposed lots", () => {
  it("parses two lots and warns when they don't add up", () => {
    const p = parseProposedLots({ lots: [{ area: "278.6", frontage: 5.801 }, { area: 272.7, frontage: 5.731 }], authority: "plan", accepted: true });
    expect(p).toEqual({ ok: true, value: { lots: [{ area: 278.6, frontage: 5.801 }, { area: 272.7, frontage: 5.731 }], authority: "plan", accepted: true } });
    expect(parseProposedLots({ lots: [{ area: 10, frontage: 0 }] }).ok).toBe(false);
    expect(proposedWarnings(p.ok ? p.value : (null as never), 551.3, 11.53)).toEqual([]);
    expect(proposedWarnings(p.ok ? p.value : (null as never), 600, 11.53)).toEqual(["The lots add up to 551.3 m²; the site is 600 m²."]);
  });

  it("replace the equal halves in the evaluator; unticked, they hold the tests at Unconfirmed", async () => {
    const lots = [{ area: 278.6, frontage: 5.801 }, { area: 272.7, frontage: 5.731 }];
    const b = withFact(await neville(), "proposedLots", lots, "plan", false);
    expect(pathwayInputs(b)!.site).toMatchObject({ lots: [278.6, 272.7], lotFrontages: [5.801, 5.731], lotsConfirmed: false });
    const front = patternLines(pathwayEvaluation(b, TODAY)).find((l) => l.test.includes("frontage"))!;
    expect(front).toMatchObject({ detail: expect.stringMatching(/^5\.73 \/ 5\.73 m/), result: "unconfirmed" });
  });
});

const council: Flood = { mapping: "not affected", overland: "affected", hazard: "low", fplM: 12.85, aep1M: null, from: "council_map", date: "2026-12-21" };

describe("flood and overland flow", () => {
  it("reads hazard words", () => {
    expect([hazardOf("Floodway"), hazardOf("High hazard (H5)"), hazardOf("H6"), hazardOf("Low hazard"), hazardOf("Flood fringe"), hazardOf("affected")]).toEqual(["floodway", "high", "high", "low", "low", null]);
    // H categories (owner, 22 Dec 2026): H1–H2 low, H3–H4 medium, H5–H6 high. The live check returned a bare "H5".
    expect(["H1", "H2", "H3", "H4", "H5", "H6"].map(hazardOf)).toEqual(["low", "low", "medium", "medium", "high", "high"]);
    // An H category beats the words beside it, and the worse of two wins.
    expect([hazardOf("Low hazard (H4)"), hazardOf("H2 and H5"), hazardOf("Medium hazard"), hazardOf("moderate")]).toEqual(["medium", "high", "medium", "medium"]);
  });

  it("parses a record of the council's map: the day checked is needed, and an answer", () => {
    expect(parseFlood(council)).toEqual({ ok: true, value: council });
    const bad = parseFlood({ mapping: "not stated", overland: "not stated", from: "council_map" });
    expect(bad.ok === false && bad.errors).toEqual(["The day the map was checked"]);
    const none = parseFlood({ mapping: "not stated", overland: "not stated", from: "council_map", date: TODAY });
    expect(none.ok === false && none.errors).toEqual(["Say whether the council's mapping shows the site affected"]);
  });

  it("the note and checklist entry", () => {
    expect(floodNote(council)).toBe("Overland flow: affected (Low hazard, flood planning level 12.85 m AHD), per the council's flood map checked 2026-12-21.");
    const d = parseFloodDecision({ cost: 15000, months: 1 }, council);
    expect(d.ok && d.value).toMatchObject({ severity: "allow", cost: 15000, months: 1, phase: "approval" });
    expect(floodEntry(council, d.ok ? d.value : (null as never), undefined)).toEqual({ s: "Issue", sev: "allow", n: floodNote(council), cost: 15000, months: 1, phase: "approval" });
    // An existing Issue keeps its choice and figures; the finding is added to its note.
    expect(floodEntry(council, d.ok ? d.value : (null as never), { s: "Issue", sev: "stop", n: "Owner's note" })).toEqual({ s: "Issue", sev: "stop", n: `Owner's note ${floodNote(council)}` });
    // H1–H2: allowing for it needs a cost or months, as any allowance.
    const monthsOnly = parseFloodDecision({ months: 2 }, council);
    expect(floodEntry(council, monthsOnly.ok ? monthsOnly.value : (null as never), undefined)).toMatchObject({ s: "Issue", sev: "allow", months: 2 });
    // H3–H4 (unsafe for people and vehicles): Needs review until a cost is given or deal-breaker is chosen; never allow-for-it by default.
    const medium = { ...council, hazard: "medium" as const };
    const dec = (raw: object) => { const r = parseFloodDecision(raw, medium); if (!r.ok) throw new Error(r.errors.join()); return r.value; };
    expect(dec({}).severity).toBe("allow");
    expect(floodEntry(medium, dec({}), undefined)).toMatchObject({ s: "Needs review" });
    expect(floodEntry(medium, dec({ months: 3 }), undefined)).toMatchObject({ s: "Needs review" });
    expect(floodEntry(medium, dec({ cost: 0 }), undefined)).toMatchObject({ s: "Needs review" });
    expect(floodEntry(medium, dec({ cost: 25000, months: 3 }), undefined)).toMatchObject({ s: "Issue", sev: "allow", cost: 25000, months: 3 });
    expect(floodEntry(medium, dec({ severity: "stop" }), undefined)).toMatchObject({ s: "Issue", sev: "stop" });
    // H5–H6: deal-breaker by default.
    const high = { ...council, hazard: "high" as const };
    const h = parseFloodDecision({}, high);
    expect(h.ok && floodEntry(high, h.value, undefined)).toMatchObject({ s: "Issue", sev: "stop" });
    // Not affected at all clears it.
    const clear = { ...council, overland: "not affected" as const, hazard: null };
    expect(floodEntry(clear, { severity: "allow", cost: null, months: null, phase: "approval", note: floodNote(clear) }, undefined)?.s).toBe("Clear / complies");
  });

  it("a person's map record can't replace a certificate on file", () => {
    const b = withFact(benchmarkBundle(0), "flood", { ...council, from: "flood_certificate", date: "2026-11-20" }, "flood_certificate");
    const d = parseFloodDecision({}, council);
    expect(planFlood(b, council, d.ok ? d.value : (null as never), { userId: "u", at: AT })).toEqual({ refused: expect.stringContaining("outranks a record of the map") });
  });

  it("planFlood writes the fact and the checklist", () => {
    const d = parseFloodDecision({}, council);
    const p = planFlood(benchmarkBundle(0), council, d.ok ? d.value : (null as never), { userId: "u", at: AT });
    if ("refused" in p) throw new Error(p.refused);
    expect(readFacts(p.bundle.site.facts).flood).toMatchObject({ authority: "user", source: "Council flood map 2026-12-21" });
    expect((p.patch.checks as Record<string, { s: string }>)["Flood planning area"].s).toBe("Needs review");
  });

  it("as a hazard map: found or clear, named, and a certificate outranks the s10.7", async () => {
    expect(floodLand(council)).toEqual({ status: "found", classes: ["Low hazard"], by: "the council's flood map" });
    expect(floodLand({ ...council, overland: "not affected", hazard: null, from: "flood_certificate" })).toEqual({ status: "not found", classes: [], certificate: true, by: "the council flood certificate" });
    expect(floodLand({ ...council, overland: "not stated", hazard: null })).toBeNull();

    const b = withFact(await neville(), "flood", { ...council, from: "flood_certificate", hazard: "high" }, "flood_certificate");
    // An s10.7 on file saying "not affected" doesn't win.
    const facts = readFacts(b.site.facts);
    facts.certificate = { value: { date: "2026-11-01", findings: { flood: { status: "not affected", class: null } } } as unknown as Json, source: "s10.7", sourceUrl: null, authority: "s10.7", accepted: true, runId: null, at: AT, by: "u" };
    const both = { ...b, site: { ...b.site, facts: writeFacts(facts) } };
    expect(pathwayInputs(both)!.site.land.flood).toMatchObject({ status: "found", classes: ["High hazard"], by: "the council flood certificate" });
    // A person's map record doesn't beat an applied s10.7.
    const mapOnly = withFact({ ...both, site: { ...both.site, facts: writeFacts({ ...facts, flood: undefined }) } }, "flood", council, "user");
    expect(pathwayInputs(mapOnly)!.site.land.flood).toMatchObject({ status: "not found", certificate: true });
  });
});

describe("patternText", () => {
  it("describes the street, or says there's no survey", async () => {
    const { patternText } = await import("./site-evidence");
    expect(patternText({ measure: "lot", pattern: { basis: "street", count: 30, min: 253, lowerQuartile: 262.5, median: 277.9, atOrBelow: 2, reliesOnOutliers: true, street: "NEVILLE ST", checkedAt: "2026-12-22" } })).toBe(
      "Neville St, surveyed 2026-12-22: 30 lots counted, median 277.9 m², lower quartile 262.5 m²; yours is no bigger than 2 of them.",
    );
    expect(patternText({ measure: "frontage_each", pattern: { basis: "precedents", count: null, min: null, lowerQuartile: null, median: null, atOrBelow: null, reliesOnOutliers: false, street: null, checkedAt: null } })).toMatch(/^No street lot survey yet/);
    expect(patternText({ measure: "lot" })).toBeNull();
  });
});

describe("floodLines", () => {
  it("open until the council's mapping is answered; the s10.7 alone doesn't settle it", async () => {
    const { floodLines } = await import("./site-evidence");
    const b = benchmarkBundle(0);
    expect(floodLines(b, "not found")).toEqual({
      done: false,
      lines: [
        { label: "LEP flood planning map", text: "Not affected per map (confirm via s10.7)", state: "clear" },
        { label: "s10.7 certificate", text: "Not applied yet", state: "open" },
        { label: "Council flood mapping and overland flow", text: expect.stringMatching(/^To do/), state: "open" },
      ],
    });
    const filed = withFact(b, "flood", council, "user");
    const r = floodLines(filed, "failed");
    expect(r.done).toBe(true);
    expect(r.lines[0].state).toBe("open");
    expect(r.lines[2]).toMatchObject({ label: "Council flood map", state: "affected", text: floodNote(council) });
  });
});

describe("site street key and flood layer", () => {
  it("from the matched NSW address, else the site's", async () => {
    const { siteStreetKey, floodLayerStatus } = await import("./site-evidence");
    const b = await neville();
    expect(siteStreetKey(b)).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(siteStreetKey({ ...b, planning: null })).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(siteStreetKey({ site: { ...b.site, address: "Somewhere" }, planning: null })).toBeNull();
    expect(floodLayerStatus(b)).toMatch(/found|not found/);
    expect(floodLayerStatus({ planning: null })).toBeNull();
  });
});
