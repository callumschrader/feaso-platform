import { describe, expect, it } from "vitest";
import { gatesCrossed, isSiteStatus, modeFor, nextStage, SITE_STATUSES, STAGE_LABELS, stageIndex } from "./stages";

describe("stages", () => {
  it("lists the stages with prior to offer between full and offer", () => {
    expect(SITE_STATUSES).toEqual(["screening", "full", "prior_to_offer", "offer", "acquired", "not_proceeding"]);
    expect(SITE_STATUSES.map((s) => STAGE_LABELS[s])).toEqual(["Quick screen", "Full feasibility", "Prior to offer", "Offer made", "Acquired", "Not proceeding"]);
    expect(isSiteStatus("prior_to_offer")).toBe(true);
    expect(isSiteStatus("sold")).toBe(false);
  });

  it("orders the line; not proceeding is off it", () => {
    expect(stageIndex("screening")).toBe(0);
    expect(stageIndex("acquired")).toBe(4);
    expect(stageIndex("not_proceeding")).toBe(-1);
    expect(nextStage("screening")).toBe("full");
    expect(nextStage("full")).toBe("prior_to_offer");
    expect(nextStage("acquired")).toBeNull();
    expect(nextStage("not_proceeding")).toBeNull();
  });

  it("forward moves pass every gate on the way; back moves pass none", () => {
    expect(gatesCrossed("screening", "full")).toEqual(["quick"]);
    expect(gatesCrossed("full", "prior_to_offer")).toEqual(["full"]);
    expect(gatesCrossed("screening", "offer")).toEqual(["quick", "full", "offer"]);
    expect(gatesCrossed("prior_to_offer", "offer")).toEqual(["offer"]);
    expect(gatesCrossed("offer", "acquired")).toEqual([]);
    expect(gatesCrossed("offer", "screening")).toEqual([]);
    expect(gatesCrossed("full", "full")).toEqual([]);
    expect(gatesCrossed("offer", "not_proceeding")).toEqual([]);
  });

  it("reopening a site that isn't proceeding passes the gates again", () => {
    expect(gatesCrossed("not_proceeding", "screening")).toEqual([]);
    expect(gatesCrossed("not_proceeding", "full")).toEqual(["quick"]);
    expect(gatesCrossed("not_proceeding", "prior_to_offer")).toEqual(["quick", "full"]);
  });

  it("the mode follows the stage", () => {
    expect(modeFor("screening")).toBe("quick");
    for (const s of ["full", "prior_to_offer", "offer", "acquired"] as const) expect(modeFor(s)).toBe("full");
    expect(modeFor("not_proceeding")).toBeNull();
  });
});
