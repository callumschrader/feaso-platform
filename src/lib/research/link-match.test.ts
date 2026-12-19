import { describe, expect, it } from "vitest";
import { isResultsPage, linkMatches, shownLinks } from "./link-match.ts";

const BAYVIEW = "44 Bayview Avenue, Earlwood";
const DUPLEXES = "https://www.domain.com.au/sold-listings/earlwood-nsw-2206/duplex/";

describe("linkMatches", () => {
  it("the owner's case: Domain's results page for 44 Bayview (37B Earlwood Avenue is first on it) is refused, though it mentions 44 Bayview", () => {
    const page = {
      titles: ["263 Duplexes Sold & Auction Results in Earlwood, NSW 2206 - Domain.com.au"],
      text: "![37B Earlwood Avenue, Earlwood NSW 2206](a) $2,582,500 ![44 Bayview Avenue, Earlwood NSW 2206](b) ![44 Bayview Avenue, Earlwood NSW 2206](c) $2,975,000",
    };
    expect(linkMatches(DUPLEXES, BAYVIEW, page)).toBe(false);
    expect(linkMatches(DUPLEXES, "37B Earlwood Avenue, Earlwood", page)).toBe(false);
  });

  it("the address in the URL", () => {
    expect(linkMatches("https://www.domain.com.au/44-bayview-avenue-earlwood-nsw-2206-2019836686", BAYVIEW)).toBe(true);
    expect(linkMatches("https://www.raineandhorne.com.au/x/properties/44-bayview-avenue-earlwood-2206-new-south-wales", BAYVIEW)).toBe(true);
    expect(linkMatches("https://www.ratemyagent.com.au/a/property-listings/132b-prince-edward-ave-earlwood-aj90c0", "132B Prince Edward Avenue, Earlwood")).toBe(true);
    expect(linkMatches("https://www.domain.com.au/37b-earlwood-avenue-earlwood-nsw-2206-2021111635", BAYVIEW)).toBe(false);
  });

  it("the address in a title, whatever the URL says", () => {
    const url = "https://www.realestate.com.au/sold/property-house-nsw-earlwood-141234567";
    expect(linkMatches(url, BAYVIEW, { titles: ["Sold for $2,975,000 on Mar 27, 2025 - 44 Bayview Avenue, Earlwood, ..."], text: "" })).toBe(true);
    expect(linkMatches(url, BAYVIEW, { titles: ["Sold 37B Earlwood Avenue, Earlwood NSW 2206"], text: "44 Bayview Avenue 44 Bayview Avenue" })).toBe(false);
    expect(linkMatches(url, BAYVIEW)).toBe(false);
  });

  it("numbers, letters, units and suburbs are kept apart", () => {
    const at = (slug: string) => `https://www.domain.com.au/${slug}`;
    expect(linkMatches(at("44a-bayview-avenue-earlwood-nsw-2206-1"), BAYVIEW)).toBe(false);
    expect(linkMatches(at("144-bayview-avenue-earlwood-nsw-2206-1"), BAYVIEW)).toBe(false);
    expect(linkMatches(at("44-bayview-avenue-earlwood-nsw-2206-1"), "44A Bayview Ave, Earlwood")).toBe(false);
    expect(linkMatches(at("2-12-banks-street-earlwood-nsw-2206-1"), "2/12 Banks St, Earlwood")).toBe(true);
    expect(linkMatches(at("2-12-banks-street-earlwood-nsw-2206-1"), "Unit 2, 12 Banks St, Earlwood")).toBe(true);
    expect(linkMatches(at("2-12-banks-street-earlwood-nsw-2206-1"), "1/12 Banks St, Earlwood")).toBe(false);
    expect(linkMatches(at("2-12-banks-street-earlwood-nsw-2206-1"), "12 Banks St, Earlwood")).toBe(false);
    expect(linkMatches(at("44-bayview-avenue-tempe-nsw-2044-1"), BAYVIEW)).toBe(false);
    expect(linkMatches(at("5-the-boulevarde-earlwood-nsw-2206-1"), "5 The Boulevarde, Earlwood")).toBe(true);
  });

  it("the text the run read counts only when the page names no address itself and is mostly about this one", () => {
    const url = "https://agency.example/listing/9912";
    expect(linkMatches(url, BAYVIEW, { titles: ["Luxury duplex half"], text: "44 Bayview Ave, Earlwood. Inspect 44 Bayview Avenue. Our office: 2 Homer Street, Earlwood" })).toBe(true);
    expect(linkMatches(url, BAYVIEW, { titles: ["Recent results"], text: "37B Earlwood Avenue sold. 44 Bayview Avenue sold." })).toBe(false);
    expect(linkMatches(url, BAYVIEW, { titles: ["Luxury duplex half"], text: "" })).toBe(false);
  });

  it("no street number, or not a URL: refused", () => {
    expect(linkMatches("https://x.com/bayview-avenue", "Bayview Avenue, Earlwood")).toBe(false);
    expect(linkMatches("nope", BAYVIEW)).toBe(false);
  });
});

describe("isResultsPage and shownLinks", () => {
  it("knows the portals' lists from their listing pages", () => {
    for (const u of [DUPLEXES, "https://www.domain.com.au/sale/tempe-nsw-2044/house/", "https://www.realestate.com.au/sold/in-earlwood,+nsw+2206/list-1"]) expect(isResultsPage(u)).toBe(true);
    for (const u of ["https://www.domain.com.au/44-bayview-avenue-earlwood-nsw-2206-2019836686", "https://www.realestate.com.au/sold/property-house-nsw-earlwood-141234567", "https://www.example.com/sold/37b-earlwood-avenue", null]) expect(isResultsPage(u)).toBe(false);
  });

  it("a research sale on file never shows a results page; a person's own links are left alone", () => {
    const good = "https://agent.example/37b-earlwood-avenue";
    expect(shownLinks("claude", [DUPLEXES, good, null])).toEqual({ urls: [good], dropped: true });
    expect(shownLinks("manual", [DUPLEXES])).toEqual({ urls: [DUPLEXES], dropped: false });
  });
});
