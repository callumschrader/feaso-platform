import { describe, expect, it } from "vitest";
import { lookUpPlanning } from "./lookup.ts";
import type { Pt, Ring } from "./plane.ts";
import { ALONG_M, MAX_PROPERTIES, fetchStreetSurvey, isBattleAxe, streetPaths, streetRun, surveyStreet } from "./street-survey.ts";
import { replayFetch } from "./test-fetch.ts";

const quiet = { attempts: 1, backoffMs: 0 };

async function surveyOf(lookup: "neville" | "marrickville") {
  const r = await lookUpPlanning(replayFetch([lookup]), lookup === "neville" ? "59 Neville St, Marrickville" : "10 Cary St, Marrickville", { ...quiet, now: new Date("2026-12-22T00:00:00Z") });
  const front = r.site!.analysis!.frontages.find((f) => f.role === "primary")!;
  const fetchFn = replayFetch([`${lookup}-street`]);
  const s = await fetchStreetSurvey(fetchFn, { street: front.road, site: { rings: r.property!.rings!, front } }, quiet);
  return { s, front, calls: fetchFn.calls };
}

describe("street lot survey on recorded cadastre (Neville St, 22 Dec 2026)", () => {
  it("lists the street's properties, both sides, within 250 m, nearest first, without the site itself", async () => {
    const { s, front } = await surveyOf("neville");
    expect(front.road).toBe("NEVILLE ST");
    expect(s.status).toBe("found");
    const lots = s.survey!.lots;
    expect(lots.length).toBeGreaterThan(40);
    expect(lots.length).toBeLessThanOrEqual(MAX_PROPERTIES);
    expect(lots.every((l) => l.distanceM! <= ALONG_M)).toBe(true);
    expect(lots.map((l) => l.distanceM)).toEqual([...lots.map((l) => l.distanceM)].sort((a, b) => a! - b!));
    expect(lots.some((l) => l.address === "59 Neville Street Marrickville")).toBe(false);
    // Both sides: odd and even numbers.
    expect(lots.some((l) => /^\d*[13579][a-z]? Neville/i.test(l.address ?? ""))).toBe(true);
    expect(lots.some((l) => /^\d*[02468][a-z]? Neville/i.test(l.address ?? ""))).toBe(true);
  });

  it("measures area from MGA geometry and frontage along the street", async () => {
    const lots = (await surveyOf("neville")).s.survey!.lots;
    const at = (a: string) => lots.find((l) => l.address === a)!;
    // 59 Neville's approved neighbour pattern: 55 Neville, ~278 m² on a ~5.8 m frontage.
    expect(at("55 Neville Street Marrickville")).toMatchObject({ counts: true, why: null, origin: "cadastre" });
    expect(at("55 Neville Street Marrickville").area).toBeCloseTo(277.9, 0);
    expect(at("55 Neville Street Marrickville").frontage).toBeCloseTo(5.81, 1);
  });

  it("leaves out strata parents, battle-axe lots and corner lots addressed on another street, with the reason", async () => {
    const lots = (await surveyOf("neville")).s.survey!.lots;
    const at = (a: string) => lots.find((l) => l.address === a)!;
    expect(at("61 Neville Street Marrickville")).toMatchObject({ counts: false, why: "Strata scheme (parent lot)" });
    expect(at("67 Neville Street Marrickville")).toMatchObject({ counts: false, why: "Battle-axe lot" });
    expect(at("238 Addison Road Marrickville")).toMatchObject({ counts: false, why: "Addressed on another street" });
    // A corner lot addressed on this street still counts, with a note.
    expect(at("65 Neville Street Marrickville")).toMatchObject({ counts: true, why: "Corner lot" });
  });

  it("Cary St surveys too", async () => {
    const { s, front } = await surveyOf("marrickville");
    expect(front.road).toBe("CARY ST");
    expect(s.status).toBe("found");
    expect(s.survey!.lots.filter((l) => l.counts).length).toBeGreaterThan(10);
    expect(s.survey!.lots.some((l) => l.address?.startsWith("10 Cary"))).toBe(false);
  });

  it("a service that fails gives 'failed', never an empty street read as surveyed", async () => {
    const r = await lookUpPlanning(replayFetch(["neville"]), "59 Neville St, Marrickville", { ...quiet, now: new Date("2026-12-22T00:00:00Z") });
    const front = r.site!.analysis!.frontages.find((f) => f.role === "primary")!;
    const s = await fetchStreetSurvey(replayFetch([]), { street: front.road, site: { rings: r.property!.rings!, front } }, quiet);
    expect(s).toMatchObject({ status: "failed", survey: null });
  });
});

describe("geometry", () => {
  // A 10 × 30 m lot drawn clockwise, the street along y = 0 (below it).
  const lot: Ring = [[0, 0], [0, 30], [10, 30], [10, 0], [0, 0]];
  const street = [{ name: "TEST ST", rings: [[[-50, -20], [-50, 0], [60, 0], [60, -20], [-50, -20]] as Ring] }];

  it("streetRun: the boundary on the street", () => {
    expect(streetRun(lot, street)!.lengthM).toBeCloseTo(10, 6);
    expect(streetRun(lot, [{ name: "OTHER", rings: [[[100, 100], [101, 100], [101, 101], [100, 100]]] }])).toBeNull();
  });

  it("isBattleAxe: a 3.5 m handle opening to 15 m", () => {
    const axe: Ring = [[0, 0], [0, 30], [-5, 30], [-5, 60], [10, 60], [10, 30], [3.5, 30], [3.5, 0], [0, 0]];
    const run = streetRun(axe, street)!;
    expect(run.lengthM).toBeCloseTo(3.5, 6);
    expect(isBattleAxe(axe, run)).toBe(true);
    expect(isBattleAxe(lot, streetRun(lot, street)!)).toBe(false);
  });

  it("streetPaths keeps only the named street near the site", () => {
    const centre: Pt = [0, 0];
    const lines = [
      { name: "TEST ST", paths: [[[-1000, 0], [-200, 0], [0, 0], [200, 0], [1000, 0]] as Ring] },
      { name: "OTHER RD", paths: [[[0, -100], [0, 100]] as Ring] },
    ];
    const paths = streetPaths(lines, "Test Street", centre);
    expect(paths).toHaveLength(1);
    // The vertex beyond the strip is kept so the line reaches its edge; the straight line simplifies to its ends.
    expect(paths[0]).toEqual([[-1000, 0], [1000, 0]]);
  });

  it("surveyStreet: no corridor of that name → no lots and a note", () => {
    const s = surveyStreet({ street: "NOWHERE ST", site: { rings: [lot], front: { a: [0, 0], b: [10, 0] } }, properties: [], corridors: street, parcels: [] });
    expect(s.lots).toEqual([]);
    expect(s.notes[0]).toMatch(/no road corridor named NOWHERE ST/);
  });
});
