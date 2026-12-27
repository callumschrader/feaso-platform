import { expect, it } from "vitest";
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
  const r = reviewOf(found(height({}), rule({ slot: "lot_strata", condition: "corner lots", quotes: [{ page: 2, quote: "at least 777m2 for a dual occupancy" }] })), ["lep"]);
  expect(r.confirmed).toBe(7);
  expect(r.exceptions.map((e) => [e.what, e.why, e.tested])).toEqual([["Max building height", "mismatch", true], ["Min lot size after strata or community subdivision", "condition", false]]);
  expect(reviewText(r)).toMatch(/7 would publish as Confirmed; 2 are shown as exceptions: 1 .* 1 information only/);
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
