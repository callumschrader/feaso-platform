import { describe, expect, it } from "vitest";
import { PACKS, packById } from "../rules/packs.ts";
import { packIssues } from "../rules/validate.ts";
import { baseRules } from "./changes.ts";
import { baseKey, inForce, packIdFor, pagesLeft, parseDecision, readyLine, retitled, workOut, type Decision, type DraftInput, type DraftRead, type Item, type TestAddress } from "./draft.ts";
import type { PlanLine } from "./plans.ts";
import { LEP_ANSWER, LEP_PAGES, LEP_READ, LEP_TEXTS, rule } from "./test-answers.ts";
import { validateCouncil } from "./validate.ts";

const ME = "11111111-1111-4111-8111-111111111111";
const AT = "2026-12-28T01:00:00.000Z";
const LEP = { id: "d1", type: "lep" as const, title: LEP_READ.title, page_count: 12, parts: { topics: [], parts: [{ topics: ["A"], pages: [7, 8, 9] }] }, scanned: [] };
const read = (answer: unknown, over: Partial<DraftRead> = {}): DraftRead => ({ id: "r1", document_id: "d1", pages: LEP_PAGES, status: "ok", created_at: "2026-12-28T00:00:00Z", output: validateCouncil(answer, { read: LEP_READ, pages: LEP_PAGES, texts: LEP_TEXTS }).output, ...over });
const home: TestAddress = { address: "1 Madeup St", lep: "Madeup LEP 2020", zone: "R2 Low Density Residential", localProvisions: null, fsr: [], lotSize: [], at: AT };
const HEIGHT = rule({ slot: "height", value: { type: "number", value: 9 }, quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }] });
const CORNER = rule({ slot: "lot_result", uses: ["dual_attached", "semi"], condition: "corner lots", quotes: [{ page: 2, quote: "A lot must have an area of at least 777m2" }] });
const withRules = (...extra: unknown[]) => ({ ...LEP_ANSWER, rules: [...LEP_ANSWER.rules, ...extra] });
const input = (over: Partial<DraftInput> = {}): DraftInput => ({
  council: "Madeup", lep: "Madeup LEP 2020", zone: "R2", areaMethod: "none", areas: [], addresses: [home], decisions: {}, documents: [LEP], reads: [read(LEP_ANSWER)], base: null, hpc: null, names: new Map([[ME, "Sam"]]), packIds: PACKS.map((p) => p.id), today: "2026-12-28", ...over,
});
const open = (i: DraftInput) => workOut(i).items.filter((x) => x.state === "open");
/** Decides one item as the page would. */
function decide(i: DraftInput, pick: (x: Item) => boolean, raw: object): DraftInput {
  const item = workOut(i).items.find(pick)!;
  const p = parseDecision(raw, item, i.documents, { by: ME, at: AT });
  if (!p.ok) throw new Error(p.error);
  return { ...i, decisions: { ...i.decisions, [item.key]: p.decision } };
}
const is = (what: string) => (x: Item) => x.what === what && x.state === "open";
const HEIGHT_NAME = "Max building height";
const LOT = "Min lot size after Torrens subdivision";

it("a clean reading needs no one: every rule confirmed, valid and ready", () => {
  const w = workOut(input());
  expect(w).toMatchObject({ ready: true, problems: [], counts: { byChecks: 7, byYou: 0, openTested: 0, openInfo: 0 } });
  expect(w.pack!.rules.every((r) => r.status === "Confirmed")).toBe(true);
  expect(w.pack!.applies).toEqual({ lep: "Madeup LEP 2020", zones: ["R2"] });
  expect(readyLine(w)).toBe("7 rules confirmed (7 by the checks, 0 reviewed by a person), 0 exceptions open.");
});

describe("acting on an exception is the check", () => {
  const start = input({ reads: [read(withRules(HEIGHT))] });
  const height = (i: DraftInput) => workOut(i).pack!.rules.find((r) => r.id === "height");
  it("an exception stops it until someone acts", () => {
    expect(open(start).map((x) => [x.what, x.why])).toEqual([[HEIGHT_NAME, "mismatch"]]);
    expect(workOut(start).ready).toBe(false);
    expect(height(start)?.status).toBe("VERIFY");
  });
  it.each([
    ["accept", { action: "accept" }, 9],
    ["dismiss", { action: "dismiss", reason: "The quote is from the heading" }, 9],
    ["edit", { action: "edit", edit: { value: { type: "number", value: 8.5 }, clause: "cl 4.3", uses: ["dual_attached"], condition: "" } }, 8.5],
  ])("%s publishes it as Confirmed, with who and when", (_, raw, value) => {
    const done = decide(start, is(HEIGHT_NAME), raw);
    const w = workOut(done);
    expect(w.ready).toBe(true);
    expect(w.counts).toMatchObject({ byChecks: 7, byYou: 1 });
    expect(height(done)).toMatchObject({ status: "Confirmed", value: { type: "number", value }, source: "Madeup LEP 2020, page 9, reviewed by Sam, 28 Dec 2026" });
    expect(JSON.stringify(w.pack)).not.toMatch(/VERIFY/);
  });
  it("reject leaves it out, with no reason needed for a new council, and it isn't a gap", () => {
    const done = decide(start, is(HEIGHT_NAME), { action: "reject" });
    expect(height(done)).toBeUndefined();
    expect(workOut(done)).toMatchObject({ ready: true, counts: { leftOut: 1 } });
  });
  it("a false alarm needs a reason, and an edit a value, a clause and a use", () => {
    expect(() => decide(start, is(HEIGHT_NAME), { action: "dismiss" })).toThrow(/why/);
    const edit = (e: object) => () => decide(start, is(HEIGHT_NAME), { action: "edit", edit: { value: { type: "number", value: 9 }, clause: "cl 1", uses: ["semi"], ...e } });
    expect(edit({ clause: "" })).toThrow(/clause/);
    expect(edit({ value: { type: "bands", basis: "per_lot", bands: [{ upTo: 9, value: 1 }] } })).toThrow(/Steps/);
    expect(edit({ uses: [] })).toThrow(/applies to/);
  });
  it("something new about it opens it again; the same doubts don't", () => {
    const done = decide(start, is(HEIGHT_NAME), { action: "accept" });
    const [key, d] = Object.entries(done.decisions)[0] as [string, Decision];
    expect(workOut(done).items.find((x) => x.key === key)?.reopened).toBe(false);
    const less = { ...done, decisions: { [key]: { ...d, flags: [] } } };
    expect(workOut(less).items.find((x) => x.key === key)).toMatchObject({ state: "open", reopened: true });
  });
});

it("a rule with a condition: accepted, it's Confirmed but shown only; with the condition cleared, sites are tested on it", () => {
  const start = input({ reads: [read(withRules(CORNER))] });
  const find = (i: DraftInput) => workOut(i).pack!.rules.filter((r) => r.id.startsWith("lot_result"));
  const accepted = find(decide(start, is(LOT), { action: "accept" }));
  expect(accepted.length).toBeGreaterThan(0);
  for (const r of accepted) {
    expect(r).toMatchObject({ status: "Confirmed", note: expect.stringMatching(/^Only where: corner lots/) });
    expect(r.measure).toBeUndefined();
  }
  const cleared = find(decide(start, is(LOT), { action: "edit", edit: { value: { type: "number", value: 777 }, clause: "cl 4.1", uses: ["dual_attached", "semi"], condition: "" } }));
  expect(cleared[0]).toMatchObject({ status: "Confirmed", measure: "lot" });
});

describe("two answers for one thing", () => {
  const FSR2 = rule({ slot: "fsr", uses: ["dual_attached"], value: { type: "number", value: 0.44 }, clause: "cl 9", quotes: [{ page: 2, quote: "Dual occupancies (attached) up to 910m2 0.44:1" }] });
  const start = input({ reads: [read(withRules(FSR2))] });
  it("both wait; leaving one out settles the other when nothing else is wrong with it", () => {
    expect(open(start).filter((x) => x.what === "Max floor space ratio")).toHaveLength(2);
    const done = decide(start, (x) => x.clause === "cl 9", { action: "reject" });
    expect(open(done)).toEqual([]);
  });
  it("keeping both isn't allowed through", () => {
    let i = start;
    for (const clause of ["cl 9", "cl 4.4Z"]) i = decide(i, (x) => x.clause === clause, { action: "accept" });
    expect(workOut(i)).toMatchObject({ ready: false, problems: [expect.stringMatching(/Two answers are kept for max floor space ratio/)] });
  });
});

describe("gaps", () => {
  const start = input({ documents: [LEP, { ...LEP, id: "d2", type: "dcp", title: "Madeup DCP" }], reads: [read({ ...LEP_ANSWER, permissions: LEP_ANSWER.permissions.filter((p) => p.use !== "semi") }), read({}, { id: "r2", document_id: "d2", output: { ...read({}).output!, rules: [] } })] });
  const FRONT = "Front setback, dual occupancy (attached) and semi-detached";
  it("one typed in is Confirmed; one the council doesn't have, or left as it is, no longer waits", () => {
    const typed = decide(start, is(FRONT), { action: "enter", edit: { value: { type: "number", value: 6 }, clause: "s 3.2", uses: ["dual_attached", "semi"], documentId: "d2", page: 4 } });
    expect(workOut(typed).pack!.rules.find((r) => r.id === "setback_front")).toMatchObject({ status: "Confirmed", envelope: "front", kind: "dcp", page: 4, source: "Madeup DCP, page 4, reviewed by Sam, 28 Dec 2026" });
    for (const action of ["none", "gap"]) expect(open(decide(start, is(FRONT), { action })).map((x) => x.what)).not.toContain(FRONT);
    expect(() => decide(start, is(FRONT), { action: "enter", edit: { value: { type: "number", value: 6 }, clause: "s 3.2", uses: ["semi"], documentId: "d2", page: 99 } })).toThrow(/pages 1 to 12/);
  });
  it("permissibility is chosen, never left to a figure", () => {
    const done = decide(start, is("Permissibility, semi-detached"), { action: "enter", edit: { permission: "Permitted", clause: "Land Use Table", documentId: "d1" } });
    expect(workOut(done).pack!.pathways.semi_torrens!.permission).toMatchObject({ value: "Permitted", status: "Confirmed", note: "Reviewed by Sam, 28 Dec 2026" });
  });
});

it("a permissibility the two readings disagree on can't just be accepted", () => {
  const i = input({ reads: [read({ ...LEP_ANSWER, permissions: [{ ...LEP_ANSWER.permissions[0], answer: "prohibited" }, ...LEP_ANSWER.permissions.slice(1)] })] });
  expect(open(i)).toMatchObject([{ kind: "permission", actions: ["edit"] }]);
  expect(() => decide(i, (x) => x.state === "open", { action: "accept" })).toThrow();
});

describe("which reads count", () => {
  const r = (id: string, pages: number[], at: string, over: Partial<DraftRead> = {}) => read({}, { id, pages, created_at: at, ...over });
  it("a later read of the same pages takes over; a failed or part one doesn't", () => {
    expect(inForce([r("a", [1, 2], "1"), r("b", [1, 2, 3], "2"), r("c", [3], "3"), r("d", [1, 2, 3], "4", { status: "failed", output: null })]).map((x) => x.id)).toEqual(["b", "c"]);
    expect(inForce([r("a", [1, 2], "1"), r("b", [1, 2], "2", { document_id: "d2" })])).toHaveLength(2);
  });
  it("suggested pages nobody has read are listed", () => expect(pagesLeft(LEP, [r("a", [7, 9], "1")])).toEqual([8]));
});

describe("before it's ready", () => {
  it("needs the LEP's exact name and an address in the council", () => {
    expect(workOut(input({ lep: null, addresses: [] })).problems.join()).toMatch(/Look up an address/);
    expect(workOut(input({ addresses: [] })).problems).toEqual(["Look up at least one address in this council."]);
    expect(workOut(input({ reads: [] }))).toMatchObject({ ready: false, pack: null });
  });
  it("one address in the council is enough: map areas without one are for information", () => {
    const area = rule({ slot: "fsr", uses: ["semi"], value: { type: "number", value: 0.44 }, areas: { map: "fsr", names: ["Area 5"] }, quotes: [{ page: 2, quote: "Dual occupancies (attached) up to 910m2 0.44:1" }] });
    const i = input({ reads: [read(withRules(area))] });
    expect(workOut(i)).toMatchObject({ problems: [], notes: [expect.stringMatching(/No test address in Area 5 \(FSR Map\)\. Optional/)] });
    expect(workOut({ ...i, addresses: [{ ...home, fsr: ["Area 5"] }] }).notes).toEqual([]);
  });
  it("a draft for one Clause Application Map area leaves out another area's rules", () => {
    const of = (name: string, clause: string) => rule({ slot: "lot_result", uses: ["semi"], clause, areas: { map: "clause", names: [name] } });
    const i = input({ areaMethod: "clause_map", areas: [{ name: "Area 2" }], reads: [read(withRules(of("Area 1", "cl 1"), of("Area 2", "cl 2")))], addresses: [{ ...home, localProvisions: "Area 2" }] });
    const w = workOut(i);
    expect(w.items.filter((x) => x.what === LOT).map((x) => x.clause)).toEqual(["cl 2"]);
    expect(w.pack!.applies).toMatchObject({ localProvisions: "Area 2" });
    expect(workOut({ ...i, addresses: [home] }).problems).toContain("Look up at least one address in Area 2.");
  });
});

describe("updating a pack", () => {
  const base = workOut(input()).pack!;
  it("the same reading changes nothing but the date and version", () => {
    const w = workOut(input({ base }));
    expect(w).toMatchObject({ changes: [], unchanged: base.rules.length, carried: [], ready: true });
    expect(w.pack).toEqual({ ...base, version: 2 });
  });
  it("shows a changed value, and rejecting it needs a reason and then the old one's fate", () => {
    const old = { ...base, rules: base.rules.map((r) => (r.id === "lot_parent" ? { ...r, value: { type: "number" as const, value: 650 } } : r)) };
    const i = input({ base: old });
    const w = workOut(i);
    expect(w.changes).toMatchObject([{ kind: "changed", was: "650 m²", now: "777 m²" }]);
    expect(w.pack!.rules.find((r) => r.id === "lot_parent")?.value).toEqual({ type: "number", value: 777 });
    const lot = (x: Item) => x.kind === "rule" && x.clause === "cl 4.1Z";
    expect(() => decide(i, lot, { action: "reject" })).toThrow(/current pack/);
    const out = decide(i, lot, { action: "reject", reason: "Read from a repealed table" });
    expect(open(out)).toMatchObject([{ kind: "base", actions: ["keep", "remove"], value: "650 m²" }]);
    const kept = decide(out, (x) => x.kind === "base", { action: "keep" });
    expect(workOut(kept).pack!.rules.find((r) => r.id === "lot_parent")).toMatchObject({ status: "Confirmed", value: { value: 650 }, source: expect.stringMatching(/kept, reviewed by Sam/) });
  });
  it("a rule the pages don't have is kept or removed by a person, and one never looked for is carried over", () => {
    const more = structuredClone(base);
    more.rules.push({ ...more.rules[0], id: "height", label: "Max height", value: { type: "number", value: 9 }, unit: "m", control: undefined, measure: "height" }, { ...more.rules[0], id: "setback_front", label: "Front setback", kind: "dcp", value: { type: "number", value: 6 }, control: undefined, measure: undefined, noVariation: undefined, envelope: "front" });
    more.pathways.dual_occ!.routes.DA!.rules!.push("height", "setback_front");
    const i = input({ base: more });
    const w = workOut(i);
    expect(w.carried).toEqual(["Front setback"]);
    expect(open(i).map((x) => x.key)).toEqual([baseKey("height")]);
    expect(() => decide(i, is("Max height"), { action: "remove" })).toThrow(/why/i);
    const done = workOut(decide(i, is("Max height"), { action: "remove", reason: "Clause repealed" }));
    expect(done.pack!.rules.map((r) => r.id)).not.toContain("height");
    expect(done.pack!.rules.map((r) => r.id)).toContain("setback_front");
    expect(done.problems).toEqual([]);
    expect(done).toMatchObject({ ready: true, changes: [{ kind: "removed", remark: "Clause repealed" }] });
  });
  it("a figure read for only some of the uses never replaces the pack's for the rest", () => {
    const wide = structuredClone(base);
    wide.pathways.semi_torrens!.routes.DA!.rules!.push("lot_parent");
    wide.rules.find((r) => r.id === "lot_parent")!.value = { type: "number", value: 650 };
    expect(open(input({ base: wide }))).toMatchObject([{ kind: "base", flags: [expect.stringMatching(/other uses/)] }]);
  });
  it.each(["CB-Area1", "CB-Area2", "IW", "RANDWICK"])("%s: every rule is placed, and with nothing read the pack stays valid", (id) => {
    const pack = packById(id)!;
    const w = workOut(input({ base: pack, lep: pack.applies!.lep, reads: [read({ rules: [], permissions: [], none: [], levies: [] })], documents: [{ ...LEP, type: "contributions" }] }));
    for (const b of baseRules(pack)) expect(b.uses.length, b.rule.id).toBeGreaterThan(0);
    // Only the street's lot pattern isn't among the things asked for.
    expect(baseRules(pack).filter((b) => !b.slot).map((b) => b.rule.id)).toEqual(id === "IW" ? ["street_lots_area", "street_lots_frontage"] : id.startsWith("CB") ? [] : []);
    // A rule only for earlier applications stays in the pack, and isn't a person's to settle.
    expect(w.carried).toHaveLength(baseRules(pack).length);
    expect(packIssues(w.pack!, PACKS.map((p) => p.id))).toEqual([]);
    expect(w.pack!.rules).toEqual(pack.rules);
  });
});

it("a pack's id comes from the council and area", () => {
  expect([packIdFor("City of Northern Madeup Council", null), packIdFor("Madeup", "Area 2")]).toEqual(["NORTHERN-MADEUP", "MADEUP-AREA-2"]);
});

describe("contributions by area", () => {
  const plan = (id: string, title: string) => ({ ...LEP, id, type: "contributions" as const, title });
  const QUOTES = ["Up to and including $100,000 | Nil", "More than $100,000 | 1%"];
  const levyRead = (id: string, title: string): DraftRead =>
    read({}, { id: `r-${id}`, document_id: id, output: validateCouncil({ rules: [], none: [], permissions: [], elsewhere: [], unreadable: [], levies: [{ clause: "2", bands: [{ upTo: 100_000, percent: 0 }, { percent: 1 }], amount: null, applies: "", quotes: QUOTES.map((quote) => ({ page: 1, quote })) }] }, { read: { type: "contributions", title, zone: "R2", pages: 1 }, pages: [1], texts: { 1: QUOTES.join("\n").replaceAll(" |", "") } }).output });
  const [EAST, WEST] = [{ name: "Former East", suburbs: ["Eastville", "Port Eastville"], contributions: ["p1"] }, { name: "Former West", suburbs: ["Westville"], contributions: ["p2"] }];
  const two = (over: Partial<DraftInput> = {}) => input({ documents: [LEP, plan("p1", "East Plan 2016"), plan("p2", "West Plan 2004")], reads: [read(LEP_ANSWER), levyRead("p1", "East Plan 2016"), levyRead("p2", "West Plan 2004")], ...over });
  const at = (suburb: string): TestAddress => ({ ...home, address: `1 A St ${suburb}`, suburb });
  it("two plans for the same land are never added up: the dearest is charged, unconfirmed, and nothing waits", () => {
    const w = workOut(two());
    expect(w).toMatchObject({ ready: true, problems: [], notes: [expect.stringMatching(/More than one contributions plan .*East Plan 2016; West Plan 2004/)] });
    expect(w.pack!.contributions).toMatchObject([{ status: "VERIFY", note: expect.stringMatching(/dearest of the plans/) }]);
  });
  it("each area keeps its own plan's levy; a test address in each is optional", () => {
    const w = workOut(two({ areas: [EAST, WEST], addresses: [at("Eastville")] }));
    expect(w.pack!.contributions.map((c) => [c.label, c.area?.suburbs])).toEqual([["s7.12 levy, Former East", EAST.suburbs], ["s7.12 levy, Former West", WEST.suburbs]]);
    expect(w).toMatchObject({ ready: true, problems: [], notes: ["No test address in Former West (contributions). Optional."] });
    expect(workOut(two({ areas: [EAST, WEST], addresses: [at("EASTVILLE"), at("Westville")] })).ready).toBe(true);
  });
  it("a plan with no area is left out, and a suburb in two areas is asked about on its sites: both said, neither waits", () => {
    const said = (areas: DraftInput["areas"]) => {
      const w = workOut(two({ areas, addresses: [at("Eastville"), at("Westville")] }));
      expect(w).toMatchObject({ ready: true, problems: [] });
      return w.notes.join();
    };
    expect(workOut(two({ areas: [EAST] })).pack!.contributions.map((c) => c.area?.name)).toEqual(["Former East"]);
    expect(said([EAST])).toMatch(/West Plan 2004 doesn't say which land it's for, so its contribution isn't in these rules/);
    const both = { ...WEST, suburbs: ["Westville", "eastville"] };
    expect(said([EAST, both])).toMatch(/Eastville is in both Former East and Former West/);
    // A precinct inside a suburb is fine: a person checks the plan's map.
    expect(said([EAST, { ...both, part: true }])).toBe("");
  });
  it("contributions areas never change which planning rules apply, and a plan being replaced is kept as a gap", () => {
    const w = workOut(input({ areaMethod: "clause_map", areas: [{ ...EAST, contributions: [] }, { name: "Area 2" }], addresses: [{ ...home, localProvisions: "Area 2" }], replacing: ["Six plans, by one draft plan. On exhibition"] }));
    expect(w.pack!.applies).toMatchObject({ localProvisions: "Area 2" });
    expect(w.pack!.gaps).toContain("Being replaced: Six plans, by one draft plan. On exhibition");
  });
});

it("a corrected title is the source of every rule read from the document", () => {
  const w = workOut(input({ documents: [{ ...LEP, title: "Madeup LEP 2021" }], reads: [retitled(read(LEP_ANSWER), "Madeup LEP 2021")] }));
  expect(new Set(w.items.filter((i) => i.document).map((i) => [i.document, i.documentId].join()))).toEqual(new Set([`Madeup LEP 2021,${LEP.id}`]));
});
it("a question about the app's area answer holds the draft", () => expect(workOut(input({ areaNotes: ["Areas, rules: check"] }))).toMatchObject({ ready: false, problems: expect.arrayContaining(["Areas, rules: check"]) }));

describe("contributions plans never hold a draft (D5d)", () => {
  const line = (over: Partial<PlanLine>): PlanLine => ({ documentId: null, title: "Harbour Contributions Plan 2020", role: "other", by: "app", why: "Found by the search", evidence: [], missing: true, land: null, suburbs: ["Easton"], url: null, ...over });
  it("a plan expected but not uploaded never holds the draft: it goes into the pack for sites to be asked about", () => {
    const w = workOut(input({ plans: [line({})] }));
    expect(w).toMatchObject({ ready: true, problems: [], notes: [expect.stringMatching(/Harbour Contributions Plan 2020 isn't uploaded\. Sites in Easton are asked/)], pack: { otherPlans: [{ title: "Harbour Contributions Plan 2020", missing: true }] } });
    expect(packIssues(w.pack!, PACKS.map((p) => p.id))).toEqual([]);
    const out = workOut(input({ plans: [line({ role: "not_applicable", why: "Industrial land", suburbs: [] })] }));
    expect(out).toMatchObject({ ready: true, notes: [] });
    expect(out.pack).not.toHaveProperty("otherPlans");
  });
  it("a plan that isn't used charges nothing: its rates are left out together, with why", () => {
    const doc = { ...LEP, id: "p9", type: "contributions" as const, title: "Old Levy Plan 2008" };
    const levy = { instrument: doc.title, doc: "contributions" as const, clause: "2", quotes: [], flags: [], bands: null, amount: 9000, applies: "" };
    const reads = [read(LEP_ANSWER), read({}, { id: "r9", document_id: "p9", output: { ...read(LEP_ANSWER).output!, rules: [], none: [], permissions: [], majorRoads: null, levies: [levy] } })];
    const w = workOut(input({ documents: [LEP, doc], reads, plans: [line({ documentId: "p9", title: doc.title, role: "not_applicable", why: "Superseded by another.", missing: false, suburbs: [] })] }));
    expect(w.items.find((i) => i.kind === "levy")).toMatchObject({ state: "left_out", actions: [], decision: { reason: "Superseded by another." } });
    expect(w.pack!.contributions).toEqual([]);
  });
  it("an exception that tests no site doesn't hold it, and is published as unconfirmed", () => {
    const note = rule({ slot: "storeys", uses: ["semi"], value: { type: "number", value: 2 }, quotes: [{ page: 2, quote: "words that aren't there" }] });
    const w = workOut(input({ reads: [read(withRules(note))] }));
    expect(w.items.filter((i) => i.state === "open")).toMatchObject([{ tested: false }]);
    expect(w).toMatchObject({ ready: true, counts: { openInfo: 1, blocking: 0 }, notes: [expect.stringMatching(/1 open exception isn't tested on sites/)] });
    expect(w.pack!.rules.some((r) => r.status === "VERIFY")).toBe(true);
  });
  it("an update can correct a plan's land with nothing read: every rule is carried over", () => {
    const base = structuredClone(packById("RANDWICK")!);
    base.otherPlans = [{ title: "Harbour Contributions Plan 2020", land: null, suburbs: ["Easton"], url: null }];
    const nothing = { base, reads: [], documents: [], decisions: {} };
    expect(workOut(input(nothing)).pack).toBeNull();
    const w = workOut(input({ ...nothing, lep: base.applies!.lep, addresses: input().addresses.map((a) => ({ ...a, lep: base.applies!.lep })), plans: [line({ by: "person", part: true })] }));
    expect(w.problems).toEqual([]);
    expect(w).toMatchObject({ ready: true, pack: { otherPlans: [{ part: true }] } });
    // Everything but the plans and what's said about them is the current pack's.
    const rest = (p: typeof base) => ({ ...p, version: 0, checked: "", gaps: [], contributions: [], otherPlans: [] });
    expect(rest(w.pack!)).toEqual(rest(base));
    expect(w.pack!.contributions.map((c) => ({ ...c, note: "" }))).toEqual(base.contributions.map((c) => ({ ...c, note: "" })));
  });
  it("an update carries the current pack's gaps, once each, except those answered now", () => {
    const base = structuredClone(packById("RANDWICK")!);
    base.gaps = ["Trees", "Side setbacks", "Being replaced: Madeup DCP 2021"];
    const w = workOut(input({ base, gapsClosed: ["Trees"], replacing: ["Madeup DCP 2021"] }));
    expect(w.baseGaps.map((g) => g.closed)).toEqual([true, false, false]);
    expect(w.pack!.gaps).not.toContain("Trees");
    expect(w.pack!.gaps.filter((g) => g === "Side setbacks" || /Being replaced/.test(g))).toEqual(["Side setbacks", "Being replaced: Madeup DCP 2021"]);
  });
});
