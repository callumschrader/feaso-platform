import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { jurisdictionOf } from "../sites/pack-proposals";
import { packById, PACKS } from "./packs";
import { resolvePack } from "./resolve";
import type { RulePack } from "./types";
import { packsOf, storedPacks, type PackVersionRow } from "./versions";

const ORG = "org";
const next = (id: string, over: Partial<RulePack> = {}): RulePack => ({ ...structuredClone(packById(id)!), version: packById(id)!.version + 1, ...over });
const row = (pack: RulePack | null, over: Partial<PackVersionRow> = {}): PackVersionRow => ({ org_id: ORG, pack_id: pack?.id ?? "RANDWICK", version: pack?.version ?? 9, pack, ...over });
const made = (over: Partial<RulePack> = {}) => next("RANDWICK", { id: "MADEUP", version: 1, name: "Madeup", applies: { lep: "Madeup LEP 2020", zones: ["R2"] }, ...over });
const at = (lep: string) => ({ lep, localProvisions: null, fsrAreas: [], lotSizeAreas: [], address: null });

describe("the packs a site uses", () => {
  it("are the built-in ones, the same list, when nothing is published", () => {
    expect(packsOf({})).toBe(PACKS);
    expect(packsOf({ rulePacks: storedPacks([]).packs })).toBe(PACKS);
  });
  it("a published version stands in for the file; the others and the state packs stay", () => {
    const { packs, problems } = storedPacks([row(next("RANDWICK", { name: "Randwick, published" }))]);
    expect(problems).toEqual([]);
    const all = packsOf({ rulePacks: packs });
    expect(all.map((p) => p.id)).toEqual(PACKS.map((p) => p.id));
    expect(all.filter((p) => !PACKS.includes(p)).map((p) => p.name)).toEqual(["Randwick, published"]);
    expect(resolvePack(at("Randwick LEP 2012"), all)).toMatchObject({ pack: { name: "Randwick, published" } });
  });
  it("a council with no file is added, and covers its own LEP only", () => {
    const all = packsOf({ rulePacks: storedPacks([row(made())]).packs });
    expect(all).toHaveLength(PACKS.length + 1);
    expect(resolvePack(at("Madeup LEP 2020"), all)).toMatchObject({ pack: { id: "MADEUP" } });
    expect(resolvePack(at("Madeup LEP 2020"), PACKS)).toMatchObject({ pack: null });
  });
  it("withdrawn: back to the built-in pack, or none", () => expect(storedPacks([row(null)])).toEqual({ packs: [], problems: [] }));
  it("one organisation's packs never reach another's sites", () => {
    const [a, b] = [storedPacks([row(made())]).packs, storedPacks([row(next("RANDWICK"))]).packs];
    expect(packsOf({ rulePacks: a }).some((p) => p.id === "MADEUP")).toBe(true);
    expect(packsOf({ rulePacks: b }).some((p) => p.id === "MADEUP")).toBe(false);
    expect(packsOf({}).some((p) => p.id === "MADEUP")).toBe(false);
  });
});

describe("a stored pack is checked again when it's read", () => {
  it.each<[string, PackVersionRow, RegExp]>([
    ["the wrong version", row(next("RANDWICK"), { version: 7 }), /RANDWICK v7 isn't used: its kind, id or version/],
    ["another council's row", row(next("RANDWICK"), { pack_id: "IW" }), /doesn't match its row/],
    ["a state pack", row({ ...next("STATE-LMR") }), /doesn't match its row/],
    ["a rule that breaks the pack checks", row(next("RANDWICK", { rules: [] })), /no rule/],
    ["something that isn't a pack", row(null, { pack: "x", pack_id: "RANDWICK" }), /doesn't match|can't be read/],
    ["a pack with parts missing", row(null, { pack: { kind: "council", id: "RANDWICK", version: 9 } }), /can't be read/],
    ["the same land as a built-in pack", row(made({ applies: { lep: "Randwick LEP 2012", zones: ["R2"] } })), /covers the same land as RANDWICK/],
  ])("%s isn't used, and the built-in one stays", (_, r, why) => {
    const { packs, problems } = storedPacks([r]);
    expect(packs).toEqual([]);
    expect(problems.join()).toMatch(why);
    expect(packsOf({ rulePacks: packs })).toBe(PACKS);
  });
  it("two published packs for one LEP: only the first is used", () => {
    const { packs, problems } = storedPacks([row(made()), row(made({ id: "MADEUP-2" }))]);
    expect(packs.map((p) => p.id)).toEqual(["MADEUP"]);
    expect(problems.join()).toMatch(/covers the same land as MADEUP/);
  });
});

it("nothing found gives no pack, whichever list is used", () => {
  const found = interpret([], "2026-12-27", null);
  expect(jurisdictionOf(found, null, packsOf({}))).toMatchObject({ pack: null });
});
