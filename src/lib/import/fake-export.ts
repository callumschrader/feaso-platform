/** Test helper only: imported by unit and staging tests, never by the app. */

/** An invented site in the current tool's export format. Not real data. */
export function fakeExport(overrides: Record<string, unknown> = {}) {
  return {
    id: "fake000000001",
    name: " 1 Example Street ",
    mode: "full",
    status: "researched",
    updated: 1796000000000,
    zone: "R2 Low Density",
    permit: "Permitted",
    pathway: "Development application (DA)",
    scenario: "Sell both",
    checks: {
      "Flood planning area": { s: "Clear / complies", n: "" },
      "Heritage item or conservation area": { s: "Clear / complies", n: "Not checked yet." },
      "Front, side and rear setbacks": { s: "", n: "" },
    },
    product: { type: "Attached side-by-side", title: "Torrens", quality: "Premium", beds: "4" },
    research: {
      date: "29 Nov 2026",
      gaps: "g",
      planning: "p",
      sales: "s",
      summary: "sum",
      sources: [{ title: "Example", url: "https://example.com/a" }],
    },
    lender: null,
    comps: [
      { a: "2 Sample Rd", adj: 0, b: 4, d: "2025-07", g: 0, l: 0, p: 2_000_000 },
      { a: "3 Sample Rd", adj: -5, b: 3, d: "2026-01", g: 210, l: 300, p: 1_900_000 },
    ],
    address: "1 Example Street, Exampleville NSW 2000",
    council: "Example LEP 2020 / DCP 2021",
    siteArea: 650,
    frontage: 15.5,
    lotDP: "",
    minLot: 600,
    minFront: 15,
    maxFSR: 0.5,
    maxHt: 8.5,
    minSub: 300,
    gfaEach: 150,
    purchase: 2_000_000,
    priceOverride: 0,
    cont: 7.5,
    ...overrides,
  };
}

