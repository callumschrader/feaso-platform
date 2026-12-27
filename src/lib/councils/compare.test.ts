import { describe, expect, it } from "vitest";
import { packById } from "../rules/packs.ts";
import type { RuleValue } from "../rules/types.ts";
import { compareValues, compareWithPack, reportText } from "./compare.ts";
import { slotOf } from "./slots.ts";
import { TEST_COUNCILS } from "./test-councils.ts";
import type { Candidate, combine, PermissionRead } from "./validate.ts";

const n = (value: number): RuleValue => ({ type: "number", value });
const bands = (...b: [number | null, number][]): RuleValue => ({ type: "bands", basis: "whole_site", bands: b.map(([upTo, value]) => (upTo === null ? { value } : { upTo, value })) });
const mark = (a: RuleValue, b: RuleValue, words = "", strict = false) => compareValues(a, b, words, strict).mark;

describe("comparing two values", () => {
  it("compares figures at every step, not how they're written", () => {
    expect(mark(bands([300, 30], [null, 40]), { type: "bands", basis: "whole_site", bands: [{ upTo: 300, value: 30 }, { upTo: 500, value: 40 }, { value: 40 }] })).toBe("match");
    expect(mark(bands([300, 30], [null, 40]), bands([301, 30], [null, 40]))).toBe("wrong");
    expect(mark(n(5), bands([300, 5], [null, 6]))).toBe("wrong");
  });
  it("where a table starts matters for a standard, and is a remark for a DCP", () => {
    const from = { ...bands([600, 1], [null, 2]), from: 450 } as RuleValue;
    expect(mark(bands([600, 1], [null, 2]), from, "", true)).toBe("wrong");
    expect(compareValues(bands([600, 1], [null, 2]), from, "", false)).toMatchObject({ mark: "match", remark: expect.stringMatching(/starts at/) });
  });
  it("a map isn't a wrong reading of a table; words go to a person", () => {
    expect(mark(n(5), { type: "from", from: "fsr_map" }, "", false)).toBeNull();
    expect(compareValues({ type: "text", text: "At least 3.1 m" }, { type: "text", text: "x" }, "at least 3 m", false)).toEqual({ mark: "words", remark: "Numbers not in it: 3.1" });
  });
});

describe.each(TEST_COUNCILS)("$key", (council) => {
  const pack = packById(council.pack)!;
  /** A perfect reading, made from the hand-built pack itself. */
  const perfect = (): ReturnType<typeof combine> => ({
    rules: pack.rules.flatMap((r) => {
      const k = council.known.rules[r.id];
      if (!k || "skip" in k) return [];
      return [{ slot: k.slot, uses: k.uses, value: r.value, areas: null, condition: null, noVariation: false, note: null, instrument: r.instrument, doc: r.kind === "standard" ? "lep" : "dcp", clause: r.clause, quotes: [], flags: [] } satisfies Candidate];
    }),
    none: [],
    permissions: (["dual_attached", "dual_detached", "semi", "house"] as const).map((use): PermissionRead => ({ use, value: use === "dual_detached" ? "Prohibited" : "Permitted", term: "", instrument: "", doc: "lep", clause: "", quotes: [], flags: [] })),
    levies: pack.contributions.filter((c) => c.percentOfCost).map((c) => ({ bands: c.percentOfCost!, amount: null, applies: "", instrument: "", doc: "contributions", clause: "", quotes: [], flags: [] })),
    majorRoads: pack.majorRoads ? { setback: pack.majorRoads.setback, roads: pack.majorRoads.roads, instrument: "", doc: "dcp", clause: "", quotes: [], flags: [] } : null,
  });
  it("every hand-built rule is scored, or left out with a reason", () => {
    expect(pack.rules.map((r) => r.id).filter((id) => !council.known.rules[id])).toEqual([]);
    expect(Object.keys(council.known.rules).filter((id) => !pack.rules.some((r) => r.id === id))).toEqual([]);
    for (const k of Object.values(council.known.rules)) if (!("skip" in k)) expect(slotOf(k.slot)).not.toBeNull();
  });
  it("a perfect reading passes", () => {
    const r = compareWithPack(pack, council.known, perfect());
    expect(r.lines.filter((l) => l.mark === "wrong" || l.mark === "missed")).toEqual([]);
    expect(r.score).toMatchObject({ passes: true, wrongUnflagged: 0 });
  });
  it("a wrong figure with no flag fails it, and so do too many missed", () => {
    const f = perfect();
    const setback = f.rules.find((r) => r.slot === "setback_front")!;
    setback.value = n(1.23);
    expect(compareWithPack(pack, council.known, f).score).toMatchObject({ wrongUnflagged: 1, passes: false });
    setback.flags = ["Not in the quote: 1.23"];
    expect(compareWithPack(pack, council.known, f).score.wrongUnflagged).toBe(0);
    expect(compareWithPack(pack, council.known, { ...perfect(), rules: [] }).score.passes).toBe(false);
  });
  it("a second, different figure for the same thing is never hidden by the right one", () => {
    const f = perfect();
    f.rules.push({ ...f.rules.find((r) => r.slot === "setback_front")!, value: n(1.23) });
    const r = compareWithPack(pack, council.known, f);
    expect(r.score.wrongUnflagged).toBe(1);
    expect(r.extras).toHaveLength(1);
    expect(reportText("T", r)).toMatch(/Another figure for setback_front/);
  });
});

it("the right figure with a condition is counted, but on its own", () => {
  const c = TEST_COUNCILS[1];
  const pack = packById(c.pack)!;
  const found = { rules: [{ slot: "setback_rear", uses: ["dual_attached", "semi"], value: n(6), areas: null, condition: "not corner lots", noVariation: false, note: null, instrument: "", doc: "dcp", clause: "3.5", quotes: [], flags: ["Only where: not corner lots"] } satisfies Candidate], none: [], permissions: [], levies: [], majorRoads: null };
  const r = compareWithPack(pack, c.known, found);
  expect(r.lines.find((l) => l.id === "setback_rear")?.mark).toBe("conditional");
  expect(r.score).toMatchObject({ dcpFound: 1, dcpConditional: 1 });
  // A different figure under a condition isn't the general rule read wrongly: the general rule was missed.
  found.rules[0].value = n(7);
  expect(compareWithPack(pack, c.known, found).lines.find((l) => l.id === "setback_rear")?.mark).toBe("missed");
});

it("a rule given to a use the LEP leaves out is wrong", () => {
  const c = TEST_COUNCILS[0];
  const pack = packById(c.pack)!;
  const r = pack.rules.find((x) => x.id === "fsr_dual_occ")!;
  const found = { rules: [{ slot: "fsr", uses: ["dual_attached", "dual_detached"], value: r.value, areas: null, condition: null, noVariation: false, note: null, instrument: "", doc: "lep", clause: r.clause, quotes: [], flags: [] } satisfies Candidate], none: [], permissions: [], levies: [], majorRoads: null };
  expect(compareWithPack(pack, c.known, found).lines.find((l) => l.id === r.id)).toMatchObject({ mark: "wrong", remark: expect.stringMatching(/Also given to dual_detached/) });
});
