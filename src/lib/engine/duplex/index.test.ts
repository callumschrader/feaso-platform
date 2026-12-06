import { describe, expect, it } from "vitest";
import { analyse } from "../core/analyse.ts";
import { earlwood } from "../core/test-inputs.ts";
import { EngineInputError } from "../core/validate.ts";
import { duplexModule, duplexToCore, duplexWithDefaults } from ".";
import type { DuplexSite } from "./standards.ts";

const inputs: Record<string, unknown> = { ...earlwood(), scenario: "Sell both" };
delete inputs.dwellings;
delete inputs.sold;

describe("duplexToCore", () => {
  it("sets two dwellings, both sold", () => {
    expect(duplexToCore(inputs)).toMatchObject({ dwellings: 2, sold: 2 });
  });

  it("sells one and keeps one", () => {
    expect(duplexToCore({ ...inputs, scenario: "Sell one, keep one" })).toMatchObject({ dwellings: 2, sold: 1 });
  });

  it("refuses any other exit label, including the generic ones", () => {
    for (const scenario of ["Sell all", "Sell all but one, keep one", "sell both", undefined]) {
      expect(() => duplexToCore({ ...inputs, scenario })).toThrow(/scenario: must be one of "Sell both", "Sell one, keep one"/);
    }
  });

  it("ignores dwellings and sold passed in", () => {
    expect(duplexToCore({ ...inputs, dwellings: 5, sold: 0 })).toMatchObject({ dwellings: 2, sold: 2 });
  });

  it("reports exit and input problems together", () => {
    try {
      duplexToCore({ ...inputs, scenario: "x", rate: "8" });
      expect.unreachable();
    } catch (e) {
      expect((e as EngineInputError).issues).toEqual(['scenario: must be one of "Sell both", "Sell one, keep one"', "rate: must be a number"]);
    }
  });
});

describe("duplexWithDefaults", () => {
  it("defaults the exit to Sell both", () => {
    expect(duplexWithDefaults({}).scenario).toBe("Sell both");
    expect(duplexWithDefaults({ scenario: "Sell one, keep one" }).scenario).toBe("Sell one, keep one");
  });
});

describe("duplexModule.quickChecks", () => {
  const site: DuplexSite = {
    siteArea: 600,
    frontage: 15,
    minLot: 450,
    minFront: 12,
    maxFSR: 0.6,
    maxHt: 9.5,
    minSub: 250,
    permit: "Check",
    proposedHeight: 8.5,
  };

  it("gates on site area, frontage and permissibility", () => {
    const core = duplexToCore(inputs);
    const q = duplexModule.quickChecks(site, core, analyse(core));
    expect(q.gating.map((t) => t.id)).toEqual(["permissibility", "siteArea", "frontage"]);
  });

  it("passes sale price evidence with an override or comps", () => {
    const a = duplexToCore(inputs);
    expect(duplexModule.quickChecks(site, a, analyse(a)).other[0].status).toBe("pass");
    const b = duplexToCore({ ...inputs, priceOverride: 0 });
    expect(duplexModule.quickChecks(site, b, analyse(b)).other[0]).toMatchObject({ status: "pass", detail: "5 comparable sale(s)" });
  });

  it("leaves sale price evidence unresolved with neither", () => {
    const c = duplexToCore({ ...inputs, priceOverride: 0, comps: [] });
    expect(duplexModule.quickChecks(site, c, analyse(c)).other[0].status).toBe("unresolved");
  });
});

describe("duplexToCore: sales timing", () => {
  it("accepts at-end and drops the key, so duplex requests and results are unchanged", () => {
    expect("salesTiming" in duplexToCore(inputs)).toBe(false);
    expect("salesTiming" in duplexToCore({ ...inputs, salesTiming: "end" })).toBe(false);
  });

  it("refuses staged sales", () => {
    expect(() => duplexToCore({ ...inputs, salesTiming: "staged" })).toThrow(/duplex sales settle at the end/);
  });
});
