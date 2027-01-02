import { beforeAll, describe, expect, it } from "vitest";
import { lookUpPlanning } from "../planning/lookup";
import { interpret } from "../planning/interpret";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { PACKS } from "../rules/packs";
import { pathwayInputs } from "../sites/pathways";
import { planFill, planningProposals } from "../sites/proposals";
import { benchmarkBundle } from "../sites/test-bundle";
import type { PlanningRunRow, SiteRow } from "../sites/types";
import { deemedFrom } from "./cdc";
import { evaluatePathways } from "./evaluate";
import type { FloodCertification, MapLand, PathwayMoney, PathwayOption, PathwaySite, VariationCertificate } from "./types";

/** A 624 m² mid-block lot, 14.02 m wide (the pathway benchmark's first site), attached, one car space each. */
let site: PathwaySite;
let money: PathwayMoney;
const BEFORE = "2027-01-31";
const FEB = "2027-02-01";

beforeAll(async () => {
  const at = "2026-12-14T02:00:00.000Z";
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(at), backoffMs: 0, attempts: 1 });
  const b = benchmarkBundle(0, { inputs: { priceOverride: 2650000, gfaEach: 154, buildRate: 3500 } });
  b.site = { ...b.site, address: FIXTURES.earlwood.address, site_area_m2: 624, frontage_m: 14.02, zone: null, controls: {} };
  const { patch, proposals } = planFill(b.site, planningProposals(l, interpret(l.layers, "2026-12-14", l.lmr?.screen ?? null), b), "r", at, PACKS);
  b.site = { ...b.site, ...patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: at, finished_at: at, updated_at: at, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: JSON.parse(JSON.stringify(proposals)) } as PlanningRunRow;
  const x = pathwayInputs(b)!;
  money = x.money;
  site = { ...x.site, form: "attached", cars: 1, widths: [{ setbackM: 4.5, widthM: 14.02 }], widthConfirmed: true, permission: { confirmed: true } };
});

const ev = (o: Partial<PathwaySite> = {}, today = FEB) => {
  const r = evaluatePathways({ ...site, ...o }, money, today);
  if (r.state !== "evaluated") throw new Error(r.reason);
  return r;
};
const cdc = (o: Partial<PathwaySite> = {}, today = FEB): PathwayOption => ev(o, today).options.find((x) => x.key === "dual_occ_torrens:CDC")!;
const test = (o: PathwayOption, id: string) => o.tests.find((t) => t.id === id);
const wide = (widthM: number) => ({ widths: [{ setbackM: 4.5, widthM }] });
const BOTH = ["cl 3B.8(2)", "cl 3B.18(5)"];
const certificate = (x: Partial<VariationCertificate> = {}): VariationCertificate => ({ outcome: "approved", date: "2027-03-01", standards: BOTH, conditions: null, ...x });

describe("variation certificates, from 1 Feb 2027 (Codes SEPP Sch 12)", () => {
  it("a 14.02 m lot may qualify: two of three variations, one extra month, never ranked", () => {
    const r = ev();
    const o = cdc();
    expect([o.state, test(o, "width_min")?.result]).toEqual(["needs-certificate", "certificate"]);
    expect(o.certificate).toEqual({ status: "needed", standards: BOTH, clauses: "Codes SEPP Sch 12 cl 1 and 19", fee: 711, max: 3 });
    expect(o.months).toEqual({ approve: 3, subdivision: 3 });
    expect(r.ranking).not.toContain("dual_occ_torrens:CDC");
    expect(test(o, "width_min")!.note).toMatch(/Uses 2 of 3 variations, council fee \$711\. The council can refuse, with no appeal/);
    for (const words of [/two storeys/, /One car space/, /driveway no wider than 3 m/, /garage door openings no wider than 3 m/, /compatible with the dwelling and the streetscape/, /can refuse/]) expect(o.checks.join("\n")).toMatch(words);
  });

  it("12 m is in, just under isn't, and 15 m needs none", () => {
    expect([cdc(wide(12)).state, cdc(wide(11.99)).state, test(cdc(wide(15)), "width_min")?.result]).toEqual(["needs-certificate", "no-go", "pass"]);
  });

  it("detached dwellings or a second car space rule it out, and say what it would need", () => {
    const detached = cdc({ form: "detached" });
    const cars = cdc({ cars: 2 });
    expect([detached.state, cars.state]).toEqual(["no-go", "no-go"]);
    expect(test(detached, "width_min")!.note).toMatch(/would need attached dwellings/);
    expect(test(cars, "width_min")!.note).toMatch(/one car space for each dwelling \(the product has 2\)/);
  });

  it("any other failure keeps it a No-go", () => expect(cdc({ area: { value: 390, confirmed: true } }).state).toBe("no-go"));

  it("height up to 9 m is a third, within the LEP's own limit", () => {
    const o = cdc({ proposedHeight: 9, heightMap: 9 });
    expect([o.state, o.certificate?.standards.length, o.certificate?.fee]).toEqual(["needs-certificate", 3, 889]);
    expect([cdc({ proposedHeight: 9.1, heightMap: 12 }).state, cdc({ proposedHeight: 9, heightMap: 8.5 }).state]).toEqual(["no-go", "no-go"]);
  });

  it("before 1 Feb it's a No-go that says what's coming; lodged before then, never", () => {
    const o = cdc({}, BEFORE);
    expect([o.state, o.certificate]).toEqual(["no-go", undefined]);
    expect(test(o, "width_min")!.note).toMatch(/lodged from 1 Feb 2027, the council may allow this/);
    const lodged = cdc({ lodgement: { application: "CDC", date: BEFORE, planned: false } }, "2027-06-01");
    expect(lodged.state).toBe("no-go");
    expect(test(lodged, "width_min")!.note).toMatch(/Lodged before 1 Feb 2027, so a variation certificate isn't available/);
  });

  it("a CDC planned for February is tested on February's rules today", () => {
    expect(cdc({ lodgement: { application: "CDC", date: FEB, planned: true } }, "2027-01-02").state).toBe("needs-certificate");
  });

  it("only a recorded approval, or deemed approval, of every standard it needs makes it a pass", () => {
    for (const outcome of ["approved", "deemed"] as const) {
      const o = cdc({ variationCertificate: certificate({ outcome }) });
      expect([o.certificate?.status, test(o, "width_min")?.result, test(o, "width_min")?.limit]).toEqual([outcome, "pass", 12]);
      expect(["go", "marginal"]).toContain(o.state);
      expect(o.months.approve).toBe(2);
      expect(o.rules.controls.minFront?.source).toMatch(/^Variation certificate (deemed )?approved 1 Mar 2027/);
    }
    expect(cdc({ variationCertificate: certificate({ standards: ["cl 3B.8(2)"] }) }).state).toBe("needs-certificate");
  });

  it("an approval can't stretch past a limit, other failures or the maximum", () => {
    expect(cdc({ ...wide(11.5), variationCertificate: certificate({ outcome: "deemed" }) }).state).toBe("no-go");
    expect(cdc({ area: { value: 390, confirmed: true }, variationCertificate: certificate({ outcome: "deemed" }) }).state).toBe("no-go");
    expect(cdc({ variationCertificate: certificate({ standards: [...BOTH, "trees", "pools"] }) }).state).toBe("needs-certificate");
  });

  it("an unconfirmed width stays unconfirmed, certificate or not", () => {
    expect(test(cdc({ widthConfirmed: false }), "width_min")!.note).toMatch(/a survey settles that part/);
    expect(test(cdc({ widthConfirmed: false, variationCertificate: certificate() }), "width_min")?.result).toBe("unconfirmed");
  });

  it("a refusal is a No-go", () => {
    const o = cdc({ variationCertificate: certificate({ outcome: "refused" }) });
    expect([o.state, test(o, "width_min")!.note]).toEqual(["no-go", expect.stringMatching(/council refused the variation certificate on 1 Mar 2027/)]);
  });
});

describe("each dwelling's width (cl 3B.13(4)(a), No 691 item [17])", () => {
  const w = (o: Partial<PathwaySite>, today: string) => cdc(o, today).tests.find((t) => t.measure === "dwelling_width")!;
  it("before: 6.5 m with front parking, whatever the lot. 14.02 m gives 6.11 m each", () => {
    expect(w({}, BEFORE)).toMatchObject({ actual: 6.11, limit: 6.5, result: "fail" });
  });
  it("from 1 Feb: 5 m on a lot under 15 m, so 14.02 m passes", () => expect(w({}, FEB)).toMatchObject({ actual: 6.11, limit: 5, result: "pass" }));
  it("from 1 Feb: 6.5 m at 15 m or wider with front parking", () => expect(w(wide(15), FEB)).toMatchObject({ actual: 6.6, limit: 6.5, result: "pass" }));
  it("5 m where parking comes from a lane, before and after", () => {
    for (const day of [BEFORE, FEB]) expect(w({ ...wide(16), siteType: "rear_lane" }, day).limit).toBe(5);
  });
  it("detached dwellings lose the gap between them: 3 m before, 1.8 m at ground level after (item [16])", () => {
    expect([w({ ...wide(18), form: "detached" }, BEFORE).actual, w({ ...wide(18), form: "detached" }, FEB).actual]).toEqual([6.6, 7.2]);
  });
  it("front and back can't be tested, so it's unconfirmed and says why", () => expect(w({ form: null }, FEB)).toMatchObject({ result: "unconfirmed", detail: expect.stringMatching(/behind another/) }));
});

describe("flood control lots (cl 3B.5)", () => {
  const wideEnough = wide(16);
  const flood = (...classes: string[]): Partial<PathwaySite> => ({ ...wideEnough, land: { ...site.land, flood: { status: "found", classes } as MapLand } });
  const answers = (x: Partial<FloodCertification["answers"]> = {}): FloodCertification => ({ by: "engineer", date: "2027-02-10", answers: { storage: "clear", floodway: "clear", flowPath: "clear", highHazard: "clear", highRisk: "clear", ...x } });
  const at = (o: Partial<PathwaySite>) => test(cdc(o), "flood_certified")!;
  it("each of the five categories is a No-go until certified", () => {
    for (const c of ["Flood storage area", "Floodway", "Flow path", "High hazard", "High risk area"]) expect([c, at(flood(c)).result]).toEqual([c, "fail"]);
  });
  it("other flood land needs certifying", () => {
    for (const c of ["Flood affected", "Medium hazard", "Overland flow"]) expect([c, at(flood(c)).result, at(flood(c)).detail]).toEqual([c, "unconfirmed", expect.stringMatching(/Needs certification/)]);
  });
  it("certified clear of all five passes, and lists the other standards", () => {
    const o = cdc({ ...flood("Floodway"), floodCertification: answers() });
    expect(test(o, "flood_certified")!.result).toBe("pass");
    expect(o.checks.join()).toMatch(/cl 3B\.5\(2\)/);
  });
  it("one category not stated isn't clear; one affected is a No-go", () => {
    expect(at({ ...flood("Flood affected"), floodCertification: answers({ highRisk: "not stated" }) })).toMatchObject({ result: "unconfirmed", detail: expect.stringMatching(/high risk area/) });
    expect(at({ ...flood("Flood affected"), floodCertification: answers({ flowPath: "affected" }) }).result).toBe("fail");
    // A floodway on the map stands while the certificate doesn't answer it.
    expect(at({ ...flood("Floodway"), floodCertification: answers({ floodway: "not stated" }) }).result).toBe("fail");
  });
  it("an unread map is never clear", () => expect(at({ ...wideEnough, land: { ...site.land, flood: { status: "failed", classes: [] } } }).result).toBe("unconfirmed"));
  it("no variation certificate covers it", () => expect(cdc({ ...flood("Floodway"), ...wide(14), variationCertificate: certificate() }).state).toBe("no-go"));
});

describe("deemed approval", () => {
  it("counts from the day after the fee, 14 days with a certifier and 20 with the council, and needs the period to have run out", () => {
    expect([deemedFrom("2027-02-01", "certifier"), deemedFrom("2027-02-01", "council")]).toEqual(["2027-02-16", "2027-02-22"]);
  });
  it("leaves out 20 December to 10 January", () => {
    // 18 and 19 December, then 11 to 22 January.
    expect(deemedFrom("2027-12-17", "certifier")).toBe("2028-01-23");
    // The council's 20: 18 and 19 December, then 11 to 28 January.
    expect(deemedFrom("2027-12-17", "council")).toBe("2028-01-29");
    // Paid during the break: the count starts on 11 January. The last day before it and the first after it count.
    for (const paid of ["2027-12-20", "2027-12-25", "2028-01-10"]) expect([deemedFrom(paid, "certifier"), deemedFrom(paid, "council")]).toEqual(["2028-01-25", "2028-01-31"]);
    expect(deemedFrom("2027-12-05", "certifier")).toBe("2027-12-20");
  });
});
