import { describe, expect, it } from "vitest";
import { PACKS } from "../rules/packs.ts";
import { packIssues } from "../rules/validate.ts";
import { assembleDraft } from "./assemble.ts";
import { LEP_ANSWER, LEP_PAGES, LEP_READ, LEP_TEXTS, rule } from "./test-answers.ts";
import { combine, validateCouncil } from "./validate.ts";

const draftOf = (extra: unknown[] = []) =>
  assembleDraft(combine([validateCouncil({ ...LEP_ANSWER, rules: [...LEP_ANSWER.rules, ...extra] }, { read: LEP_READ, pages: LEP_PAGES, texts: LEP_TEXTS }).output]), { id: "DRAFT-madeup", name: "Madeup", lep: "Madeup LEP 2020", zone: "R2", today: "2026-12-27", hpc: null });
const issues = (d: ReturnType<typeof draftOf>) => packIssues(d.pack, [...PACKS.map((p) => p.id), d.pack.id]);

describe("the draft pack", () => {
  const d = draftOf();
  it("passes the built-in packs' own checks, and confirms what passed every check", () => {
    expect(issues(d)).toEqual([]);
    expect(d.pack.rules.every((r) => r.status === "Confirmed" && r.kind === "standard" && r.page === 9)).toBe(true);
  });
  it("wires each rule from its slot, never from the answer", () => {
    expect(d.pack.rules[0]).toMatchObject({ id: "lot_parent", control: "minLot", measure: "site_area", noVariation: true });
    expect(d.pack.rules[1]).toMatchObject({ id: "fsr", control: "maxFSR", measure: "gfa", when: { form: "attached" } });
  });
  it("puts a clause's own table before the map it replaces", () => {
    expect(d.pack.pathways.dual_occ!.routes.DA!.rules).toEqual(["lot_parent", "fsr", "fsr_2"]);
    expect(d.pack.rules[2].value).toEqual({ type: "from", from: "fsr_map" });
    expect(d.pack.pathways.semi_torrens!.routes.DA!.rules).toEqual(["fsr_2"]);
  });
  it("keeps the two forms of dual occupancy apart where the zone does", () => {
    expect(d.pack.pathways.dual_occ).toMatchObject({ permission: { value: "Permitted", status: "Confirmed" }, detachedPermission: { value: "Prohibited", status: "Confirmed", unconfirmed: true } });
  });
  it("lists what wasn't found", () => {
    expect(d.gaps.find((g) => g.slot === "lot_parent")?.uses).toEqual(["semi", "house"]);
    expect(d.gaps.some((g) => g.slot === "setback_front")).toBe(true);
  });
  it("shows a conditional rule but never tests a site on it", () => {
    const x = draftOf([rule({ slot: "height", value: { type: "number", value: 9 }, condition: "corner lots", quotes: [] })]);
    const r = x.pack.rules.find((y) => y.id === "height")!;
    expect(r).toMatchObject({ note: "Only where: corner lots", status: "VERIFY" });
    expect(r).not.toHaveProperty("measure");
    expect(issues(x)).toEqual([]);
  });
  it("limits a rule to its map area", () => {
    const x = draftOf([rule({ slot: "fsr", value: { type: "number", value: 0.5 }, areas: { map: "fsr", names: ["Area 9"] } }), rule({ slot: "height", value: { type: "number", value: 9 }, areas: { map: "other", names: ["Hilltop"] } })]);
    expect(x.pack.rules.find((r) => r.when?.fsrMapArea)).toMatchObject({ when: { fsrMapArea: ["Area 9"] }, measure: "gfa" });
    expect(x.pack.rules.find((r) => r.id === "height")).toMatchObject({ note: "Only in Hilltop" });
    expect(issues(x)).toEqual([]);
  });
});
