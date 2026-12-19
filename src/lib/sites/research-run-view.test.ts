import { describe, expect, it } from "vitest";
import { readResearchRun } from "./research-run-view";
import type { ResearchRunRow, SaleRow } from "./types";

const row = (over: Partial<ResearchRunRow> = {}): ResearchRunRow => ({
  id: "run-1",
  status: "partial",
  started_at: "2026-12-09T08:00:00Z",
  finished_at: "2026-12-09T08:03:00Z",
  error: null,
  steps: { planning: { status: "done", reused: true }, claude: { status: "done" }, sales: { status: "done", added: 2 } },
  step_claude: {
    schema: 2,
    date: "2026-12-09",
    fallbackModel: null,
    issues: ["Sale 3: dropped"],
    output: {
      summary: "Para one.\n\nPara two.",
      listing: { status: "sold", priceGuide: "$2.2m", salePrice: 2310000, saleDate: "2026-03-14", description: "Brick house.", sourceUrls: ["https://www.realestate.com.au/x", "javascript:alert(1)"] },
      controls: { zone: { value: "R2 Low Density Residential", clause: "map", sourceUrl: "https://legislation.nsw.gov.au/a", matchesPortal: true }, maxFSR: { value: 0.5, clause: "cl 4.4", sourceUrl: "ftp://x" } },
      context: [{ address: "14 Wolli Creek Rd, Earlwood", soldDate: "2024-06-01", price: 1500000, buildYear: 1950, why: "established house", description: "Older.", url: "javascript:alert(1)" }, { address: "no price" }],
      lmr: { likelyInside: false, confidence: "medium", note: "1.4 km from shops." },
      dcp: [{ control: "Frontage", value: "15 m", sourceUrl: "https://council/x" }],
      constraints: [{ item: "trees", status: "found", note: "Street tree.", sourceUrl: "https://council/t" }, { item: "bogus", status: "found" }],
      gaps: ["Survey the frontage."],
      sources: [{ title: "LEP", url: "https://legislation.nsw.gov.au/a" }, { title: "Bad", url: "data:x" }],
    },
  },
  step_sales: { added: 2, skipped: [{ address: "x", why: "repeat" }] },
  proposals: [
    { field: "maxHt", label: "Height", value: 9, display: "9 m", source: "s", sourceUrl: null, outcome: "pending", hold: true },
    { field: "minLot", label: "Min lot", value: 600, display: "600 m²", source: "s", sourceUrl: null, outcome: "filled" },
  ],
  updated_at: "2026-12-09T08:03:00Z",
  ...over,
});

describe("readResearchRun", () => {
  it("reads the searches, the pages it couldn't open and the sales placed (part 1)", () => {
    const v = readResearchRun(
      row({
        step_claude: {
          output: {},
          queries: ["sold Earlwood duplex December 2026", 7, ""],
          failedFetches: [{ url: "https://adrianwilliam.com.au/3307/37a", error: "url_not_accessible" }, { url: "javascript:x", error: "url_not_accessible" }, { url: "https://x.com/a", error: "new_code" }],
        },
        step_sales: { added: 1, located: { placed: 1, of: 3, misses: [{ address: "2 B St", why: "timeout" }, { address: "3 C St", why: "bogus" }], approx: [{ address: "37B Earlwood Ave", why: "parent lot" }] } },
      }),
    )!;
    expect(v.queries).toEqual(["sold Earlwood duplex December 2026"]);
    expect(v.failedFetches).toEqual([
      { url: "https://adrianwilliam.com.au/3307/37a", error: "the site refused or didn't answer" },
      { url: "https://x.com/a", error: "couldn't be opened" },
    ]);
    expect(v.placement).toEqual({ placed: 1, of: 3, misses: [{ address: "2 B St", why: "timeout" }], approx: [{ address: "37B Earlwood Ave", why: "parent lot" }] });
  });

  it("tries at sites it never opens are listed as skipped, apart from pages it couldn't open (5c-2.8)", () => {
    const v = readResearchRun(row({ step_claude: { output: {}, pack: "CB-Area2", failedFetches: [{ url: "https://legislation.nsw.gov.au/a", error: "skipped" }, { url: "https://x.com/a", error: "url_not_accessible" }, { url: "javascript:x", error: "skipped" }] } }))!;
    expect(v.skippedFetches).toEqual(["https://legislation.nsw.gov.au/a"]);
    expect(v.failedFetches.map((f) => f.url)).toEqual(["https://x.com/a"]);
    expect(v.pack).toBe("CB-Area2");
    expect(readResearchRun(row())!).toMatchObject({ skippedFetches: [], pack: null });
  });

  it("older runs have no searches, failed pages or placement", () => {
    const v = readResearchRun(row())!;
    expect(v).toMatchObject({ queries: [], failedFetches: [], placement: null });
  });

  it("reads the stored run for the panel, keeping only http(s) links", () => {
    const v = readResearchRun(row())!;
    expect(v.status).toBe("partial");
    expect(v.steps.planning).toMatchObject({ status: "done", reused: true });
    expect(v.listing).toMatchObject({ priceGuide: "$2.2m", salePrice: 2310000, links: ["https://www.realestate.com.au/x"] });
    expect(v.values).toEqual([
      { label: "Zone", value: "R2 Low Density Residential", clause: "map", url: "https://legislation.nsw.gov.au/a", matchesPortal: true },
      { label: "FSR", value: "0.5:1", clause: "cl 4.4", url: null, matchesPortal: false },
    ]);
    expect(v.context).toEqual([{ address: "14 Wolli Creek Rd, Earlwood", date: "2024-06-01", price: 1500000, buildYear: 1950, why: "established house", description: "Older.", url: null, linkDropped: false }]);
    expect(v.lmr).toBe("Likely outside a low and mid-rise housing area (medium confidence). 1.4 km from shops.");
    expect(v.constraints).toEqual([{ item: "Significant trees / tree controls", status: "found", note: "Street tree.", url: "https://council/t" }]);
    expect(v.sources).toEqual([{ title: "LEP", url: "https://legislation.nsw.gov.au/a" }]);
    expect(v.salesAdded).toBe(2);
    expect(v.salesSkipped).toBe(1);
    expect(v.pending.map((p) => p.field)).toEqual(["maxHt"]);
    expect(v.filled.map((p) => p.field)).toEqual(["minLot"]);
    expect(v.issues).toEqual(["Sale 3: dropped"]);
  });

  it("a running run with nothing stored yet", () => {
    const v = readResearchRun(row({ status: "running", finished_at: null, step_claude: null, step_sales: null, proposals: [], steps: { planning: { status: "running" } } }))!;
    expect(v.status).toBe("running");
    expect(v.steps.claude.status).toBe("waiting");
    expect(v.summary).toBe("");
    expect(v.listing).toBeNull();
  });

  it("null in, null out; unknown status reads as failed", () => {
    expect(readResearchRun(null)).toBeNull();
    expect(readResearchRun(row({ status: "weird" }))!.status).toBe("failed");
  });
});

describe("readResearchRun near misses (part 2)", () => {
  it("lists the run's near misses; older runs have none", () => {
    const row = { id: "r", status: "ok", started_at: null, finished_at: null, error: null, steps: {}, step_sales: {}, proposals: [], updated_at: "", step_claude: { output: { nearMisses: [{ address: "37B Earlwood Ave", reason: "price not published", url: "https://a.example/1" }] } } };
    expect(readResearchRun(row)!.nearMisses).toEqual([expect.objectContaining({ address: "37B Earlwood Ave", reason: "price not published" })]);
    expect(readResearchRun({ ...row, step_claude: {} })!.nearMisses).toEqual([]);
  });
});

describe("against the sales on file (owner, 19 Dec 2026)", () => {
  const LIST = "https://www.domain.com.au/sold-listings/earlwood-nsw-2206/duplex/";
  // Run 8ae78d26 (prompt 5c-2.3) as stored: links not checked when it ran.
  const bayview = { address: "44 Bayview Avenue, Earlwood", soldDate: "2025-03-27", precision: "day", price: 2975000, buildYear: null, why: "build year not confirmed", description: "", url: LIST };
  const elsie = { ...bayview, address: "12 Elsie Street, Earlwood", soldDate: "2025-03-25", price: 1580000 };
  const nearMisses = [{ address: "37B Earlwood Avenue, Earlwood", reason: "price not published", url: LIST }, { address: "14A Ann Street, Earlwood", reason: "price not published", url: "https://www.domain.com.au/14a-ann-street-earlwood-nsw-2206-2021223243" }];
  const run = (seen: unknown[] = []) => row({ step_claude: { seen, output: { context: [bayview, elsie], nearMisses } } as never });
  const onFile = (over: Partial<SaleRow>): SaleRow => ({ id: "s1", address: "x", sold_date: null, price: null, source: "claude", updated_at: "", ...over }) as SaleRow;

  it("older runs: a context sale's results-page link is never shown, and says why", () => {
    const v = readResearchRun(run())!;
    expect(v.context.map((c) => [c.address, c.url, c.linkDropped])).toEqual([["44 Bayview Avenue, Earlwood", null, true], ["12 Elsie Street, Earlwood", null, true]]);
    expect(v.nearMisses.map((n) => [n.url, n.linkDropped])).toEqual([[null, true], [nearMisses[1].url, false]]);
  });

  it("older runs: a stored page title naming the address keeps the link", () => {
    const url = "https://agency.example/listing/1";
    const r = row({ step_claude: { seen: [{ url, title: "Sold: 12 Elsie St, Earlwood", how: "search" }], output: { context: [{ ...elsie, url }] } } as never });
    expect(readResearchRun(r)!.context[0]).toMatchObject({ url, linkDropped: false });
  });

  it("44 Bayview is on file (kept apart from 44A by a keep-both decision): not listed again as context; 12 Elsie is", () => {
    const sales = [
      onFile({ id: "a", address: "44A Bayview Ave, Earlwood – luxury duplex", sold_date: "2025-04-01", price: 3000000, source: "manual", distinct_from: ["b"] }),
      onFile({ id: "b", address: "44 Bayview Avenue, Earlwood", address_key: "44 BAYVIEW AVENUE EARLWOOD", sold_date: "2025-03-27", price: 2975000, distinct_from: ["a"] }),
    ];
    expect(readResearchRun(run(), sales)!.context.map((c) => c.address)).toEqual(["12 Elsie Street, Earlwood"]);
    // Only 44A on file: 44 is a different dwelling, so it stays.
    expect(readResearchRun(run(), [sales[0]])!.context).toHaveLength(2);
    // An old sale of the same house, at another price and year, isn't this sale.
    expect(readResearchRun(run(), [onFile({ address: "44 Bayview Avenue, Earlwood", sold_date: "2018-05-01", price: 1400000 })])!.context).toHaveLength(2);
  });

  it("a near miss on file links to its sale: added from this run, or already there", () => {
    const sales = [onFile({ id: "n1", address: "37B Earlwood Avenue, Earlwood", run_id: "run-1" }), onFile({ id: "n2", address: "14A Ann St, Earlwood", run_id: null })];
    expect(readResearchRun(run(), sales)!.nearMisses.map((n) => n.sale)).toEqual([{ saleId: "n1", added: true }, { saleId: "n2", added: false }]);
    expect(readResearchRun(run())!.nearMisses.map((n) => n.sale)).toEqual([null, null]);
  });
});
