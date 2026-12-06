import { describe, expect, it } from "vitest";
import { CHECKLIST_ITEMS, summariseChecklist } from "./checklist.ts";

describe("checklist", () => {
  it("has the current tool's 25 items", () => {
    expect(CHECKLIST_ITEMS).toHaveLength(25);
    expect(new Set(CHECKLIST_ITEMS).size).toBe(25);
  });

  it("counts nothing done for an empty checklist", () => {
    expect(summariseChecklist({})).toEqual({ total: 25, done: 0, issues: 0 });
    expect(summariseChecklist()).toEqual({ total: 25, done: 0, issues: 0 });
  });

  it("counts any status as done and Issue separately", () => {
    const s = summariseChecklist({
      "Flood planning area": { s: "Clear / complies" },
      "Bushfire prone land": { s: "Issue", n: "BAL-29" },
      "Waste storage": { s: "Needs review" },
      "Dial Before You Dig": { s: "" },
      "Acid sulfate soils": { s: "N/A" },
    });
    expect(s).toEqual({ total: 25, done: 4, issues: 1 });
  });

  it("ignores keys that aren't checklist items", () => {
    expect(summariseChecklist({ "Something else": { s: "Issue" } })).toEqual({ total: 25, done: 0, issues: 0 });
  });

  it("counts a fully completed checklist", () => {
    const all = Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i, { s: "Clear / complies" }]));
    expect(summariseChecklist(all)).toEqual({ total: 25, done: 25, issues: 0 });
  });
});
