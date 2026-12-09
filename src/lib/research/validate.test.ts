import { describe, expect, it } from "vitest";
import fixture from "./fixtures/earlwood.json" with { type: "json" };
import { answerText, extractJson, seenSources, type ClaudeMessage } from "./transcript.ts";
import { parseSaleDate, validateOutput } from "./validate.ts";

const msgs = fixture.responses as unknown as ClaudeMessage[];
const seen = seenSources(msgs);
const raw = extractJson(answerText(msgs[1])) as Record<string, unknown>;
const TODAY = "2026-12-09";
const { output, issues } = validateOutput(raw, seen, TODAY);

describe("validateOutput on the Earlwood fixture", () => {
  it("keeps planning values from opened pages, with clause and link", () => {
    expect(output.controls.zone?.value).toBe("R2 Low Density Residential");
    expect(output.controls.minLot).toEqual({ value: 600, clause: "cl 4.1A(2)", sourceUrl: "https://legislation.nsw.gov.au/view/html/inforce/current/epi-2023-0012" });
    expect(output.controls.maxFSR?.value).toBe(0.5);
    expect(output.controls.sitePerDwelling).toBeUndefined();
  });

  it("keeps the listing for the Research panel, marked opened", () => {
    expect(output.listing).toMatchObject({ status: "sold", priceGuide: "$2.2m - $2.4m", salePrice: 2310000, landArea: 619, frontage: 14.02, opened: true });
  });

  it("downgrades a 'not found' seen only in search to 'not checked'; keeps a found item with an opened page", () => {
    const by = Object.fromEntries(output.constraints.map((c) => [c.item, c.status]));
    expect(by).toEqual({ heritage: "not found", flood: "not checked", trees: "found", contamination: "not checked" });
  });

  it("sales: drops unseen links and future dates, tags search-only, cuts adjustments over ±30%", () => {
    expect(output.sales.map((s) => s.address)).toEqual(["2/12 Banks St, Earlwood", "1/12 Banks St, Earlwood", "2/12 Banks Street Earlwood NSW 2206", "14 Wolli Creek Rd, Earlwood"]);
    expect(output.sales[0]).toMatchObject({ seenIn: "opened", soldDate: "2026-08-14", precision: "day", adjustmentPct: 2 });
    expect(output.sales[1]).toMatchObject({ seenIn: "search_only", soldDate: "2026-07-01", precision: "month" });
    expect(output.sales[3].adjustmentPct).toBe(0);
    expect(issues.join("\n")).toMatch(/5A Hill St.*wasn't a page the research saw/);
    expect(issues.join("\n")).toMatch(/9 Long Rd.*no valid sale date/);
    expect(issues.join("\n")).toMatch(/outside ±30%/);
  });

  it("keeps only sources the run saw", () => {
    expect(output.sources).toEqual([{ title: "Canterbury-Bankstown LEP 2023", url: "https://legislation.nsw.gov.au/view/html/inforce/current/epi-2023-0012" }]);
  });
});

describe("validateOutput refusals", () => {
  const legis = "https://legislation.nsw.gov.au/view/html/inforce/current/epi-2023-0012";
  const flood = "https://www.cbcity.nsw.gov.au/development/flooding";

  it("drops a planning value seen only in a search result, and says so in gaps", () => {
    const r = validateOutput({ controls: { maxHt: { value: 8.5, clause: "", sourceUrl: flood, placeholder: false } } }, seen, TODAY);
    expect(r.output.controls.maxHt).toBeUndefined();
    expect(r.issues[0]).toMatch(/only seen in a search result/);
    expect(r.output.gaps).toContain("Height: not confirmed from an opened source.");
  });

  it("drops placeholders, values out of range and bad zones", () => {
    const r = validateOutput(
      {
        controls: {
          maxFSR: { value: 50, clause: "", sourceUrl: legis, placeholder: false },
          minLot: { value: 600, clause: "", sourceUrl: legis, placeholder: true },
          zone: { value: "<script>", clause: "", sourceUrl: legis, placeholder: false },
          permissibility: { value: "Maybe", clause: "", sourceUrl: legis, placeholder: false },
        },
      },
      seen,
      TODAY,
    );
    expect(r.output.controls).toEqual({});
    expect(r.output.gaps).toContain("Minimum lot size: not confirmed by research.");
    expect(r.issues).toHaveLength(3);
  });

  it("survives a non-object answer", () => {
    const r = validateOutput("nope", seen, TODAY);
    expect(r.issues).toContain("The answer wasn't a JSON object.");
    expect(r.output.sales).toEqual([]);
  });

  it("cuts descriptions to 280 characters", () => {
    const r = validateOutput(
      { sales: [{ address: "1 A St, Earlwood", date: "2026-01-01", price: 1e6, description: "x".repeat(400), url: "https://www.domain.com.au/2-12-banks-street-earlwood-nsw-2206-2019876543" }] },
      seen,
      TODAY,
    );
    expect(r.output.sales[0].description).toHaveLength(280);
  });
});

describe("parseSaleDate", () => {
  it("reads days and months, refusing future, impossible and ancient dates", () => {
    expect(parseSaleDate("2026-04-07", TODAY)).toEqual({ date: "2026-04-07", precision: "day" });
    expect(parseSaleDate("2026-12", TODAY)).toEqual({ date: "2026-12-01", precision: "month" });
    expect(parseSaleDate("2026-12-10", TODAY)).toBeNull();
    expect(parseSaleDate("2026-02-30", TODAY)).toBeNull();
    expect(parseSaleDate("1999-12", TODAY)).toBeNull();
    expect(parseSaleDate("April 2026", TODAY)).toBeNull();
  });
});
