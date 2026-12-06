import { describe, expect, it } from "vitest";
import { orgDefaults, SPEC_DEFAULTS, withDefaults } from "./defaults.ts";

describe("withDefaults", () => {
  it("fills missing inputs from the spec defaults", () => {
    const s = withDefaults({ purchase: 1000000 });
    expect(s.purchase).toBe(1000000);
    expect(s.cont).toBe(7.5);
    expect(s.target).toBe(20);
    expect(s.dutyTable).toBe("NSW-2026-27");
    expect(s.comps).toEqual([]);
  });

  it("prefers org settings over spec defaults", () => {
    const s = withDefaults({}, { targetMarginPct: 18, programme: { build: 12 }, saleLegalPerDwelling: 4000 });
    expect(s.target).toBe(18);
    expect(s.mBuild).toBe(12);
    expect(s.mApprove).toBe(3);
    expect(s.saleLegal).toBe(4000);
  });

  it("prefers scenario values over both", () => {
    expect(withDefaults({ target: 25 }, { targetMarginPct: 18 }).target).toBe(25);
  });

  it("keeps zero and invalid values for validation to judge", () => {
    const s = withDefaults({ cont: 0, rate: "8" as unknown as number });
    expect(s.cont).toBe(0);
    expect(s.rate).toBe("8");
  });

  it("treats undefined as missing", () => {
    expect(withDefaults({ cont: undefined }).cont).toBe(7.5);
  });

  it("gives each call its own comps list", () => {
    const a = withDefaults({});
    a.comps!.push({ p: 1 });
    expect(withDefaults({}).comps).toEqual([]);
    expect(SPEC_DEFAULTS.comps).toEqual([]);
  });

  it("keeps extra keys such as product selectors", () => {
    expect(withDefaults({ scenario: "Sell both" }).scenario).toBe("Sell both");
  });
});

describe("orgDefaults", () => {
  it("maps the seeded JAC Projects settings to input keys", () => {
    expect(
      orgDefaults({
        programme: { approve: 3, build: 10, sell: 2 },
        prelimsPct: 6,
        hbcfPct: 1.2,
        lslPct: 0.25,
        contingencyPct: 7.5,
        lvrPct: 70,
        ratePct: 8.5,
        estabPct: 1,
        targetMarginPct: 20,
        agentPct: 2,
        marketing: 25000,
        saleLegalPerDwelling: 3500,
        dutyTable: "NSW-2026-27",
      }),
    ).toEqual({
      mApprove: 3,
      mBuild: 10,
      mSell: 2,
      prelims: 6,
      hbcf: 1.2,
      lsl: 0.25,
      cont: 7.5,
      lvr: 70,
      rate: 8.5,
      estab: 1,
      target: 20,
      agentPct: 2,
      marketing: 25000,
      saleLegal: 3500,
      dutyTable: "NSW-2026-27",
    });
  });

  it("returns nothing for empty settings", () => {
    expect(orgDefaults({})).toEqual({});
  });
});
