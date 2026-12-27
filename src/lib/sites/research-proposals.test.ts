import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { replayFetch } from "../planning/test-fetch";
import fixture from "../research/fixtures/earlwood.json" with { type: "json" };
import { answerText, extractJson, seenSources, type ClaudeMessage } from "../research/transcript";
import { validateOutput } from "../research/validate";
import { planFill } from "./proposals";
import { NOT_FOUND_NOTE, PORTAL_DIFFERS, researchProposals, saleDifference } from "./research-proposals";
import { benchmarkBundle } from "./test-bundle";
import type { SiteRow } from "./types";

const AT = "2026-12-09T08:00:00.000Z";
const msgs = fixture.responses as unknown as ClaudeMessage[];
const out = validateOutput(extractJson(answerText(msgs[1])), seenSources(msgs), "2026-12-09").output;

async function portal() {
  const lookup = await lookUpPlanning(replayFetch(["earlwood"]), "43 Prince Edward Ave, Earlwood", { now: new Date(AT), backoffMs: 0, attempts: 1 });
  return interpret(lookup.layers, "2026-12-09");
}

function blankSite(): SiteRow {
  return {
    ...benchmarkBundle(0).site,
    site_area_m2: null,
    frontage_m: null,
    zone: null,
    lot_dp: null,
    permissibility: "Check",
    controls: Object.fromEntries(["minLot", "minFront", "maxFSR", "maxHt", "minSub"].map((k) => [k, { value: null, source: "Not yet entered", accepted: false }])),
    checks: {},
  };
}

describe("researchProposals (Earlwood fixture, duplex)", () => {
  it("proposes nothing where research agrees with the Portal; holds a difference with both values", async () => {
    const p = researchProposals(out, await portal(), benchmarkBundle(0), AT);
    const by = Object.fromEntries(p.map((x) => [x.field, x]));
    expect(by.zone).toBeUndefined(); // R2 both
    expect(by.minSub).toBeUndefined(); // 460 m² both
    expect(by.maxHt).toMatchObject({ value: 9, hold: true, note: expect.stringContaining(`${PORTAL_DIFFERS} (Portal: 8.5 m)`) });
    // FSR isn't mapped at Earlwood (set by clause), so research may fill it.
    expect(by.maxFSR).toMatchObject({ value: 0.5, display: "0.5:1", source: expect.stringMatching(/^cl 4\.4\(2A\), legislation\.nsw\.gov\.au \(Claude web research\), 9 Dec 2026$/) });
    expect(by.maxFSR.hold).toBeUndefined();
    expect(by.minLot).toMatchObject({ value: 600 });
    expect(by.minFront).toMatchObject({ value: 15 });
    expect(by.sitePerDwelling).toBeUndefined(); // not a duplex control
    expect(by.permissibility).toMatchObject({ value: "Permitted" });
  });

  it("site area, frontage and lot/DP come from the opened listing; never its price guide or result", async () => {
    const p = researchProposals(out, await portal(), benchmarkBundle(0), AT);
    const by = Object.fromEntries(p.map((x) => [x.field, x]));
    expect(by.siteArea).toMatchObject({ value: 619, source: expect.stringContaining("not a survey") });
    expect(by.frontage).toMatchObject({ value: 14.02 });
    expect(by.lotDp).toMatchObject({ value: "Lot 15 DP 13843" });
    expect(JSON.stringify(p)).not.toMatch(/2,?310,?000|2\.2m/);
  });

  it("constraints: found → Needs review; not found → the s10.7 note; not checked → nothing", async () => {
    const p = researchProposals(out, await portal(), benchmarkBundle(0), AT);
    const by = Object.fromEntries(p.map((x) => [x.field, x]));
    expect(by["check:Significant trees / tree controls"].value).toEqual({ s: "Needs review", n: expect.stringContaining("street tree") });
    expect(by["check:Heritage item or conservation area"].value).toEqual({ s: "", n: `${NOT_FOUND_NOTE}: Not listed in Schedule 5.` });
    expect(by["check:Flood planning area"]).toBeUndefined();
    expect(by["check:Contamination (previous uses)"]).toBeUndefined();
  });

  it("townhouses also get site area per dwelling", async () => {
    const th = { scenario: { ...benchmarkBundle(0).scenario!, dev_type: "townhouses" } };
    const withSpd = { ...out, controls: { ...out.controls, sitePerDwelling: { value: 300, clause: "cl 4.1E", sourceUrl: "https://legislation.nsw.gov.au/x" } } };
    expect(researchProposals(withSpd, null, th, AT).some((x) => x.field === "sitePerDwelling")).toBe(true);
  });

  it("with no Portal values, nothing is held", () => {
    const p = researchProposals(out, null, benchmarkBundle(0), AT);
    expect(p.some((x) => x.hold)).toBe(false);
    expect(p.find((x) => x.field === "zone")?.value).toBe("R2 Low Density Residential");
  });
});

describe("planFill with research proposals", () => {
  it("fills empty fields unconfirmed (permissibility 'Check' counts as empty) but never a held difference", async () => {
    const site = blankSite();
    const { patch, proposals } = planFill(site, researchProposals(out, await portal(), benchmarkBundle(0), AT), "run-r", AT, PACKS);
    const by = Object.fromEntries(proposals.map((x) => [x.field, x]));
    expect(by.maxHt.outcome).toBe("pending"); // held, though the site's height is empty
    expect(by.maxFSR.outcome).toBe("filled");
    expect(by.permissibility.outcome).toBe("filled");
    expect(patch).toMatchObject({ permissibility: "Permitted", frontage_m: 14.02, frontage_accepted: false, site_area_m2: 619, site_area_accepted: false });
    const controls = patch!.controls as Record<string, { value: number | null; accepted: boolean }>;
    expect(controls.maxHt.value).toBeNull();
    expect(controls.minLot).toMatchObject({ value: 600, accepted: false });
  });

  it("a frontage within 5 cm is the same", () => {
    const site = { ...blankSite(), frontage_m: 13.9 };
    const p = researchProposals(out, null, benchmarkBundle(0), AT).filter((x) => x.field === "frontage");
    expect(planFill(site, p, "r", AT, PACKS).proposals[0].outcome).toBe("pending");
    expect(planFill({ ...site, frontage_m: 14.03 }, p, "r", AT, PACKS).proposals[0].outcome).toBe("same");
  });
});

describe("saleDifference", () => {
  it("is held, with both prices shown", () => {
    const d = saleDifference({ saleId: "s1", address: "5 Hill St, Earlwood", current: { price: 2000000, sold_date: "2026-05-02" }, found: out.sales[0] }, AT);
    expect(d).toMatchObject({ field: "sale:s1", hold: true, outcome: "pending", current: "$2,000,000, 2026-05-02", display: "$1,950,000, 2026-08-14" });
  });
});
