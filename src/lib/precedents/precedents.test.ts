import { describe, expect, it } from "vitest";
import { inStreet, isOwnApproval, lotsText, parsePrecedent, streetKeyOf, streetText } from "./precedents.ts";

describe("street key", () => {
  it("normalises the street and suburb the way NSW address points spell them", () => {
    expect(streetKeyOf("59 Neville St, Marrickville")).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(streetKeyOf("59 NEVILLE STREET MARRICKVILLE")).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(streetKeyOf("10 Cary Street, Marrickville NSW 2204")).toBe("CARY STREET|MARRICKVILLE");
    expect(streetKeyOf("2/43 Prince Edward Ave, Earlwood")).toBe("PRINCE EDWARD AVENUE|EARLWOOD");
    expect(streetKeyOf("19-21 Holmesdale St Marrickville")).toBe("HOLMESDALE STREET|MARRICKVILLE");
    expect(streetKeyOf("12A Smith Street, Lane Cove")).toBe("SMITH STREET|LANE COVE");
  });

  it("takes the suburb when given, and needs one", () => {
    expect(streetKeyOf("59 Neville St", "Marrickville")).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(streetKeyOf("59 Neville St")).toBeNull();
    expect(streetKeyOf("Somewhere in Marrickville")).toBeNull();
  });

  it("reads back", () => expect(streetText("PRINCE EDWARD AVENUE|EARLWOOD")).toBe("Prince Edward Avenue, Earlwood"));
});

const neville = {
  address: "59 Neville St, Marrickville",
  suburb: "Marrickville",
  da_number: "DA/2025/0378",
  route: "DA",
  pathway: "semi_torrens",
  decided: "2025-11-21",
  site_area_m2: 551.3,
  lots: [{ label: "59A", area_m2: 278.6, frontage_m: 5.801, gfa_m2: 220.1 }, { area_m2: 272.7, frontage_m: 5.731 }],
  fsr: 0.8,
};

describe("parsePrecedent", () => {
  it("accepts a full precedent and fills nothing silently", () => {
    const p = parsePrecedent(neville);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.streetKey).toBe("NEVILLE STREET|MARRICKVILLE");
    expect(p.value).toMatchObject({ outcome: "approved", approx: false, council: null, lodged: null, months_to_decide: null, lots: [{ label: "59A", area_m2: 278.6 }, { label: null, gfa_m2: null }] });
  });

  it("lists every problem", () => {
    const p = parsePrecedent({ address: "Nowhere", route: "Appeal", decided: "21/11/2025", fsr: 12, lots: [{}], source_url: "http://x.example", applicant: "ignored" });
    expect(p.ok).toBe(false);
    if (p.ok) return;
    expect(p.issues.join(" | ")).toMatch(/route: one of DA, CDC, modification, review/);
    expect(p.issues.join(" | ")).toMatch(/decided: a year/);
    expect(p.issues.join(" | ")).toMatch(/fsr: between 0 and 10/);
    expect(p.issues.join(" | ")).toMatch(/lot 1: needs an area/);
    expect(p.issues.join(" | ")).toMatch(/source_url: an https link/);
    expect(p.issues.join(" | ")).toMatch(/address: needs a street name/);
  });

  it("partial dates: a year or a month is fine, an impossible month isn't", () => {
    expect(parsePrecedent({ ...neville, decided: "2020" }).ok).toBe(true);
    expect(parsePrecedent({ ...neville, decided: "2025-02" }).ok).toBe(true);
    expect(parsePrecedent({ ...neville, decided: "2025-13" }).ok).toBe(false);
  });

  it("keeps no field for a person", () => {
    const p = parsePrecedent({ ...neville, applicant: "A Person", owner: "B Person" });
    expect(p.ok && Object.keys(p.value)).not.toContain("applicant");
  });
});

describe("display and linking", () => {
  it("lotsText marks approximate figures", () => {
    expect(lotsText({ approx: true, lots: [{ label: null, area_m2: 194, frontage_m: 6.1, gfa_m2: null }] })).toBe("~194 m² / ~6.10 m");
    expect(lotsText({ approx: false, lots: [] })).toBe("—");
  });

  it("inStreet: same street only, the site's own approval first, then the newest", () => {
    const rows = [
      { street_key: "NEVILLE STREET|MARRICKVILLE", address: "55 Neville St, Marrickville", decided: "2024" },
      { street_key: "NEVILLE STREET|MARRICKVILLE", address: "59 Neville St, Marrickville", decided: "2025-11-21" },
      { street_key: "NEVILLE STREET|MARRICKVILLE", address: "70 Neville St, Marrickville", decided: "2026" },
      { street_key: "CARY STREET|MARRICKVILLE", address: "1 Cary St, Marrickville", decided: "2026" },
    ];
    expect(inStreet(rows, "NEVILLE STREET|MARRICKVILLE", "59 Neville Street Marrickville").map((r) => r.address)).toEqual([
      "59 Neville St, Marrickville",
      "70 Neville St, Marrickville",
      "55 Neville St, Marrickville",
    ]);
    expect(inStreet(rows, null)).toEqual([]);
  });

  it("isOwnApproval: same number and street", () => {
    expect(isOwnApproval({ address: "59 Neville St, Marrickville" }, "59 Neville Street Marrickville")).toBe(true);
    expect(isOwnApproval({ address: "59 Neville St, Marrickville" }, "61 Neville Street Marrickville")).toBe(false);
    expect(isOwnApproval({ address: "59 Neville St, Marrickville" }, null)).toBe(false);
  });
});
