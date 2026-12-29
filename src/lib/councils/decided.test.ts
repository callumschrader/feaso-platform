import { describe, expect, it } from "vitest";
import { areaProblems, decideAreas, missingTypes, type DecideInput } from "./decided.ts";
import type { DraftRead } from "./draft.ts";
import type { FinderResult } from "./finder.ts";
import type { Candidate, CouncilOutput, PlanLand } from "./validate.ts";

const NONE: CouncilOutput = { document: { title: "", version: null }, rules: [], none: [], permissions: [], levies: [], majorRoads: null, elsewhere: [], unreadable: [] };
const read = (document_id: string, over: Partial<CouncilOutput> = {}): DraftRead => ({ id: `r-${document_id}`, document_id, pages: [1], status: "ok", created_at: "2026-12-28T01:00:00Z", output: { ...NONE, ...over } });
const doc = (id: string, type: "lep" | "dcp" | "contributions", title: string, found = {}): DecideInput["documents"][number] => ({ id, type, title, page_count: 9, parts: null, scanned: [], found });
const limited = (map: "fsr" | "lot_size" | "clause" | "other", ...names: string[]) => ({ slot: "fsr", clause: "cl 4.4Z", areas: { map, names }, quotes: [{ page: 5, quote: "", state: "found" }] }) as unknown as Candidate;
const land = (name: string | null, suburbs: string[], over: Partial<PlanLand> = {}): PlanLand => ({ instrument: "", doc: "contributions", clause: "", quotes: [{ page: 3, quote: `land in ${name}`, state: "found" }], flags: [], whole: !name, name, suburbs, partly: [], unread: [], otherPlans: [], ...over });
const LEP = doc("lep", "lep", "Madeup LEP 2020");
const DCP = doc("dcp", "dcp", "Madeup DCP 2022");
const EAST = doc("e", "contributions", "Port Madeup Section 7.11 Contributions Plan 2016");
const WEST = doc("w", "contributions", "Oldtown Section 94 Contributions Plan 2004");
const suburbs = { inside: ["Easton", "Port Easton", "Westville"], near: ["Border"] };
const decide = (over: Partial<DecideInput> = {}) => decideAreas({ council: "Madeup", isUpdate: false, method: "none", areas: [], decided: { suburbs }, addresses: [], documents: [LEP, DCP], reads: [read("lep"), read("dcp")], finder: null, ...over });
const at = (localProvisions: string | null) => ({ address: "1 A St", lep: "Madeup LEP 2020", zone: "R2", localProvisions, fsr: [], lotSize: [], at: "" });

describe("do the rules differ by area?", () => {
  it("waits for something to be read", () => expect(decide({ reads: [] }).rules).toMatchObject({ by: "app", waiting: true, doubts: [] }));
  it("one set, when no rule read is limited to an area", () => expect(decide()).toMatchObject({ method: "none", areas: [], rules: { answer: expect.stringMatching(/^No:/), doubts: [] } }));
  it("says when the LEP hasn't been read", () => expect(decide({ reads: [read("dcp")] }).rules.evidence.map((e) => e.text).join()).toMatch(/The LEP hasn't been read/));
  it("by map area, with the clause and page as evidence", () => expect(decide({ reads: [read("lep", { rules: [limited("fsr", "Area 3")] })] })).toMatchObject({ method: "lep_maps", rules: { evidence: [{ text: "cl 4.4Z: only in Area 3", document: "Madeup LEP 2020", page: 5 }], doubts: [] } }));
  it("by Clause Application Map area: the test address says which, else a person does", () => {
    const reads = [read("lep", { rules: [limited("clause", "Area 1"), limited("clause", "Area 2")] })];
    expect(decide({ reads, addresses: [at("Area 2")] })).toMatchObject({ method: "clause_map", areas: [{ name: "Area 2" }], rules: { doubts: [] } });
    const unsure = decide({ reads });
    expect(unsure).toMatchObject({ method: "clause_map", areas: [], rules: { doubts: [expect.stringMatching(/Area 1 and Area 2/)] } });
    expect(areaProblems(unsure)).toHaveLength(1);
  });
  it("controls for a named place are information, not a reason to split the draft", () => expect(decide({ reads: [read("lep"), read("dcp", { rules: [limited("other", "Hilltop precinct")] })] })).toMatchObject({ method: "none", rules: { answer: expect.stringMatching(/Hilltop precinct are kept for information/), doubts: [] } }));
  it("a chapter for a former council only is a question, never passed over", () => expect(decide({ documents: [{ ...DCP, found: { place: { page: 1, text: "Former Oldtown LGA" } } }], reads: [read("dcp")] }).rules.doubts).toEqual([expect.stringMatching(/Former Oldtown LGA only/)]));
  it("a person's answer, or the pack's, stands", () => {
    expect(decide({ method: "clause_map", areas: [{ name: "Area 9" }] })).toMatchObject({ method: "clause_map", areas: [{ name: "Area 9" }], rules: { by: "person", doubts: [] } });
    expect(decide({ decided: { rules: "person" }, reads: [read("lep", { rules: [limited("fsr", "Area 3")] })] })).toMatchObject({ method: "none", rules: { by: "person" } });
    expect(decide({ isUpdate: true, method: "lep_maps" }).rules).toMatchObject({ by: "pack", doubts: [] });
  });
});

describe("which contributions plan applies where?", () => {
  const two = (a: PlanLand, b: PlanLand, over: Partial<DecideInput> = {}) => decide({ documents: [EAST, WEST], reads: [read("e", { land: a }), read("w", { land: b })], ...over });
  const [E, W] = [land("City of Port Madeup", ["easton", "Port Easton"]), land("the City of Oldtown", ["Westville"])];
  it("one plan for the whole council needs no areas", () => {
    expect(decide({ documents: [EAST], reads: [read("e", { land: land(null, []) })] })).toMatchObject({ areas: [], contributions: { answer: "One set of contributions for the whole council.", doubts: [] } });
    // Its land named as the council itself is the whole council too.
    expect(decide({ documents: [EAST], reads: [read("e", { land: land("City of Madeup", []) })] }).areas).toEqual([]);
  });
  it("before a paid read, shows the plan's own sentence and waits", () => expect(decide({ documents: [{ ...EAST, found: { land: { page: 8, text: "This plan applies to all land in Port Madeup" } } }], reads: [] }).contributions).toMatchObject({ waiting: true, evidence: [{ page: 8 }], doubts: [] }));
  it("a plan for each former council gives each its suburbs, spelt as the State does", () => {
    const r = two(E, W);
    expect(r.areas).toEqual([{ name: "City of Port Madeup", suburbs: ["Easton", "Port Easton"], contributions: ["e"] }, { name: "City of Oldtown", suburbs: ["Westville"], contributions: ["w"] }]);
    expect(r.contributions.doubts).toEqual([]);
  });
  it("two plans for one former council share an area, however each words it", () => expect(two(E, land("former Port Madeup Council", ["Westville"])).areas).toMatchObject([{ contributions: ["e", "w"], suburbs: ["Easton", "Port Easton", "Westville"] }]));
  it.each<[string, PlanLand, PlanLand, RegExp]>([
    ["a suburb the council doesn't have", land("Port Madeup", ["Easton", "Port Easton", "Faraway"]), W, /Faraway isn't a suburb in or beside this council/],
    ["a suburb read from a map", { ...E, unread: ["Port Easton"] }, W, /Port Easton was read from a map/],
    ["a suburb no plan covers", land("Port Madeup", ["Easton"]), W, /No plan read covers Port Easton/],
    ["a suburb in both", land("Port Madeup", ["Easton", "Port Easton", "Westville"]), W, /Westville is in both .* taken as covering part/],
    ["a plan that names no suburbs", land("Port Madeup", []), W, /doesn't name its suburbs/],
    ["one for the whole council beside one for part", land(null, []), W, /covers the whole council. Check whether it applies in City of Oldtown/],
    ["a quote that wasn't found", { ...E, flags: ["Quote not found on page 3"] }, W, /Quote not found/],
  ])("%s is said, and holds nothing", (_, a, b, said) => {
    const r = two(a, b);
    expect(r.contributions.doubts.join(" ")).toMatch(said);
    expect(areaProblems(r)).toEqual([]);
  });
  it("says when the suburbs couldn't be checked", () => expect(two(E, W, { decided: {} }).contributions.doubts).toEqual([expect.stringMatching(/suburb list couldn't be read/)]));
  it("a plan that's needed but not uploaded is flagged, from the search with its link and from another plan's own words", () => {
    const finder: FinderResult = { documents: [{ need: "contributions", title: "Port Madeup s7.11 Contributions Plan 2016", sections: null, url: "https://x.gov.au/a.pdf", sourceUrl: null, date: null, note: null }, { need: "contributions", title: "Oldtown Section 94A Contributions Plan 2008", sections: null, url: "https://x.gov.au/b.pdf", sourceUrl: null, date: null, note: null }], replacing: [], missing: [] };
    const r = two(E, { ...W, otherPlans: [{ title: "Hill and Dale Contributions Plan 2020", land: "the Hill and Dale precincts" }] }, { finder });
    expect(r.contributions.missing).toMatchObject([{ title: "Oldtown Section 94A Contributions Plan 2008", url: "https://x.gov.au/b.pdf" }, { title: "Hill and Dale Contributions Plan 2020", why: expect.stringMatching(/precincts/), url: null }]);
    // Each is settled by itself in Areas (D5d), so it isn't also a doubt about the areas.
    expect(r.contributions.doubts.join()).not.toMatch(/uploaded/);
    // A person may know better: their answer clears the question, and the flag stays in sight.
    const done = two(E, W, { finder, decided: { suburbs, contributions: "person" }, areas: [{ name: "East", suburbs: ["Easton"], contributions: ["e"] }] });
    expect(done).toMatchObject({ areas: [{ name: "East" }, { name: "City of Oldtown", suburbs: ["Westville"], contributions: ["w"], part: true }], contributions: { by: "person", doubts: [] } });
    expect(done.contributions.missing).toHaveLength(1);
  });
});

it("a kind of document the draft has none of is listed", () => expect(missingTypes([{ type: "dcp" }], null).map((m) => m.title)).toEqual(["The LEP", "A contributions plan"]));
