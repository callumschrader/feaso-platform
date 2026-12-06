import { describe, expect, it } from "vitest";
import { readResearch } from "./research";
import type { ResearchRow } from "./types";

const row = (step_claude: ResearchRow["step_claude"], finished_at: string | null = "2026-11-28T03:00:00Z"): ResearchRow => ({
  id: "r1",
  status: "ok",
  started_at: null,
  finished_at,
  step_claude,
});

describe("readResearch", () => {
  it("reads the stored findings and sources", () => {
    const r = readResearch(
      row({
        date: "2026-11-28",
        summary: " Dual occupancy permitted. ",
        planning: "LEP cl 4.1A",
        sales: "Three recent sales",
        gaps: "Flood map",
        sources: [
          { title: "NSW legislation", url: "https://legislation.nsw.gov.au" },
          { title: "Bad link", url: "javascript:alert(1)" },
          { title: "", url: "" },
          "junk",
        ],
      }),
    );
    expect(r).toEqual({
      date: "2026-11-28",
      summary: "Dual occupancy permitted.",
      planning: "LEP cl 4.1A",
      sales: "Three recent sales",
      gaps: "Flood map",
      sources: [
        { title: "NSW legislation", url: "https://legislation.nsw.gov.au/" },
        { title: "Bad link", url: null },
      ],
    });
  });

  it("falls back to the finish date", () => {
    expect(readResearch(row({ summary: "x" }))!.date).toBe("2026-11-28");
    expect(readResearch(row({ summary: "x" }, null))!.date).toBeNull();
  });

  it("returns null when there's nothing to show", () => {
    expect(readResearch(null)).toBeNull();
    expect(readResearch(row(null))).toBeNull();
    expect(readResearch(row([]))).toBeNull();
    expect(readResearch(row({ summary: "", sources: [] }))).toBeNull();
  });
});
