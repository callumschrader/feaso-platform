import { describe, expect, it } from "vitest";
import { heatColour, money, moneyShort, monthYear, pct, pctValue, quantity, readerUrl, safeUrl, sourceLabel, sourceText } from "./format";

describe("format", () => {
  it("money rounds to the dollar", () => {
    expect(money(1151913.4)).toBe("$1,151,913");
    expect(money(-2500.6)).toBe("-$2,501");
    expect(money(0)).toBe("$0");
    expect(money(null)).toBe("—");
    expect(money(NaN)).toBe("—");
  });

  it("moneyShort", () => {
    expect(moneyShort(2350000)).toBe("$2.35m");
    expect(moneyShort(-850400)).toBe("−$850k");
    expect(moneyShort(900)).toBe("$900");
    expect(moneyShort(undefined)).toBe("—");
  });

  it("pct shows ratios as percentages; missing IRR as a dash", () => {
    expect(pct(0.19904)).toBe("19.9%");
    expect(pct(0.2639, 0)).toBe("26%");
    expect(pct(-0.05)).toBe("-5.0%");
    expect(pct(null)).toBe("—");
  });

  it("pctValue and quantity", () => {
    expect(pctValue(8.5)).toBe("8.5%");
    expect(pctValue(0.25)).toBe("0.25%");
    expect(quantity(12.2, "m")).toBe("12.2 m");
    expect(quantity(1234.567, "m²")).toBe("1,234.57 m²");
    expect(quantity(null, "m")).toBe("—");
  });

  it("monthYear", () => {
    expect(monthYear("2026-06-01")).toBe("Jun 2026");
    expect(monthYear("2026-13-01")).toBe("—");
    expect(monthYear(null)).toBe("—");
  });

  it("heatColour runs from red (loss) to olive (well above target)", () => {
    expect(heatColour(-0.2, 20).background).toBe("rgb(169,71,47)");
    expect(heatColour(0.5, 20).background).toBe("rgb(49,61,42)");
    expect(heatColour(0.5, 20).color).toBe("#f3ebdd");
    expect(heatColour(0.1, 20).color).toBe("#283223");
    expect(heatColour(null, 20).background).toMatch(/^rgb/);
  });

  it("safeUrl keeps only http(s) links", () => {
    expect(safeUrl("https://legislation.nsw.gov.au/x")).toBe("https://legislation.nsw.gov.au/x");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,hi")).toBeNull();
    expect(safeUrl("not a url")).toBeNull();
    expect(safeUrl(42)).toBeNull();
  });
});

describe("sourceLabel", () => {
  it("names well-known sites, else shows the host without www", () => {
    expect(sourceLabel("https://www.domain.com.au/2a-undercliffe-road-earlwood-nsw-2206-2020148100")).toBe("Domain");
    expect(sourceLabel("https://legislation.nsw.gov.au/view/html/inforce/current/epi-2023-0336")).toBe("NSW Legislation");
    expect(sourceLabel("https://apps.planningportal.nsw.gov.au/prweb/x")).toBe("NSW Planning Portal");
    expect(sourceLabel("https://www.raineandhorne.com.au/bardwellparkkingsgroveearlwood/properties/44a")).toBe("Raine & Horne");
    expect(sourceLabel("http://www2.example.com.au/a?b=c")).toBe("example.com.au");
  });
  it("refuses anything but http(s)", () => {
    expect(sourceLabel("javascript:alert(1)")).toBeNull();
    expect(sourceLabel("ftp://x.com/a")).toBeNull();
    expect(sourceLabel("not a url")).toBeNull();
    expect(sourceLabel(null)).toBeNull();
  });
});

describe("sourceText", () => {
  it("takes the link's host and any URL out of a source description", () => {
    const leg = "https://legislation.nsw.gov.au/view/html/x";
    expect(sourceText("cl 4.3, legislation.nsw.gov.au (Claude web research), 9 Dec 2026", leg)).toBe("cl 4.3, Claude web research, 9 Dec 2026");
    expect(sourceText("legislation.nsw.gov.au (Claude web research), 9 Dec 2026", leg)).toBe("Claude web research, 9 Dec 2026");
    expect(sourceText("Listing (domain.com.au, Claude web research), 9 Dec 2026; not a survey", "https://www.domain.com.au/x")).toBe("Listing (Claude web research), 9 Dec 2026; not a survey");
    expect(sourceText("See https://example.com/a?b=1 for more", null)).toBe("See for more");
    expect(sourceText("Planning Portal, Height of Building map, 9 Dec 2026", "https://mapprod3.environment.nsw.gov.au/x")).toBe("Planning Portal, Height of Building map, 9 Dec 2026");
    expect(sourceText(null)).toBe("");
  });
});

describe("readerUrl (D1)", () => {
  it("the lookup's raw map queries open the viewer a person can read; other links are left alone", () => {
    const portal = "https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/EPI_Primary_Planning_Layers/MapServer/2/query?geometry=1&f=json";
    const cadastre = "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/FeatureServer/8/query?f=json";
    expect(sourceLabel(readerUrl(portal))).toBe("NSW Planning Portal");
    expect(sourceLabel(readerUrl(cadastre))).toBe("SIX Maps (NSW land parcels)");
    for (const u of [portal, cadastre]) expect(readerUrl(u)).not.toContain("/rest/services/");
    expect(readerUrl("https://www.domain.com.au/x")).toBe("https://www.domain.com.au/x");
    expect(readerUrl("javascript:alert(1)")).toBeNull();
  });
});
