import { describe, expect, it } from "vitest";
import { addressMatches, addressPointSource, locationView, mapLink, matchedAddressOf } from "./location";

const SOURCE = "NSW address point for 43 PRINCE EDWARD AVENUE EARLWOOD, 7 Dec 2026";
const URL = "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Geocoded_Addressing_Theme/FeatureServer/1/query?f=json";

describe("location source line", () => {
  it("is written and read back the same way", () => {
    expect(addressPointSource("43 PRINCE EDWARD AVENUE EARLWOOD", "7 Dec 2026")).toBe(SOURCE);
    expect(matchedAddressOf(SOURCE)).toBe("43 PRINCE EDWARD AVENUE EARLWOOD");
  });
  it("gives nothing for any other source", () => {
    expect(matchedAddressOf("Entered by hand")).toBeNull();
    expect(matchedAddressOf(null)).toBeNull();
    expect(matchedAddressOf("NSW address point for , 7 Dec 2026")).toBeNull();
  });
});

describe("addressMatches", () => {
  it("matches the typed address with or without the suburb, abbreviations expanded", () => {
    expect(addressMatches("43 Prince Edward Ave, Earlwood NSW 2206", "43 PRINCE EDWARD AVENUE EARLWOOD")).toBe(true);
    expect(addressMatches("43 Prince Edward Avenue", "43 PRINCE EDWARD AVENUE EARLWOOD")).toBe(true);
  });
  it("doesn't match another number or a longer number", () => {
    expect(addressMatches("4 Prince Edward Avenue", "43 PRINCE EDWARD AVENUE EARLWOOD")).toBe(false);
    expect(addressMatches("43 Prince Edward Avenue Earlwood", "43 PRINCE EDWARD AVENUE BARDWELL PARK")).toBe(false);
  });
  it("is unknown without both", () => {
    expect(addressMatches(null, "43 PRINCE EDWARD AVENUE EARLWOOD")).toBeNull();
    expect(addressMatches("43 Prince Edward Avenue", null)).toBeNull();
  });
});

describe("locationView", () => {
  const site = { lat: -33.9251234567, lng: 151.1309876543, address: "43 Prince Edward Avenue, Earlwood", field_meta: { location: { source: SOURCE, sourceUrl: URL, accepted: false } } };

  it("shows the point, the matched address and the Confirmed flag", () => {
    expect(locationView(site)).toEqual({
      point: { lat: -33.9251234567, lng: 151.1309876543 },
      matched: "43 Prince Edward Avenue Earlwood",
      matches: true,
      source: SOURCE,
      sourceUrl: URL,
      accepted: false,
      coordinates: "-33.925123, 151.130988",
    });
  });
  it("flags a point matched to an address the site no longer has", () => {
    expect(locationView({ ...site, address: "12 Other Street, Earlwood" }).matches).toBe(false);
  });
  it("has nothing to confirm when no lookup set it (no entry = confirmed)", () => {
    const v = locationView({ lat: null, lng: null, address: "1 Test St", field_meta: {} });
    expect(v).toMatchObject({ point: null, coordinates: null, accepted: null, matched: null });
  });
});

describe("mapLink", () => {
  it("is Google Maps' documented link to a point, to six decimal places", () => {
    expect(mapLink({ lat: -33.9251234567, lng: 151.1309876543 })).toBe("https://www.google.com/maps/search/?api=1&query=-33.925123,151.130988");
  });
  it("is nothing without a point", () => {
    expect(mapLink(null)).toBeNull();
    expect(mapLink({ lat: Number.NaN, lng: 151 })).toBeNull();
  });
});
