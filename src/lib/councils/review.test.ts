import { describe, expect, it } from "vitest";
import { reviewOf, reviewText } from "./review.ts";
import { seedErrors } from "./seeded.ts";
import { LEP_ANSWER, LEP_PAGES, LEP_READ, LEP_TEXTS, rule } from "./test-answers.ts";
import { combine, validateCouncil } from "./validate.ts";

const ctx = { read: LEP_READ, pages: LEP_PAGES, texts: LEP_TEXTS };
const found = (...extra: unknown[]) => combine([validateCouncil({ ...LEP_ANSWER, rules: [...LEP_ANSWER.rules, ...extra] }, ctx).output]);

it("a clean reading is confirmed, and only expected things not found are shown", () => {
  const r = reviewOf(found(), ["lep"]);
  // Three rules and four permissibility answers.
  expect(r.confirmed).toBe(7);
  // Every other slot can also be in a DCP, which wasn't read.
  expect(r.exceptions).toEqual([]);
  expect(reviewOf(found(), ["lep", "dcp"]).exceptions.filter((e) => e.why === "gap").map((e) => e.what)).toContain("Front setback, dual occupancy (attached) and semi-detached");
});

it("a flagged rule is an exception, never confirmed, with its reason", () => {
  const height = (over: object) => rule({ slot: "height", value: { type: "number", value: 9 }, quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }], ...over });
  const r = reviewOf(found(height({}), rule({ slot: "lot_result", condition: "corner lots", quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }] })), ["lep"]);
  expect(r.confirmed).toBe(7);
  expect(r.exceptions.map((e) => [e.what, e.why, e.tested])).toEqual([["Min lot size after Torrens subdivision", "condition", true], ["Max building height", "mismatch", true]].reverse());
  expect(reviewText(r)).toMatch(/7 would publish as Confirmed; 2 are shown as exceptions: 2 .* 0 information only/);
});

it("something on a scanned page is always shown", () => {
  const out = validateCouncil({ levies: [{ bands: [{ percent: 0.7 }], amount: null, applies: "", clause: "s 2", quotes: [{ page: 1, quote: "a levy of 0.7% of the cost" }] }] }, { read: { type: "contributions", title: "Madeup plan", zone: "R2", pages: 1 }, pages: [1], texts: { 1: "" } }).output;
  expect(reviewOf(combine([out]), ["contributions"]).exceptions).toMatchObject([{ why: "scanned", what: "Contribution" }]);
  expect(reviewOf(combine([]), ["contributions"]).exceptions).toMatchObject([{ why: "gap", what: "Contributions" }]);
});

it("no planted error would be published", () => {
  for (const how of ["nearby", "swapped"] as const) {
    const s = seedErrors(LEP_ANSWER, ctx, how);
    expect(s.tried).toBeGreaterThan(8);
    expect(s).toMatchObject({ caught: s.tried, published: [], unnamed: [] });
  }
});

it("an information-only rule is published with its condition; any other doubt still stops it", () => {
  const strata = (over: object) => rule({ slot: "lot_strata", condition: "corner lots", quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }], ...over });
  expect(reviewOf(found(strata({})), ["lep"])).toMatchObject({ confirmed: 8, exceptions: [] });
  expect(reviewOf(found(strata({ value: { type: "number", value: 700 } })), ["lep"]).exceptions).toMatchObject([{ why: "mismatch", tested: false }]);
});

describe("the same control in two documents", () => {
  const read = (title: string, text: string, slot = "tree_distance") =>
    validateCouncil({ rules: [rule({ slot, uses: ["semi"], value: { type: "text", text }, quotes: [{ page: 1, quote: text }] })] }, { read: { type: "dcp", title, zone: "R2", pages: 1 }, pages: [1], texts: { 1: `${text}\n${"Madeup planning words for the page. ".repeat(20)}` } }).output;
  const two = (a: string, b: string, titles = ["Madeup DCP A", "Madeup DCP B"], slot?: string) => reviewOf(combine([read(titles[0], a, slot), read(titles[1], b, slot)]), []).exceptions;
  it("with two different figures, both are exceptions, each naming the other", () => {
    const e = two("Trees must be at least 2.2m from buildings.", "Trees must be at least 3.3 m from external walls and 1.1 m from drains.");
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ why: "mismatch", tested: false });
    expect(e[0].flags.join()).toMatch(/Another document gives a different figure: Madeup DCP B .*3\.3 m/);
    expect(e[1].flags.join()).toMatch(/Madeup DCP A .*2\.2m/);
  });
  it.each([
    ["the same figure", "Trees must be at least 2.2m from buildings.", "Trees are to stand 2200mm from any wall."],
    ["figures of another kind", "Trees must be at least 2.2m from buildings.", "Trees must cover 20% of the site."],
    ["no figure in one", "Trees must be at least 2.2m from buildings.", "Trees must be clear of buildings."],
  ])("isn't a conflict with %s", (_, a, b) => expect(two(a, b)).toEqual([]));
  it("nor within one document, where each clause covers its own part", () => expect(two("Garage doors must be at most 2.4m wide each.", "Garages must be at least 5.4m long inside.", ["Madeup DCP A", "Madeup DCP A"], "garage")).toEqual([]));
});
