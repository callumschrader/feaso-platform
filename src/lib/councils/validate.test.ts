import { describe, expect, it } from "vitest";
import { FSR_BANDS, LEP_ANSWER, LEP_PAGES, LEP_READ, LEP_TEXTS, rule } from "./test-answers.ts";
import { combine, councilShapeProblems, numberFlags, readValue, validateCouncil } from "./validate.ts";

const lep = (answer: unknown = LEP_ANSWER) => validateCouncil(answer, { read: LEP_READ, pages: LEP_PAGES, texts: LEP_TEXTS });
const one = (over: Record<string, unknown>) => lep({ ...LEP_ANSWER, rules: [rule(over)] });
const flags = (over: Record<string, unknown>) => one(over).output.rules[0]?.flags;

describe("a clean reading", () => {
  const { output, issues } = lep();
  it("raises nothing, and gives the PDF's own page numbers", () => {
    expect(issues).toEqual([]);
    expect(output.rules.map((r) => [r.slot, r.flags, r.quotes[0].page, r.quotes[0].state])).toEqual([["lot_parent", [], 9, "found"], ["fsr", [], 9, "found"], ["fsr", [], 9, "found"]]);
    expect(output.rules[0].noVariation).toBe(true);
  });
  it("permissibility agrees with the table's own text", () => {
    expect(output.permissions.map((p) => [p.use, p.value, p.flags])).toEqual([["dual_attached", "Permitted", []], ["dual_detached", "Prohibited", []], ["semi", "Permitted", []], ["house", "Permitted", []]]);
  });
});

describe("a wrong reading never passes silently", () => {
  it.each([
    ["a changed figure", { value: { type: "number", value: 770 } }, /Not in the quote: 770/],
    ["a made-up quote", { quotes: [{ page: 2, quote: "A lot must have an area of at least 770m2" }], value: { type: "number", value: 770 } }, /isn't on the page/],
    ["no quote", { quotes: [] }, /No quote/],
    ["a page that wasn't sent", { quotes: [{ page: 3, quote: "at least 777m2 for a dual occupancy" }] }, /wasn't one of those read/],
    ["a band's edge", { slot: "fsr", value: { ...FSR_BANDS, bands: [{ upTo: 900, value: 0.44 }, { value: 0.41 }] }, quotes: LEP_ANSWER.rules[2].quotes }, /Not in the quote: 900/],
    ["a figure out of range", { slot: "fsr", value: { type: "number", value: 44 } }, /Unusual figure: 44/],
    ["a worked-out figure", { worked: "7 × 111" }, /Worked out, not printed/],
    ["a figure from a drawing", { figure: true }, /Read from a figure/],
    ["a condition", { condition: "corner lots" }, /Only where: corner lots/],
    ["a map rule whose quote has no map", { slot: "fsr", value: { type: "from", from: "fsr_map" } }, /doesn't name this map/],
    ["no clause", { clause: "" }, /No clause/],
  ])("%s", (_, over, want) => expect(flags(over)?.join(" ")).toMatch(want));
  it("a quote found on another page moves to it", () => {
    expect(one({ quotes: [{ page: 1, quote: "A lot must have an area of at least 777m2" }] }).output.rules[0].quotes[0]).toMatchObject({ page: 9, state: "other_page" });
  });
  it("permissibility that disagrees with the table becomes Check", () => {
    const p = lep({ ...LEP_ANSWER, permissions: [{ ...LEP_ANSWER.permissions[1], answer: "with consent" }] }).output.permissions[0];
    expect(p).toMatchObject({ value: "Check" });
    expect(p.flags.join()).toMatch(/table's own text gives prohibited/i);
  });
  it("says so when there's no table to check against", () => {
    const { output } = validateCouncil(LEP_ANSWER, { read: LEP_READ, pages: LEP_PAGES, texts: { ...LEP_TEXTS, 7: "" } });
    expect(output.permissions[0].flags.join()).toMatch(/Couldn't check it against/);
  });
});

describe("what's left out is listed", () => {
  it.each([
    ["an unknown slot", { slot: "colour" }, /not something asked for/],
    ["a DCP slot in an LEP", { slot: "setback_front" }, /not something asked for/],
    ["another zone", { zones: ["R3"] }, /only for zones R3/],
    ["no use", { uses: ["shop"] }, /no use/],
    ["a value the packs can't hold", { value: { type: "bands", basis: "colour", bands: [] } }, /couldn't be used.*page 9/],
  ])("%s", (_, over, want) => {
    const r = one(over);
    expect(r.output.rules).toEqual([]);
    expect(r.issues.join()).toMatch(want);
  });
  it("an answer without its lists is sent back for repair", () => {
    expect(councilShapeProblems({ rules: [{ slot: "fsr" }] }).join()).toMatch(/"none" must be a list.*lack a slot, uses, value or quotes/);
    expect(councilShapeProblems(LEP_ANSWER)).toEqual([]);
  });
});

describe("values", () => {
  it("are rebuilt field by field, and refused when a pack couldn't hold them", () => {
    expect(readValue({ type: "bands", basis: "bedrooms", from: null, extra: 1, bands: [{ upTo: 2, under: null, value: 1 }, { upTo: null, value: 2 }] })).toEqual({ type: "bands", basis: "bedrooms", bands: [{ upTo: 2, value: 1 }, { value: 2 }] });
    expect(readValue({ type: "bands", basis: "whole_site", bands: [{ upTo: 500, value: 1 }, { upTo: 400, value: 2 }, { value: 3 }] })).toBeNull();
    expect(readValue({ type: "bands", basis: "whole_site", bands: [{ value: 3 }] })).toEqual({ type: "number", value: 3 });
    expect(readValue({ type: "depth_share", share: 25, max: 8 })).toBeNull();
    expect(readValue({ type: "from", from: "council:minLot" })).toBeNull();
  });
  it("a band printed as 911 or more supports an edge of 910; a share is printed as a percentage", () => {
    expect(numberFlags({ type: "bands", basis: "whole_site", bands: [{ upTo: 910, value: 40 }, { value: 50 }] }, ["Up to 910 sqm | 40% | 911 sqm or above | 50%"], { unit: "%" })).toEqual([]);
    expect(numberFlags({ type: "depth_share", share: 0.3, max: 9 }, ["30% of the depth or 9m"], { unit: "m" })).toEqual([]);
    expect(numberFlags({ type: "depth_share", share: 0.35, max: 9 }, ["30% of the depth or 9m"], { unit: "m" })).toEqual(["Not in the quote: 0.35"]);
  });
});

describe("levies and major roads", () => {
  const texts = { 1: "Up to $123,000 | Nil | $124,000 to $456,000 | 0.7% | Over $456,000 | 0.9%", 2: "Development on a major road must be set back 11.5m. Major roads are Alpha Street (between Beta Road and Gamma Lane) and Delta Road." };
  it("a levy's rates are checked against its quote", () => {
    const read = (bands: unknown) => validateCouncil({ levies: [{ bands, amount: null, applies: "all land", clause: "s 2", quotes: [{ page: 1, quote: texts[1] }] }] }, { read: { type: "contributions", title: "Madeup plan", zone: "R2", pages: 1 }, pages: [1], texts }).output.levies[0];
    expect(read([{ upTo: 123000, percent: 0 }, { upTo: 456000, percent: 0.7 }, { percent: 0.9 }]).flags).toEqual([]);
    expect(read([{ upTo: 123000, percent: 0 }, { upTo: 456000, percent: 0.8 }, { percent: 0.9 }]).flags).toEqual(["Not in the quote: 0.8"]);
  });
  it("a road that isn't in the text is flagged", () => {
    const read = (roads: unknown) => validateCouncil({ majorRoads: { setback: 11.5, clause: "C1", quotes: [{ page: 2, quote: "Development on a major road must be set back 11.5m" }], roads } }, { read: { type: "dcp", title: "Madeup DCP", zone: "R2", pages: 1 }, pages: [1, 2], texts }).output.majorRoads!;
    expect(read([{ name: "Alpha Street", section: "between Beta Road and Gamma Lane" }, { name: "Delta Road", section: null }])).toMatchObject({ flags: [], roads: [{ name: "Alpha Street", section: "between Beta Road and Gamma Lane" }, { name: "Delta Road" }] });
    expect(read([{ name: "Omega Road" }]).flags.join()).toMatch(/Omega Road/);
  });
});

describe("several reads together", () => {
  const out = lep().output;
  it("keeps a repeated rule once, with every use", () => {
    const again = one({ uses: ["semi"] }).output;
    const c = combine([{ ...out, rules: [out.rules[0]] }, { ...again, rules: [{ ...again.rules[0], noVariation: true }] }]);
    expect(c.rules).toHaveLength(1);
    expect(c.rules[0].uses).toEqual(["dual_attached", "dual_detached", "semi"]);
  });
  it("flags two answers for the same thing, and never picks one", () => {
    const other = one({ value: { type: "number", value: 910 }, quotes: [{ page: 2, quote: "more than 910m2" }] }).output;
    const c = combine([out, other]);
    expect(c.rules.filter((r) => r.slot === "lot_parent").every((r) => r.flags.some((f) => /choose one/.test(f)))).toBe(true);
    // The map and the clause's own table aren't two answers.
    expect(c.rules.filter((r) => r.slot === "fsr").every((r) => !r.flags.length)).toBe(true);
  });
});

describe("what a figure is for", () => {
  it("a use the quote doesn't name is flagged; a quote that names none isn't", () => {
    expect(flags({ quotes: [{ page: 2, quote: "A lot must have an area of at least 777m2 for a dual occupancy" }], uses: ["dual_attached", "semi"] })).toEqual(["The quote doesn't name semi-detached"]);
    expect(flags({ quotes: [{ page: 2, quote: "A lot must have an area of at least 777m2" }], uses: ["dual_attached", "semi"] })).toEqual([]);
  });
  const dcp = (words: string) => validateCouncil({ rules: [rule({ slot: "setback_front", uses: ["semi"], value: { type: "number", value: 6.7 }, quotes: [{ page: 1, quote: words }] })] }, { read: { type: "dcp", title: "Madeup DCP", zone: "R2", pages: 1 }, pages: [1], texts: { 1: words } }).output.rules[0].flags;
  it("a condition left out of the rule is flagged", () => {
    expect(dcp("The setback is the neighbours' average. Where there are no neighbours, it must be no less than 6.7m.")).toEqual(["The quote has a condition the rule doesn't mention"]);
    expect(dcp("A front setback of 6.7m. This control does not apply to corner lots.")).toEqual(["The quote has a condition the rule doesn't mention"]);
    // The usual way an LEP states a minimum.
    expect(dcp("Consent must not be granted unless the front setback is at least 6.7m.")).toEqual([]);
  });
});

describe("a table split in two becomes one stepped rule", () => {
  // The titles sit under their tables, as DCPs often print them.
  const page = "Front Setback • Minimum setback of 5.7m from the front boundary.\nTable 1: Semi-detached dwellings with a width less than 11m\nFront Setback • Minimum setback of 6.7m from the front boundary.\nTable 2: Dual occupancies and semi-detached dwellings with a width of 11m or greater";
  const title = ["Table 1: Semi-detached dwellings with a width less than 11m", "Table 2: Dual occupancies and semi-detached dwellings with a width of 11m or greater"];
  const half = (i: 0 | 1, value: number, uses: string[], over = {}) => rule({ slot: "setback_front", uses, clause: "C2", value: { type: "number", value }, condition: ["semi-detached dwellings less than 11m (Table 1)", "11m or greater (Table 2)"][i], quotes: [{ page: 1, quote: `Minimum setback of ${value}m from the front boundary` }, { page: 1, quote: title[i] }], ...over });
  const read = (rules: unknown[], text = page) => validateCouncil({ rules }, { read: { type: "dcp", title: "Madeup DCP", zone: "R2", pages: 1 }, pages: [1], texts: { 1: text } }).output.rules;
  const both = [half(0, 5.7, ["semi"]), half(1, 6.7, ["dual_attached", "semi"])];
  it("for the use both halves cover; the other use keeps its condition", () => {
    const out = read(both);
    expect(out.map((r) => [r.uses, r.value, r.condition, r.flags])).toEqual([
      [["semi"], { type: "bands", basis: "lot_width", bands: [{ under: 11, value: 5.7 }, { value: 6.7 }] }, null, []],
      [["dual_attached"], { type: "number", value: 6.7 }, "11m or greater (Table 2)", ["Only where: 11m or greater (Table 2)"]],
    ]);
    expect(read([...both].reverse()).find((r) => r.uses.includes("semi"))?.value).toEqual(out[0].value);
  });
  it("says so when the titles don't say what the width is of", () => {
    const text = page.replaceAll(" with a width less", " less").replaceAll(" with a width of", " of");
    const bare = both.map((r, i) => ({ ...r, quotes: [r.quotes[0], { page: 1, quote: title[i].replace(" with a width less", " less").replace(" with a width of", " of") }] }));
    expect(read(bare, text)[0].flags).toEqual(["The table doesn't say what 11 m is measured on: read as each dwelling's lot"]);
  });
  it("figures given to the wrong table are flagged", () => {
    const swapped = [half(0, 6.7, ["semi"]), half(1, 5.7, ["semi"])];
    expect(read(swapped)[0].flags).toEqual(["Check which of the two tables each figure is in"]);
  });
  it.each([
    ["ranges that don't meet", [both[0], { ...both[1], condition: "12m or greater" }]],
    ["a further condition on one half", [both[0], { ...both[1], condition: "corner lots, 11m or greater" }]],
    ["no use in common", [both[0], { ...both[1], uses: ["dual_attached"] }]],
    ["only one half read", [both[0]]],
  ])("never joined: %s", (_, rules) => expect(read(rules).every((r) => r.value.type === "number" && r.flags.some((f) => f.startsWith("Only where")))).toBe(true));
});

describe("the land a contributions plan is for (D5c)", () => {
  const texts = { 1: "This plan applies to all land in the City of Port Madeup.", 2: "The suburbs of Easton and Port Easton." };
  const read = (land: unknown, type: "contributions" | "dcp" = "contributions") => validateCouncil({ levies: [], land }, { read: { type, title: "Madeup plan", zone: "R2", pages: 2 }, pages: [1, 2], texts }).output.land;
  const said = { whole: false, name: "City of Port Madeup", suburbs: ["Easton", "Hidden Bay"], partly: ["Port Easton"], quotes: [{ page: 1, quote: texts[1] }], otherPlans: [{ title: "Hilltop Plan 2020", land: "Hilltop" }] };
  it("keeps the suburbs, and says which weren't in the text", () => expect(read(said)).toMatchObject({ name: "City of Port Madeup", suburbs: ["Easton", "Hidden Bay", "Port Easton"], partly: ["Port Easton"], unread: ["Hidden Bay"], flags: [], otherPlans: [{ title: "Hilltop Plan 2020" }] }));
  it("a name that isn't in its quote, or no name, is flagged", () => {
    expect(read({ ...said, name: "City of Elsewhere" })!.flags.join()).toMatch(/isn't in the quote/);
    expect(read({ ...said, name: null })!.flags.join()).toMatch(/isn't named/);
  });
  it("only a contributions plan has one, and an older reading has none", () => expect([read(said, "dcp"), read(undefined)]).toEqual([null, null]));
});
