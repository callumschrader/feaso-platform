import { describe, expect, it } from "vitest";
import type { RuleValue } from "../rules/types.ts";
import { levyRowFlags, rangesIn, rowFlags, stepOf } from "./rows.ts";
import { seedLevyErrors } from "./seeded.ts";
import { validateCouncil } from "./validate.ts";

const pct = { unit: "%" };
const bands = (...v: number[]): RuleValue => ({ type: "bands", basis: "whole_site", bands: [{ upTo: 310, value: v[0] }, { upTo: 460, value: v[1] }, { value: v[2] }] });
const TABLE = ["Up to 310 sqm | 62% | 311 to 460 sqm | 57% | 461 sqm or above | 41%"];

describe("ranges", () => {
  it.each([
    ["Up to 310 sqm", null, 310, true],
    ["311 to 460 sqm", 311, 460, true],
    ["6m to less than 9m", 6, 9, false],
    ["≥520m2 and <610m2", 520, 610, false],
    ["less than 11m", null, 11, false],
    ["11m or greater", 11, null, false],
    [">310m²", 310, null, false],
    ["3 or more bedrooms", 3, null, false],
  ])("%s", (t, lo, hi, hiIn) => expect(rangesIn(t)).toMatchObject([{ lo, hi, hiIn }]));
  it("a minimum or a limit isn't a range", () => {
    for (const t of ["no less than 6m", "must not be less than 285m2", "up to 1.4:1", "up to 50% of the area"]) expect(rangesIn(t)).toEqual([]);
  });
});

describe("a band's figure must be in its own row", () => {
  it("passes a table read rightly, in cells, run together, or in sentences", () => {
    expect(rowFlags(bands(62, 57, 41), TABLE, pct)).toEqual([]);
    expect(rowFlags(bands(62, 57, 41), [TABLE[0].replaceAll(" |", "")], pct)).toEqual([]);
    const beds: RuleValue = { type: "bands", basis: "bedrooms", bands: [{ upTo: 2, value: 1 }, { value: 2 }] };
    expect(rowFlags(beds, ["1 space per dwelling with up to 2 bedrooms", "2 spaces per dwelling with 3 or more bedrooms"], { unit: "spaces" })).toEqual([]);
    expect(rowFlags({ ...beds, bands: [{ upTo: 2, value: 2 }, { value: 2 }] }, ["1 space per dwelling with up to 2 bedrooms", "2 spaces per dwelling with 3 or more bedrooms"], { unit: "spaces" })).toEqual(["Not the figure in its own row: up to 2"]);
  });
  it.each([
    ["another row's figure", bands(57, 57, 41), /own row: up to 310/],
    ["two rows swapped", bands(57, 62, 41), /own row: up to 310.*own row: up to 460/],
    ["the last row's", bands(62, 57, 62), /own row: the last row/],
    ["an edge from another row", { type: "bands", basis: "whole_site", bands: [{ upTo: 460, value: 62 }, { value: 41 }] } as RuleValue, /own row|rows the rule leaves out/],
    ["a row left out", { type: "bands", basis: "whole_site", bands: [{ upTo: 310, value: 62 }, { value: 57 }] } as RuleValue, /own row: the last row/],
  ])("%s", (_, v, want) => expect(rowFlags(v, TABLE, pct).join(". ")).toMatch(want));
  it("the edge itself counts: under isn't up to", () => {
    const v = (e: object): RuleValue => ({ type: "bands", basis: "lot_width", bands: [{ ...e, value: 42 }, { value: 52 }] } as RuleValue);
    const q = ["A frontage of less than 8m needs 42m2", "A frontage of 8m or greater needs 52m2"];
    expect(rowFlags(v({ under: 8 }), q, { unit: "m²" })).toEqual([]);
    expect(rowFlags(v({ upTo: 8 }), q, { unit: "m²" })).not.toEqual([]);
  });
  it("two printed rows with one figure may be one band; a table starting part-way needs its start", () => {
    const q = ["Up to 310 sqm | 2 | 311 to 460 sqm | 3 | 461 to 610 sqm | 4 | 611 sqm or above | 4"];
    expect(rowFlags(bands(2, 3, 4), q, { unit: "" })).toEqual([]);
    const v: RuleValue = { type: "bands", basis: "whole_site", from: 520, bands: [{ under: 610, value: 0.66 }, { value: 0.61 }] };
    const t = ["Dual occupancies (attached) | ≥520m2 and <610m2 | 0.66:1 | ≥610m2 | 0.61:1"];
    expect(rowFlags(v, t, { unit: ":1" })).toEqual([]);
    expect(rowFlags({ ...v, from: undefined }, t, { unit: ":1" })).not.toEqual([]);
  });
  it("a quote with no rows to match is an exception, not a pass", () => {
    expect(rowFlags(bands(62, 57, 41), ["62 57 41 310 460"], pct)).toEqual(["Couldn't match the figures to the table's rows"]);
  });
});

describe("one figure", () => {
  const row = ["Semi-detached dwellings | R2 | 16m | 8m per dwelling"];
  it("tells the site's column from each dwelling's", () => {
    expect(rowFlags({ type: "number", value: 16 }, row, { unit: "m", whole: true })).toEqual([]);
    expect(rowFlags({ type: "number", value: 8 }, row, { unit: "m", each: true })).toEqual([]);
    expect(rowFlags({ type: "number", value: 8 }, row, { unit: "m", whole: true })).toEqual(["The quote doesn't give 8 m for this"]);
    expect(rowFlags({ type: "number", value: 16 }, row, { unit: "m" })).toEqual(["The quote also gives 8: check which one applies"]);
  });
  it("needs its own unit, and reads millimetres and words", () => {
    expect(rowFlags({ type: "number", value: 0.95 }, ["Minimum 950mm from side boundaries"], { unit: "m" })).toEqual([]);
    expect(rowFlags({ type: "number", value: 2 }, ["a two-storey height"], { unit: "storeys" })).toEqual([]);
    expect(rowFlags({ type: "number", value: 30 }, ["30% of the depth"], { unit: "m" })).toEqual(["The quote doesn't give 30 m for this"]);
  });
});

it("a share of the depth and its cap each need their own unit", () => {
  const q = ["30% of the depth or 9m, whichever is less"];
  expect(rowFlags({ type: "depth_share", share: 0.3, max: 9 }, q, { unit: "m" })).toEqual([]);
  expect(rowFlags({ type: "depth_share", share: 0.09, max: 30 }, q, { unit: "m" })).toHaveLength(2);
});

it("a side setback by height is matched column by column", () => {
  const v = (value: number, per: number): RuleValue => ({ type: "by_height", height: 7, text: "", bands: [{ under: 5, steps: [] }, { steps: [{ upTo: 4, value: 1.1 }, { value, per, above: 4 }] }] });
  const q = ["Less than 5m | Merit assessment | 5m and above | 1.1m | 1.7m + 2 x (height - 4m)"];
  expect(rowFlags(v(1.7, 2), q, { unit: "m" })).toEqual([]);
  expect(rowFlags(v(1.1, 2), q, { unit: "m" })).toEqual(["Not the figure in its own row: the last row"]);
  expect(rowFlags(v(1.7, 1), q, { unit: "m" })).not.toEqual([]);
});

it("a map rule names its own map", () => {
  expect(rowFlags({ type: "from", from: "lot_size_map" }, ["shown on the Lot Size Map"], { unit: "m²" })).toEqual([]);
  expect(rowFlags({ type: "from", from: "fsr_map" }, ["shown on the Lot Size Map"], { unit: ":1" })).toEqual(["The quote doesn't name this map"]);
});

it("a levy's percentages sit in their own rows; nil is 0", () => {
  const q = ["Up to $123,000 | Nil | $124,000 to $456,000 | 0.7% | Over $456,000 | 0.9%"];
  expect(levyRowFlags([{ upTo: 123000, percent: 0 }, { upTo: 456000, percent: 0.7 }, { percent: 0.9 }], q)).toEqual([]);
  expect(levyRowFlags([{ upTo: 123000, percent: 0 }, { upTo: 456000, percent: 0.9 }, { percent: 0.7 }], q)).toHaveLength(2);
});

it("a condition is a step only when nothing but the range is left", () => {
  expect(stepOf("semi-detached dwelling less than 11m (Table 1)")).toMatchObject({ range: { hi: 11, hiIn: false }, rest: "" });
  expect(stepOf("corner lots, 11m or greater")?.rest).toBe("corner");
  expect(stepOf("corner lots")).toBeNull();
  expect(stepOf("site coverage changes by more than 10%")).toBeNull();
});

describe("everyday wording (the paid check, 28 Dec 2026)", () => {
  const spaces = (first: number, then: number) => ({ type: "bands" as const, basis: "bedrooms" as const, from: 1, bands: [{ upTo: 2, value: first }, { value: then }] });
  const RATES = ["1 or 2 bedrooms | 1 space", "3 or more bedrooms | 2 spaces"];
  it("1 or 2 bedrooms is a row of its own, right or wrong", () => {
    expect(rowFlags(spaces(1, 2), RATES, { unit: "spaces" })).toEqual([]);
    expect(rowFlags({ ...spaces(1, 2), from: undefined }, RATES, { unit: "spaces" })).toEqual([]);
    for (const v of [spaces(2, 1), spaces(1, 3), { ...spaces(1, 2), bands: [{ upTo: 3, value: 1 }, { value: 2 }] }]) expect(rowFlags(v, RATES, { unit: "spaces" })).not.toEqual([]);
  });
  it("only two sizes next to each other, and only bedrooms", () => {
    expect(rangesIn("1 or 2 bedrooms")).toMatchObject([{ lo: 1, hi: 2, unit: "bedrooms" }]);
    for (const t of ["2 or 4 bedrooms", "3 or 2 bedrooms", "1 or 2 spaces", "1 or 2"]) expect(rangesIn(t), t).toEqual([]);
  });
  const LEVY = ["Up to and including $100,000 | Nil", "More than $100,000 and up to and including $200,000 | 0.5%", "More than $200,000 | 1%"];
  const levy = (a: number, b: number, c: number, one = 100_000, two = 200_000) => [{ upTo: one, percent: a }, { upTo: two, percent: b }, { percent: c }];
  it("a levy's usual steps match, and any wrong rate or step doesn't", () => {
    expect(levyRowFlags(levy(0, 0.5, 1), LEVY)).toEqual([]);
    for (const v of [levy(0.5, 0, 1), levy(0, 1, 0.5), levy(0, 0.5, 1, 100_000, 250_000), levy(0, 0.5, 1, 90_000)]) expect(levyRowFlags(v, LEVY)).not.toEqual([]);
    expect(levyRowFlags(levy(0, 0.5, 1), [LEVY[0], "More than $150,000 and up to and including $200,000 | 0.5%", LEVY[2]])).not.toEqual([]);
  });
  it("planted errors in a levy: every one is caught", () => {
    const text = `2.3 How much is the levy?\n${LEVY.join("\n").replaceAll(" |", "")}`;
    const answer = { document: null, rules: [], none: [], permissions: [], elsewhere: [], unreadable: [], majorRoads: null, levies: [{ clause: "2.3", bands: levy(0, 0.5, 1), amount: null, applies: "All land", quotes: LEVY.map((quote) => ({ page: 1, quote })) }] };
    const ctx = { read: { type: "contributions" as const, title: "Madeup plan", zone: "R2", pages: 1 }, pages: [2], texts: { 2: text } };
    expect(validateCouncil(answer, ctx).output.levies[0].flags).toEqual([]);
    for (const how of ["nearby", "swapped"] as const) {
      const r = seedLevyErrors(answer, ctx, how);
      expect(r.tried).toBeGreaterThan(8);
      expect(r).toMatchObject({ caught: r.tried, published: [], unnamed: [] });
    }
  });
});
