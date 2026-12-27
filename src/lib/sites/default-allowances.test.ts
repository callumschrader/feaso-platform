import { describe, expect, it } from "vitest";
import { ALLOWANCE_TYPES, defaultText, parseDefaultAllowances, prefillFor, prefillForAssets, readDefaultAllowances, SERVICES_ITEM } from "./default-allowances";
import { buildEngineRequest } from "./engine-request";
import { requestHash } from "./results";
import { benchmarkBundle } from "./test-bundle";
import type { Json } from "./types";

const SEWER = { type: "services:sewer", description: "Build over sewer", cost: 18000, months: 2, phase: "approval" } as const;
const POWER = { type: "services:electricity", description: "Move a cable", cost: 9000, months: 1, phase: "construction" } as const;

describe("default allowances", () => {
  it("accepts typed figures and refuses anything incomplete, unknown or repeated", () => {
    expect(parseDefaultAllowances([{ ...SEWER, cost: "$18,000", months: "2" }])).toEqual({ ok: true, value: [SEWER] });
    expect(parseDefaultAllowances([])).toEqual({ ok: true, value: [] });
    for (const bad of [{ type: "x" }, { description: "" }, { cost: "", months: "" }, { cost: -1 }, { cost: 10.5 }, { cost: "abc" }, { months: 25 }, { phase: "sales" }]) expect(parseDefaultAllowances([{ ...SEWER, ...bad }]).ok, JSON.stringify(bad)).toBe(false);
    expect(parseDefaultAllowances([SEWER, SEWER])).toMatchObject({ ok: false, errors: [expect.stringContaining("already in the list")] });
    expect(parseDefaultAllowances("x").ok).toBe(false);
  });
  it("reads nothing from an organisation with none, and leaves out what isn't valid", () => {
    expect([readDefaultAllowances(null), readDefaultAllowances({} as Json)]).toEqual([[], []]);
    expect(readDefaultAllowances({ allowances: [SEWER, { type: "x" }] } as unknown as Json)).toEqual([SEWER]);
  });
  it("covers every checklist item once, and each kind of service", () => {
    expect(new Set(ALLOWANCE_TYPES.map((t) => t.type)).size).toBe(ALLOWANCE_TYPES.length);
    expect(ALLOWANCE_TYPES.map((t) => t.type)).toEqual(expect.arrayContaining([SERVICES_ITEM, "services:sewer", "services:pole", "Acid sulfate soils"]));
  });
  it("services: costs add up, the longest time counts, and a kind with no default means no pre-fill", () => {
    expect(prefillForAssets([SEWER, POWER], ["sewer", "sewer", "electricity"])).toEqual({ cost: 27000, months: 2, phase: "approval", from: "Build over sewer; Move a cable" });
    expect(prefillForAssets([SEWER], ["sewer", "gas"])).toBeNull();
    const any = { ...POWER, type: SERVICES_ITEM, cost: 5000 };
    expect(prefillForAssets([SEWER, any], ["gas", "telecoms"])).toMatchObject({ cost: 5000 });
    expect([prefillFor([SEWER], SERVICES_ITEM), prefillFor([any], SERVICES_ITEM)?.cost]).toEqual([null, 5000]);
    expect(defaultText(SEWER)).toBe("$18,000 and 2 months (Approval)");
  });
  it("never reaches the engine request", () => {
    const b = benchmarkBundle(0);
    const has = { ...b, orgDefaults: { ...(b.orgDefaults as object), allowances: [SEWER] } as unknown as Json };
    expect(requestHash(buildEngineRequest(has))).toBe(requestHash(buildEngineRequest(b)));
  });
});
