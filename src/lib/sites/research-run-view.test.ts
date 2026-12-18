import { describe, expect, it } from "vitest";
import { readResearchRun } from "./research-run-view";
import type { ResearchRunRow } from "./types";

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
    expect(v.context).toEqual([{ address: "14 Wolli Creek Rd, Earlwood", date: "2024-06-01", price: 1500000, buildYear: 1950, why: "established house", description: "Older.", url: null }]);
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
