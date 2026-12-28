import { describe, expect, it } from "vitest";
import { identify, samePlan, tidyName } from "./identify.ts";

const what = (cover: string, name = "scan0001.pdf", more: Record<number, string> = {}) => identify({ 1: cover, ...more }, name);

describe("what a document is, from its own cover", () => {
  it.each([
    ["Madeup Local Environmental Plan 2020\nCurrent version for 1 May 2026 to date", "lep", "Madeup Local Environmental Plan 2020", "Current version for 1 May 2026"],
    ["1300 000 000\nSTRATEGIC PLANNING\nMadeup \nDevelopment \nControl Plan\nB7 Transport, \ntraffic and \nparking \nD01234567\n27 July 2026", "dcp", "Madeup Development Control Plan B7 Transport, traffic and parking", "27 July 2026"],
    ["Former City of Port Madeup\nS7.11 Development Contributions Plan 2016\nAmendment 1", "contributions", "Former City of Port Madeup S7.11 Development Contributions Plan 2016 Amendment 1", null],
    ["Madeup Section 94 Contributions Plan 2004 \n(Incorporating Amendments 1-5) \nEffected 1 June 2004 \nLast amended 4 November 2010", "contributions", "Madeup Section 94 Contributions Plan 2004", "Last amended 4 November 2010"],
    ["Madeup Technical Specification\nTraffic, Parking and Access\n1\nMadeup\nTechnical Specification\nTraffic, Parking and Access\nEffective 10 April 2023\nAdopted 22 March 2023", "spec", "Madeup Technical Specification Traffic, Parking and Access", "Effective 10 April 2023"],
  ])("%#", (cover, type, title, version) => expect(what(cover)).toMatchObject({ type, title, version, from: "text" }));
  it("a scanned cover goes by the file's name, and says so", () => {
    expect(what("", "s7.12-Development-Contributions-Plan-2024-FINAL_31-July-2024-Website.pdf")).toMatchObject({ type: "contributions", title: "s7.12 Development Contributions Plan 2024", version: "31 July 2024", from: "name", by: null });
    expect(what("", "scan0001.pdf")).toMatchObject({ type: "dcp", title: "scan0001", from: "name" });
  });
  it("a document named on a later page doesn't decide it, and a plan's land is found on any page", () => {
    const r = what("Madeup Development Control Plan 2022", "x.pdf", { 2: "This plan sits under the Madeup Local Environmental Plan 2020." });
    expect(r).toMatchObject({ type: "dcp", land: null });
    expect(what("Madeup Contributions Plan 2016", "x.pdf", { 2: "", 3: "2.4 Area. This plan applies to all land in the City of Port Madeup (Figure 1). More." }).land).toEqual({ page: 3, text: "This plan applies to all land in the City of Port Madeup (Figure 1)" });
  });
  it("a chapter for a former council only is noticed on its cover", () => expect(what("Madeup Development Control Plan 2023\nChapter 5\n5.2\nFormer Oldtown LGA").place).toEqual({ page: 1, text: "Former Oldtown LGA" }));
  it("tidies a downloaded file's name", () => expect(tidyName("Low-Density_Housing%20Part (1).pdf")).toBe("Low Density Housing Part"));
});

it("one plan under two names is one plan; another year, section or place isn't", () => {
  expect(samePlan("Former City of Port Madeup S7.11 Development Contributions Plan 2016 Amendment 1", "Port Madeup s7.11 Contributions Plan 2016")).toBe(true);
  expect(samePlan("Port Madeup Section 94A Development Contributions Plan 2016", "Port Madeup s7.11 Contributions Plan 2016")).toBe(false);
  expect(samePlan("Madeup Section 94 Contributions Plan 2004", "Hill and Dale Local Infrastructure Contributions Plan 2020")).toBe(false);
  expect(samePlan("s7.12 Development Contributions Plan 2024", "Madeup s7.12 Development Contributions Plan 2024")).toBe(true);
});
