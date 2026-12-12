import { describe, expect, it } from "vitest";
import { columnAuthority, lmrOf, readFacts, settled, unconfirmedFacts, writeFacts, type FactEntry } from "./facts";
import { benchmarkBundle } from "./test-bundle";

const e = (over: Partial<FactEntry>): FactEntry => ({ value: "Area 2", source: "map", sourceUrl: "https://x", authority: "map", accepted: false, runId: "r", at: "2026-12-12", by: null, ...over });

describe("readFacts / writeFacts", () => {
  it("keeps known keys and well-formed entries, defaulting authority to user", () => {
    const f = readFacts({ localProvisions: e({}), bogus: e({}), siteType: { value: "corner", sourceUrl: "javascript:x" }, lmr: "junk" } as never);
    expect(Object.keys(f)).toEqual(["localProvisions", "siteType"]);
    expect(f.siteType).toMatchObject({ authority: "user", sourceUrl: null, accepted: false });
    expect(readFacts(writeFacts(f))).toEqual(f);
    expect(readFacts(null)).toEqual({});
  });
});

describe("authority", () => {
  const site = { ...benchmarkBundle(0).site, site_area_m2: 551.3, site_area_source: "Deposited plan", frontage_m: 11.4, frontage_source: "Measured on the NSW cadastre boundary (not a survey), 12 Dec 2026" };
  it("reads the column's authority from its fact while they match, else from its source", () => {
    expect(columnAuthority({ ...site, facts: { siteArea: e({ value: 551.3, authority: "plan" }) } }, "siteArea")).toBe("plan");
    expect(columnAuthority({ ...site, facts: { siteArea: e({ value: 540, authority: "cadastre" }) } }, "siteArea")).toBe("user"); // changed by hand since
    expect(columnAuthority({ ...site, facts: {} }, "frontage")).toBe("cadastre");
    expect(columnAuthority({ ...site, site_area_m2: null, facts: {} }, "siteArea")).toBeNull();
  });
  it("a deposited plan, survey or s10.7 settles a weaker difference; a hand entry doesn't", () => {
    expect(settled("plan", "cadastre")).toBe(true);
    expect(settled("s10.7", "plan")).toBe(true);
    expect(settled("user", "cadastre")).toBe(false);
    expect(settled("plan", "plan")).toBe(false);
    expect(settled(null, "cadastre")).toBe(false);
  });
});

describe("unconfirmedFacts and lmrOf", () => {
  it("lists the confirmable facts not yet ticked", () => {
    const facts = { localProvisions: e({}), siteType: e({ value: "mid_block", accepted: true }), frontages: e({ value: [] }) };
    expect(unconfirmedFacts({ facts } as never)).toEqual(["localProvisions"]);
  });
  it("reads the LMR answer", () => {
    expect(lmrOf({ facts: { lmr: e({ value: "outside", accepted: true }) } } as never)?.value).toBe("outside");
    expect(lmrOf({ facts: { lmr: e({ value: "maybe" }) } } as never)).toBeNull();
    expect(lmrOf({ facts: {} } as never)).toBeNull();
  });
});
