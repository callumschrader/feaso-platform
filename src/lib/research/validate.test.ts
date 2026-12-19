import { describe, expect, it } from "vitest";
import fixture from "./fixtures/earlwood.json" with { type: "json" };
import { answerText, extractJson, seenSources, urlKey, type ClaudeMessage } from "./transcript.ts";
import { matchesPortal, parseSaleDate, shapeProblems, validateOutput } from "./validate.ts";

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

  it("sales: drops unseen links, future dates and other products, opened pages first, cuts adjustments over ±30%", () => {
    expect(output.sales.map((s) => s.address)).toEqual(["2/12 Banks St, Earlwood", "2/12 Banks Street Earlwood NSW 2206", "1/12 Banks St, Earlwood"]);
    expect(output.sales[0]).toMatchObject({ seenIn: "opened", soldDate: "2026-08-14", precision: "day", adjustmentPct: 2, product: "duplex half", title: "Torrens", buildYear: 2025 });
    expect(output.sales[2]).toMatchObject({ seenIn: "search_only", soldDate: "2026-07-01", precision: "month", adjustmentPct: 0 });
    expect(issues.join("\n")).toMatch(/7\/20 Homer St.*dropped, a different product \(apartment\)/);
    expect(issues.join("\n")).toMatch(/5A Hill St.*wasn't a page the research saw/);
    expect(issues.join("\n")).toMatch(/9 Long Rd.*no valid sale date/);
    expect(issues.join("\n")).toMatch(/outside ±30%/);
  });

  it("keeps the established house as labelled context, never a comparable, and lists the shortfall", () => {
    expect(output.context).toEqual([expect.objectContaining({ address: "14 Wolli Creek Rd, Earlwood", buildYear: 1950, why: "established house, shows land value" })]);
    expect(output.gaps.join("\n")).toMatch(/Only 3 comparable sales of new or near-new product found \(aim: 5–8\)/);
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
      { sales: [{ address: "1 A St, Earlwood", date: "2026-01-01", price: 1e6, product: "townhouse", description: "x".repeat(400), url: "https://www.domain.com.au/2-12-banks-street-earlwood-nsw-2206-2019876543" }] },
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

describe("shapeProblems per call (part 4)", () => {
  it("a planning answer needs no sales; a sales answer needs no controls, and neither checks the other's keys", () => {
    const planning = { listing: null, controls: {}, lmr: {}, dcp: [], constraints: [], summary: "", gaps: [], sources: [], sales: ["junk"] };
    const sales = { sales: [], summary: "", gaps: [], sources: [], controls: { zone: "junk" } };
    expect(shapeProblems(planning, "planning")).toEqual([]);
    expect(shapeProblems(sales, "sales")).toEqual([]);
    expect(shapeProblems(sales, "planning")).toContain('"listing" is missing');
    expect(shapeProblems({ summary: "", gaps: [], sources: [] }, "sales")).toEqual(['"sales" is missing']);
  });
});

describe("shapeProblems", () => {
  it("accepts the fixture's answer and names what's wrong otherwise", () => {
    expect(shapeProblems(raw)).toEqual([]);
    expect(shapeProblems("x")).toEqual(["the answer isn't a JSON object"]);
    const bad = { ...raw, sales: {}, controls: { maxHt: 8.5 } } as Record<string, unknown>;
    delete bad.summary;
    expect(shapeProblems(bad)).toEqual(['"sales" should be array, not object', '"summary" is missing', "controls.maxHt should be {value, clause, sourceUrl, placeholder} or null"]);
  });
});

describe("comparables (5c-2.3)", () => {
  const url = "https://www.domain.com.au/2-12-banks-street-earlwood-nsw-2206-2019876543";
  const base = { address: "1 A St, Earlwood", date: "2026-01-01", price: 1.8e6, product: "semi-detached", url };
  const run = (s: Record<string, unknown>) => validateOutput({ sales: [{ ...base, ...s }] }, seen, TODAY);

  it("an older build or an established sale becomes context, with why", () => {
    expect(run({ buildYear: 2010 }).output.context[0].why).toBe("built 2010");
    expect(run({ newBuild: false }).output.context[0].why).toBe("established, not new");
    expect(run({ product: "house", newBuild: true }).output.context[0].why).toBe("an established house");
    expect(run({ product: undefined }).output.sales).toEqual([]);
    expect(run({ buildYear: 2022 }).output.sales).toHaveLength(1);
  });

  it("apartments and other products are dropped outright", () => {
    for (const product of ["apartment", "other"]) {
      const r = run({ product });
      expect([r.output.sales.length, r.output.context.length]).toEqual([0, 0]);
    }
  });
});

describe("planning values that match the Portal", () => {
  const portal = { zone: "R2 Low Density Residential", maxFSR: null, maxHt: 8.5, minSub: 460 };
  it("are kept as Matches Portal whatever their source, with no gap or dropped line", () => {
    const r = validateOutput({ controls: { zone: { value: "R2 Low Density Residential", clause: "", sourceUrl: "", placeholder: false }, maxHt: { value: 8.5, clause: "cl 4.3", sourceUrl: "https://example.com/x", placeholder: false }, minSub: { value: 450, clause: "", sourceUrl: "", placeholder: false } } }, seen, TODAY, portal);
    expect(r.output.controls.zone).toEqual({ value: "R2 Low Density Residential", clause: "", sourceUrl: "", matchesPortal: true });
    expect(r.output.controls.maxHt).toMatchObject({ value: 8.5, matchesPortal: true, sourceUrl: "" });
    expect(r.output.controls.minSub).toBeUndefined();
    expect(r.issues).toEqual(["Minimum subdivision lot size: dropped, its source wasn't a page the research opened."]);
    expect(r.output.gaps.filter((g) => /Zone|Height/.test(g))).toEqual([]);
  });
  it("matchesPortal compares zones by code", () => {
    expect(matchesPortal("zone", "R2", portal)).toBe(true);
    expect(matchesPortal("zone", "R3 Medium Density", portal)).toBe(false);
    expect(matchesPortal("maxFSR", 0.5, portal)).toBe(false);
    expect(matchesPortal("minLot", 460, portal)).toBe(false);
  });
});

describe("near misses (research improvements part 2)", () => {
  const url = "https://www.domain.com.au/37b-earlwood-avenue-earlwood-nsw-2206-2021111635";
  const seen = { opened: new Set([urlKey(url)!]), searched: new Set<string>() };
  const base = { address: "37B Earlwood Ave, Earlwood", date: "2026-09-25", price: 2_582_500, product: "duplex half", newBuild: true, buildYear: 2025, beds: 4, gfa: 160, url };
  const spec = { beds: 4, baths: 3, gfaEach: 154 };
  const run = (s: Record<string, unknown>, extra: Record<string, unknown> = {}) => validateOutput({ sales: [{ ...base, ...s }], ...extra }, seen, TODAY, undefined, spec);

  it("a comparable without a published price becomes a near miss, not dropped, and isn't an issue", () => {
    const r = run({ price: null, note: "Sold, price withheld" });
    expect(r.output.sales).toEqual([]);
    expect(r.output.nearMisses).toEqual([expect.objectContaining({ address: "37B Earlwood Ave, Earlwood", reason: "price not published", note: "Sold, price withheld", price: null, soldDate: "2026-09-25", seenIn: "opened", url })]);
    expect(r.issues).toEqual([]);
  });

  it("a missing (not null) price is still dropped", () => {
    const r = run({ price: undefined });
    expect(r.output.nearMisses).toEqual([]);
    expect(r.issues.join("\n")).toMatch(/price missing or out of range/);
  });

  it("±1 bedroom is a comparable; further out is a near miss; floor area is never a filter", () => {
    expect(run({ beds: 5 }).output.sales).toHaveLength(1);
    expect(run({ beds: 3 }).output.sales).toHaveLength(1);
    expect(run({ gfa: 400 }).output.sales).toHaveLength(1);
    const beds = run({ beds: 6 }).output;
    expect(beds.sales).toEqual([]);
    expect(beds.nearMisses[0]).toMatchObject({ reason: "bedrooms differ", note: "6 bedrooms against your 4", price: 2_582_500 });
  });

  it("with no product given, bedrooms don't filter", () => {
    expect(validateOutput({ sales: [{ ...base, beds: 7 }] }, seen, TODAY).output.sales).toHaveLength(1);
  });

  it("an older sale stays a sale (flagged on the Sales step), not a near miss", () => {
    expect(run({ date: "2024-10-01" }).output.sales).toHaveLength(1);
  });

  it("the researcher's own near misses need a seen link and a known reason; repeats are skipped", () => {
    const r = run({}, {
      nearMisses: [
        { address: "40 Earlwood Ave, Earlwood", reason: "outside distance", note: "1.7 km", url },
        { address: "41 Earlwood Ave, Earlwood", reason: "too pretty", url },
        { address: "42 Earlwood Ave, Earlwood", reason: "unclear type", url: "https://example.com/never-seen" },
        { address: "37B Earlwood Ave, Earlwood", reason: "unclear type", url },
      ],
    });
    expect(r.output.nearMisses.map((n) => [n.address, n.reason])).toEqual([["40 Earlwood Ave, Earlwood", "outside distance"]]);
    expect(r.issues.join("\n")).toMatch(/Near miss 2.*no known reason/);
    expect(r.issues.join("\n")).toMatch(/Near miss 3.*wasn't a page the research saw/);
  });

  it("keeps at most 15", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ address: `${i + 1} B St, Earlwood`, reason: "unclear type", url }));
    const r = validateOutput({ nearMisses: many }, seen, TODAY);
    expect(r.output.nearMisses).toHaveLength(15);
    expect(r.issues).toContain("Only the first 15 near misses were kept.");
  });

  it("older answers without near misses give an empty list", () => {
    expect(output.nearMisses).toEqual([]);
  });
});

describe("links must be about the address (owner, 19 Dec 2026)", () => {
  const list = "https://www.domain.com.au/sold-listings/earlwood-nsw-2206/duplex/";
  const own = "https://www.domain.com.au/44-bayview-avenue-earlwood-nsw-2206-2019836686";
  // As recorded: the list page was opened, with 37B Earlwood Avenue first and 44 Bayview Avenue further down.
  const seen = seenSources([
    {
      model: "m",
      stop_reason: null,
      usage: {},
      content: [
        { type: "web_search_tool_result", content: [{ type: "web_search_result", url: own, title: "Sold 44 Bayview Avenue, Earlwood NSW 2206 on 27 Mar 2025 | Domain" }] },
        {
          type: "web_fetch_tool_result",
          content: { type: "web_fetch_result", url: list, content: { title: "263 Duplexes Sold & Auction Results in Earlwood, NSW 2206", source: { type: "text", data: "37B Earlwood Avenue, Earlwood NSW 2206 ... 44 Bayview Avenue, Earlwood NSW 2206" } } },
        },
      ],
    },
  ]);
  const bayview = { address: "44 Bayview Avenue, Earlwood", date: "2025-03-27", price: 2_975_000, product: "duplex half", beds: 4 };

  it("the exact case: 44 Bayview as context, linked to Domain's duplex results page, loses the link and is flagged", () => {
    const r = validateOutput({ context: [{ ...bayview, why: "age not confirmed", url: list }] }, seen, TODAY);
    expect(r.output.context).toEqual([expect.objectContaining({ address: bayview.address, url: null, linkDropped: true })]);
    expect(r.issues).toContain("Context sale 1 (44 Bayview Avenue, Earlwood): link didn't match the address, link dropped.");
    expect(JSON.stringify(r.output.context)).not.toContain("sold-listings");
  });

  it("sales and near misses get the same check, and keep a link that's theirs", () => {
    const bad = validateOutput({ sales: [{ ...bayview, newBuild: true, url: list }], nearMisses: [{ address: "37B Earlwood Avenue, Earlwood", reason: "price not published", url: list }] }, seen, TODAY);
    expect(bad.output.sales[0]).toMatchObject({ url: null, linkDropped: true });
    expect(bad.output.nearMisses[0]).toMatchObject({ url: null, linkDropped: true });
    const good = validateOutput({ sales: [{ ...bayview, newBuild: true, url: own }] }, seen, TODAY);
    expect(good.output.sales[0].url).toBe(own);
    expect(good.output.sales[0].linkDropped).toBeUndefined();
    expect(good.output.linksChecked).toBe(true);
  });
});

describe("a rule pack covers the site (5c-2.8)", () => {
  it("drops every LEP value, even one equal to the Portal's, and says so; empty controls are no issue", () => {
    const url = "https://council.example/dcp";
    const seen = { opened: new Set([url]), searched: new Set<string>() };
    const raw = { controls: { maxHt: { value: 8.5, clause: "cl 4.3", sourceUrl: url, placeholder: false }, minLot: null }, dcp: [{ control: "Parking", value: "2 spaces", sourceUrl: url }] };
    const portal = { zone: null, maxFSR: null, maxHt: 8.5, minSub: null };
    const r = validateOutput(raw, seen, "2026-12-19", portal, null, true);
    expect(r.output.controls).toEqual({});
    expect(r.issues).toEqual(["Height: dropped, the rule pack and the Planning Portal set the LEP standards here."]);
    expect(r.output.dcp).toHaveLength(1);
    expect(validateOutput({ ...raw, controls: {} }, seen, "2026-12-19", portal, null, true).issues).toEqual([]);
    expect(validateOutput(raw, seen, "2026-12-19", portal).output.controls.maxHt).toMatchObject({ value: 8.5, matchesPortal: true });
  });
});
