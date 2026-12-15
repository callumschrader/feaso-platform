import { describe, expect, it } from "vitest";
import { devTypeLabel, formatUpdated, SITE_STATUSES, statusLabel } from "./labels";

describe("statusLabel", () => {
  it("labels every pipeline status", () => {
    expect(SITE_STATUSES.map(statusLabel)).toEqual(["Quick screen", "Full feasibility", "Prior to offer", "Offer made", "Acquired", "Not proceeding"]);
  });

  it("never shows a raw value it doesn't know", () => {
    expect(statusLabel("researched")).toBe("Unknown");
  });
});

describe("formatUpdated", () => {
  it("shows Sydney time, including daylight saving", () => {
    expect(formatUpdated("2026-12-05T09:41:00Z")).toMatch(/5 Dec 2026.*8:41\s?pm/i);
    expect(formatUpdated("2026-06-30T14:30:00Z")).toMatch(/1 July? 2026.*12:30\s?am/i);
  });

  it.each([null, undefined, "", "not a date"])("shows a dash for %j", (v) => {
    expect(formatUpdated(v)).toBe("—");
  });
});

describe("devTypeLabel", () => {
  it("names the development types", () => {
    expect(devTypeLabel("duplex")).toBe("Duplex");
    expect(devTypeLabel("townhouses")).toBe("Townhouses");
    expect(devTypeLabel(null)).toBe("—");
    expect(devTypeLabel("apartments")).toBe("apartments");
  });
});
