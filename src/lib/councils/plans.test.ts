import { describe, expect, it } from "vitest";
import { decideAreas, type DecideInput } from "./decided.ts";
import type { DraftRead } from "./draft.ts";
import type { FinderResult } from "./finder.ts";
import type { SettledPlan } from "./other-plans.ts";
import { chargeOf, factsStale, planFacts, type PlanFacts } from "./plans.ts";
import type { CouncilOutput, Levy, PlanLand } from "./validate.ts";

/* A made-up council in the shape that held a draft up: two former councils, a s7.12 plan beside each s7.11 one, a precinct plan and the plan it superseded, and a register uploaded by mistake. */
const SUBURBS = { inside: ["Easton", "Port Easton", "Westville", "West Bank", "Millside", "Hill End"], near: ["Border"] };
const NONE: CouncilOutput = { document: { title: "", version: null }, rules: [], none: [], permissions: [], levies: [], majorRoads: null, elsewhere: [], unreadable: [] };
const levy = (amount: number | null, applies = "", over: Partial<Levy> = {}): Levy => ({ instrument: "", doc: "contributions", clause: "Table 1", quotes: [], flags: [], bands: amount === null ? [{ percent: 1 }] : null, amount, applies, ...over });
const land = (name: string | null, suburbs: string[], over: Partial<PlanLand> = {}): PlanLand => ({ instrument: "", doc: "contributions", clause: "", quotes: [{ page: 3, quote: `land in ${name}`, state: "found" }], flags: [], whole: !name, name, suburbs, partly: [], unread: [], otherPlans: [], ...over });
type Plan = { id: string; title: string; text?: string; land?: PlanLand | null; levies?: Levy[] };
const E11: Plan = { id: "e11", title: "Easton Section 7.11 Contributions Plan 2016", text: "This plan is charged where there is a net increase in the number of dwellings. The Minister directs that it must not exceed $20,000 for each dwelling.", land: land("the former City of Easton", ["Easton", "Port Easton"]), levies: [levy(24_000, "2 bedrooms"), levy(31_000, "3 bedrooms")] };
const E12: Plan = { id: "e12", title: "Easton Section 94A Contributions Plan 2016", text: "A consent authority cannot impose a condition under section 94 as well as a condition under section 94A of the Act.", land: land("City of Easton", ["Easton", "Port Easton"]), levies: [levy(null)] };
const W11: Plan = { id: "w11", title: "Westville Section 94 Contributions Plan 2004", text: "Westville Westville West Bank Millside. Not exceeding an average $20,000 per dwelling.", land: land("City of Westville", ["Westville"]), levies: [levy(5_000, "3 bedroom dwelling, including dual occupancies; Millside precinct (excluding Mill Street Precinct); 2004 rate, since adjusted"), levy(9_000, "Dwelling house; Westville")] };
const MILL: Plan = { id: "mill", title: "Mill Street Precinct Contributions Plan 2019", text: "This contributions plan supersedes Westville Contributions Plan 2015 – Renewal Area. It names Westville.", land: land("Mill Street Precinct", ["Westville"]), levies: [levy(22_000)] };
const OLD: Plan = { id: "old", title: "Westville Contributions Plan 2015", land: land("Renewal Area", ["Westville"]), levies: [levy(20_000)] };
const REGISTER: Plan = { id: "reg", title: "Approval Date Contributions Plan", text: "DA-2024/101 $1 DA-2024/102 $2 CD-2025/103 $3 CD-2025/104 $4 DA-2025/105 $5", land: null };
const ALL = [REGISTER, MILL, E12, E11, OLD, W11];

const decide = (plans: Plan[], over: { settled?: SettledPlan[]; found?: string[]; areas?: DecideInput["areas"]; suburbs?: typeof SUBURBS | null } = {}) => {
  const suburbs = over.suburbs === undefined ? SUBURBS : over.suburbs;
  const finder: FinderResult | null = over.found ? { documents: over.found.map((title) => ({ need: "contributions", title, sections: null, url: null, sourceUrl: "https://x.gov.au/", date: null, note: null })), replacing: [], missing: [] } : null;
  return decideAreas({
    council: "Madeup", isUpdate: false, method: "none", areas: over.areas ?? [], addresses: [], finder,
    decided: { suburbs, otherPlans: over.settled ?? [], ...(over.areas ? { contributions: "person" as const } : {}) },
    documents: plans.map((p) => ({ id: p.id, type: "contributions" as const, title: p.title, page_count: 9, parts: null, scanned: [], found: { plan: planFacts({ 1: p.text ?? "" }, suburbs ? [...suburbs.inside, ...suburbs.near] : []) } })),
    reads: plans.map((p): DraftRead => ({ id: `r-${p.id}`, document_id: p.id, pages: [1], status: "ok", created_at: "2026-12-29T00:00:00Z", output: { ...NONE, land: p.land ?? null, levies: p.levies ?? [] } })),
  });
};
const roles = (d: ReturnType<typeof decide>) => Object.fromEntries(d.contributions.plans.map((p) => [p.documentId ?? p.title, p.role]));
const planOf = (d: ReturnType<typeof decide>, id: string) => d.contributions.plans.find((p) => (p.documentId ?? p.title) === id)!;
const WHO = { by: "u", at: "2026-12-29T00:00:00Z" };

describe("what each plan is", () => {
  const d = decide(ALL);
  it("one fixed-rate plan for each former council is used; the rest are set aside by themselves", () => {
    expect(roles(d)).toEqual({ reg: "not_applicable", mill: "other", e12: "not_applicable", e11: "used", old: "not_applicable", w11: "used" });
  });
  it("with the reason, and the plans' own words", () => {
    expect(planOf(d, "e12")).toMatchObject({ by: "app", why: expect.stringMatching(/only where no s7\.11 .*Easton Section 7\.11/), evidence: [{ text: expect.stringMatching(/cannot impose/), document: E12.title, page: 1 }, { text: expect.stringMatching(/net increase in the number of dwellings/), document: E11.title }, {}] });
    expect(planOf(d, "old")).toMatchObject({ why: `Superseded by ${MILL.title}.`, evidence: [{ text: expect.stringMatching(/supersedes Westville Contributions Plan 2015/), document: MILL.title, page: 1 }] });
    expect(planOf(d, "reg").why).toMatch(/isn't a contributions plan/);
  });
  it("a precinct is another plan for part of its suburbs, those the wider plan's own table leaves out included", () => {
    expect(planOf(d, "mill")).toMatchObject({ land: "Mill Street Precinct", suburbs: ["Westville", "Millside"], part: true });
  });
  it("suburbs a plan's reading didn't list go to the one whose text names them; one nobody names is said, not guessed", () => {
    expect(d.areas).toEqual([{ name: "former City of Easton", suburbs: ["Easton", "Port Easton"], contributions: ["e11"] }, { name: "City of Westville", suburbs: ["Westville", "West Bank", "Millside"], contributions: ["w11"] }]);
    expect(d.contributions.doubts).toEqual(["No plan read covers Hill End."]);
  });
  it("a levy plan with no fixed-rate plan beside it is used, and so is a precinct plan on its own", () => {
    expect(roles(decide([E12, W11]))).toEqual({ e12: "used", w11: "used" });
    expect(roles(decide([MILL]))).toEqual({ mill: "used" });
  });
  it("a plan is only superseded by its own year, and wholly", () => {
    const part = { ...MILL, text: "This plan repeals Westville Contributions Plan 2015 to the extent that it applies in the precinct." };
    expect(roles(decide([part, OLD, W11])).old).not.toBe("not_applicable");
    expect(roles(decide([{ ...MILL, text: MILL.text!.replace("2015", "2005") }, OLD, W11])).old).not.toBe("not_applicable");
  });
});

describe("a plan expected but not uploaded", () => {
  const title = "Westville Section 94A Contributions Plan 2008";
  it("a levy plan beside a fixed-rate one doesn't apply, whether it was never uploaded or was deleted", () => {
    const d = decide(ALL, { found: [title] });
    expect(planOf(d, title)).toMatchObject({ role: "not_applicable", missing: true, by: "app", why: expect.stringMatching(/Westville Section 94 Contributions Plan 2004 covers the same land/) });
    // Uploaded, the answer is the same.
    const held = decide([...ALL, { id: "w12", title, land: land("City of Westville", ["Westville"]), levies: [levy(null)] }], { found: [title] });
    expect(planOf(held, "w12")).toMatchObject({ role: "not_applicable" });
    expect(held.contributions.missing).toEqual([]);
    // Areas saved while it was here lose it, and stay.
    const saved = decide(ALL, { found: [title], areas: [{ name: "West", suburbs: ["Westville", "Hill End"], contributions: ["w11", "deleted"] }, { name: "East", suburbs: ["Easton"], contributions: ["e11"] }, { name: "Rest", suburbs: ["Millside"], contributions: ["reg"] }] });
    expect(saved.areas).toEqual([{ name: "West", suburbs: ["Westville", "Hill End", "Millside"], contributions: ["w11"] }, { name: "East", suburbs: ["Easton"], contributions: ["e11"] }]);
  });
  it("one another plan names keeps its land, so sites there are asked", () => {
    const named = { ...W11, land: { ...W11.land!, otherPlans: [{ title: "Hill End Infrastructure Contributions Plan 2020", land: "the Hill End precinct" }] } };
    expect(planOf(decide([E11, named]), "Hill End Infrastructure Contributions Plan 2020")).toMatchObject({ role: "other", missing: true, suburbs: ["Hill End"], part: true });
  });
  it("one that says nothing about its land is asked about across the council", () => {
    const d = decide([E11, W11], { found: ["Community Facilities Contributions Plan 2021"] });
    expect(planOf(d, "Community Facilities Contributions Plan 2021")).toMatchObject({ role: "other", suburbs: SUBURBS.inside });
  });
});

describe("a person's answer wins", () => {
  const settled = (over: Partial<SettledPlan>): SettledPlan[] => [{ title: E12.title, land: null, suburbs: [], url: null, none: null, documentId: "e12", ...WHO, ...over }];
  it("use it: two plans on the same land each get an area, so a site is asked and the dearer used", () => {
    const d = decide([E11, E12, W11], { settled: settled({ use: true }) });
    expect(planOf(d, "e12")).toMatchObject({ role: "used", by: "person" });
    const east = d.areas.filter((a) => a.suburbs?.includes("Easton"));
    expect(east.map((a) => [a.contributions, a.part])).toEqual([[["e11"], true], [["e12"], true]]);
  });
  it("not applicable, or another plan, whatever the app says", () => {
    expect(planOf(decide([E11, W11], { settled: [{ ...settled({ none: "Offices only" })[0], title: E11.title, documentId: "e11" }] }), "e11")).toMatchObject({ role: "not_applicable", why: "Offices only", by: "person" });
    expect(planOf(decide([E11, W11], { settled: [{ ...settled({ suburbs: ["Easton"], part: true })[0], title: E11.title, documentId: "e11" }] }), "e11")).toMatchObject({ role: "other", suburbs: ["Easton"], part: true });
  });
  it("said while it was missing, it's judged as the document it is once uploaded", () => {
    const missing = { ...settled({ none: "No bearing" })[0], documentId: undefined };
    expect(planOf(decide([E11, W11, E12], { settled: [missing], found: [E12.title] }), "e12")).toMatchObject({ by: "app" });
  });
});

it("nothing known about the suburbs: still decided from titles and readings", () => {
  expect(roles(decide(ALL, { suburbs: null }))).toMatchObject({ e11: "used", e12: "not_applicable", w11: "used", mill: "other" });
});

describe("what a plan says about itself", () => {
  it("suburbs are counted by their whole name, however hyphenated", () => {
    expect(planFacts({ 1: "Easton, Port Easton and Hill-End. Hill\nEnd North", 2: "Easton" }, ["Easton", "Port Easton", "Hill End", "Nowhere"]).suburbs).toEqual({ Easton: 2, "Port Easton": 1, "Hill End": 2 });
    expect(planFacts({ 1: "Bexton North. Bexton" }, ["Bexton", "Bexton North"]).suburbs).toEqual({ Bexton: 1, "Bexton North": 1 });
  });
  it("a plan that prints application numbers is still a plan", () => {
    expect(planFacts({ 1: `${REGISTER.text} This plan applies to all land` }, []).register).toBeNull();
    expect(planFacts({ 1: REGISTER.text! }, []).register).toMatchObject({ page: 1 });
  });
  it("is read again once the suburbs are known, or the checks change", () => {
    const f = planFacts({ 1: "" }, []);
    expect([factsStale(undefined, 0), factsStale(f, 0), factsStale(f, 5), factsStale({ ...f, v: 0 }, 0)]).toEqual([true, false, true, true]);
  });
});

describe("what a plan charges: its rates are alternatives, never a sum", () => {
  const cap: PlanFacts["cap"] = { page: 13, text: "", amount: 20_000 };
  const charge = (levies: Levy[], c: PlanFacts["cap"] | undefined = undefined, edited: Levy[] = []) => chargeOf(levies, c, new Set(edited));
  it("every rate over the cap: the cap, confirmed", () => expect(charge([levy(20_203.84), levy(71_832.09)], cap)).toMatchObject([{ amount: 20_000, flags: [], applies: expect.stringMatching(/All 2 rates are \$20,203\.84 or more, held to the plan's \$20,000/) }]));
  it("rates printed years ago: the most it can charge, unconfirmed", () => expect(charge([levy(5_000, "2004 rate, since adjusted"), levy(11_000, "2004 rate, since adjusted")], cap)).toMatchObject([{ amount: 20_000, flags: [expect.any(String)], applies: expect.stringMatching(/until the council gives today's rate/) }]));
  it("otherwise the dearest for a dual occupancy, unconfirmed", () => {
    expect(charge([levy(5_000, "dual occupancies, 2 bedrooms"), levy(8_000, "dual occupancies, 3 bedrooms"), levy(13_000, "dwelling house")])).toMatchObject([{ amount: 8_000, flags: [expect.any(String)] }]);
    expect(charge([levy(5_000), levy(30_000)], cap)).toMatchObject([{ amount: 20_000, flags: [expect.any(String)] }]);
  });
  it("one rate, one a person typed, or a levy on cost stands as it is", () => {
    const [one, typed, percent] = [levy(5_000), levy(7_000, "", { reviewed: "reviewed by Sam" }), levy(null)];
    expect(charge([one])).toEqual([one]);
    expect(charge([one, typed, levy(9_000)], cap, [typed])).toEqual([typed]);
    expect(charge([percent])).toEqual([percent]);
  });
});
