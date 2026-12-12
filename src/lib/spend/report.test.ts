import { describe, expect, it } from "vitest";
import { CSV_HEADER, csvField, fyLabel, fyOf, fyOptions, fyRange, parseFy, REPORT_LABEL, reportCsv, reportFilename, siteLabel, statusLabel, sydneyDateTime, yearTotals, type ReportRow } from "./report";

const row = (o: Partial<ReportRow> = {}): ReportRow => ({
  id: "u1",
  createdAt: "2026-12-08T10:30:00Z",
  siteId: "s1",
  byUserId: "p1",
  models: ["claude-opus-5-5"],
  unpriced: [],
  kind: "research",
  status: "settled",
  notSettled: false,
  siteName: "Earlwood",
  siteDeleted: false,
  model: "claude-opus-5-5",
  inputTokens: 200000,
  outputTokens: 15000,
  cacheReadTokens: 50000,
  cacheWriteTokens: 0,
  searches: 18,
  fetches: 9,
  costUsd: 1.29,
  rate: 1.55,
  costAud: 1.9995,
  reservedAud: 12,
  by: "Callum",
  ...o,
});

describe("financial years (1 July to 30 June, Sydney)", () => {
  it("names and ranges", () => {
    expect(fyLabel(2026)).toBe("2026–27");
    expect(fyLabel(2099)).toBe("2099–00");
    expect(fyRange(2026)).toEqual({ from: "2026-06-30T14:00:00.000Z", to: "2027-06-30T14:00:00.000Z" });
  });

  it("puts a moment in the right year at the Sydney midnight boundary", () => {
    expect(fyOf(new Date("2026-06-30T13:59:59Z"))).toBe(2025); // 30 Jun 23:59 Sydney
    expect(fyOf(new Date("2026-06-30T14:00:00Z"))).toBe(2026); // 1 Jul 00:00 Sydney
    expect(fyOf(new Date("2027-01-15T00:00:00Z"))).toBe(2026);
  });

  it("offers FY 2026–27 onwards, newest first, and defaults to the current year", () => {
    const now = new Date("2028-08-01T00:00:00Z");
    expect(fyOptions(now)).toEqual([2028, 2027, 2026]);
    expect(fyOptions(new Date("2026-12-08T00:00:00Z"))).toEqual([2026]);
    expect(parseFy("2027", now)).toBe(2027);
    for (const bad of [undefined, "", "2025", "2029", "abc", "2027x", ["2026", "2027"]]) {
      expect(parseFy(bad, now)).toBe(Array.isArray(bad) ? 2026 : 2028);
    }
  });
});

describe("yearTotals", () => {
  it("twelve months July to June; settled US$ and A$; calls exclude released; reservations apart; other years ignored", () => {
    const t = yearTotals(
      [
        row(),
        row({ id: "u2", createdAt: "2026-12-20T01:00:00Z", costUsd: 0.5, costAud: 0.775 }),
        row({ id: "u3", status: "reserved", costUsd: null, costAud: null, rate: null }),
        row({ id: "u4", status: "released", costUsd: null, costAud: null, rate: null }),
        row({ id: "u5", createdAt: "2026-06-30T13:00:00Z" }), // 30 Jun Sydney: FY 2025–26
        row({ id: "u6", createdAt: "2027-06-30T13:59:00Z", costUsd: 2, costAud: 3.1 }), // 30 Jun 2027 23:59 Sydney: still FY 2026–27
      ],
      2026,
    );
    expect(t.months.map((m) => m.label)).toEqual([
      "Jul 2026",
      "Aug 2026",
      "Sep 2026",
      "Oct 2026",
      "Nov 2026",
      "Dec 2026",
      "Jan 2027",
      "Feb 2027",
      "Mar 2027",
      "Apr 2027",
      "May 2027",
      "Jun 2027",
    ]);
    expect(t.months[5]).toEqual({ month: "2026-12", label: "Dec 2026", calls: 3, usd: 1.79, aud: 2.7745, reservedAud: 12 });
    expect(t.months[11]).toMatchObject({ calls: 1, usd: 2, aud: 3.1 });
    expect(t.total).toEqual({ calls: 4, usd: 3.79, aud: 5.8745, reservedAud: 12 });
  });
});

describe("statusLabel", () => {
  it("names each state", () => {
    expect(statusLabel(row())).toBe("Settled");
    expect(statusLabel(row({ costAud: 13 }))).toBe("Settled, over the estimate");
    expect(statusLabel(row({ status: "released" }))).toBe("Released (no call made)");
    expect(statusLabel(row({ status: "reserved" }))).toBe("Running");
    expect(statusLabel(row({ status: "reserved", notSettled: true }))).toBe("Not settled");
  });
});

describe("CSV", () => {
  it("quotes commas, quotes and line breaks, and defuses formulas", () => {
    expect(csvField("plain")).toBe("plain");
    expect(csvField('Smith, "Lot 2"')).toBe('"Smith, ""Lot 2"""');
    expect(csvField("a\nb")).toBe('"a\nb"');
    expect(csvField("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvField("+61 2")).toBe("'+61 2");
    expect(csvField("@sum")).toBe("'@sum");
    expect(csvField(-1.5)).toBe("-1.5"); // numbers aren't touched
    expect(csvField(null)).toBe("");
    expect(csvField(Number.NaN)).toBe("");
  });

  it("Sydney date-time", () => {
    expect(sydneyDateTime("2026-12-08T10:30:00Z")).toBe("2026-12-08 21:30");
    expect(sydneyDateTime("2026-06-30T14:00:00Z")).toBe("2026-07-01 00:00");
  });

  it("label first, one row per call oldest first, then the monthly summary and total", () => {
    const csv = reportCsv(
      [
        row({ id: "late", createdAt: "2026-12-20T01:00:00Z", siteName: null, siteDeleted: true, by: null, kind: "paste_sales", model: "claude-sonnet-5-5" }),
        row(),
        row({ id: "res", status: "reserved", costUsd: null, costAud: null, rate: null, notSettled: true }),
      ],
      2026,
      "JAC Projects",
      new Date("2026-12-21T00:00:00Z"),
    );
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(REPORT_LABEL);
    expect(lines[1]).toBe('"JAC Projects, financial year 2026–27 (1 July 2026 to 30 June 2027, Sydney time). Generated 2026-12-21 11:00."');
    expect(lines[3]).toBe(CSV_HEADER.join(","));
    expect(lines[4]).toBe("2026-12-08 21:30,Research,Earlwood,claude-opus-5-5,200000,15000,50000,0,18,9,1.29,1.55,1.9995,Settled,Callum");
    expect(lines[5]).toBe("2026-12-08 21:30,Research,Earlwood,claude-opus-5-5,200000,15000,50000,0,18,9,,,,Not settled,Callum");
    expect(lines[6]).toBe("2026-12-20 12:00,Paste extraction,Deleted site,claude-sonnet-5-5,200000,15000,50000,0,18,9,1.29,1.55,1.9995,Settled,");
    expect(lines[8]).toBe("Monthly summary");
    expect(lines[9]).toBe("Month,Paid calls,US$ cost (settled),A$ cost (settled),\"A$ reserved, not settled\"");
    expect(lines[10]).toBe("Jul 2026,0,0,0,0");
    expect(lines[15]).toBe("Dec 2026,3,2.58,3.999,12");
    expect(lines[22]).toBe("Total 2026–27,3,2.58,3.999,12");
    expect(lines[23]).toBe("");
    expect(lines).toHaveLength(24);
  });

  it("filename", () => {
    expect(reportFilename(2026)).toBe("usage-report-FY2026-27.csv");
  });
});

describe("siteLabel (A1: the site's name is kept after it's deleted)", () => {
  it("shows the name, '[name] (deleted)', or 'Deleted site' when no name was kept", () => {
    expect(siteLabel({ siteName: "10 Cary St", siteDeleted: false })).toBe("10 Cary St");
    expect(siteLabel({ siteName: "10 Cary St", siteDeleted: true })).toBe("10 Cary St (deleted)");
    expect(siteLabel({ siteName: null, siteDeleted: true })).toBe("Deleted site");
    expect(siteLabel({ siteName: null, siteDeleted: false })).toBe("");
  });

  it("goes into the CSV", () => {
    const csv = reportCsv([row({ id: "d", siteName: "Old site", siteDeleted: true })], 2026, "JAC Projects", new Date("2026-12-12T00:00:00Z"));
    expect(csv).toContain(",Old site (deleted),");
  });
});
