import { describe, expect, it } from "vitest";
import { CERTIFICATE_ANSWER, CONTRACT_ANSWER } from "./test-documents.ts";
import { documentShapeProblems, lotKeys, propertyMatch, quoted, stripPersonal, validateDocument } from "./validate.ts";

const pages = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const contract = (over: Partial<Record<keyof typeof CONTRACT_ANSWER, unknown>>) => validateDocument({ ...CONTRACT_ANSWER, ...over }, pages(8));

describe("a good answer", () => {
  it("keeps the certificate's values and findings, each with its page", () => {
    const { output, issues } = validateDocument(CERTIFICATE_ANSWER, pages(6));
    expect(issues).toEqual([]);
    expect(output.values.map((v) => [v.key, v.value, v.part, v.page])).toEqual([["zone", "R2 Low Density Residential", "s10.7", 2], ["lep", "Canterbury-Bankstown Local Environmental Plan 2023", "s10.7", 2], ["dualOccupancy", "Permitted", "s10.7", 2]]);
    expect(output.findings).toHaveLength(5);
  });
  it("converts old units in code and shows what the plan said", () => {
    const { output } = contract({});
    expect(output.values[0]).toMatchObject({ key: "siteArea", value: 607, display: "607 m² (from 24 perch)", part: "deposited_plan" });
    expect(output.values[1]).toMatchObject({ key: "frontage", value: 15.24, part: "deposited_plan" });
  });
  it("gives page numbers of the uploaded file when only some pages were read", () => {
    const { output } = validateDocument(CONTRACT_ANSWER, [1, 2, 3, 40, 41, 42, 43, 60]);
    expect(output.values[0].page).toBe(41);
    expect(output.parts.at(-1)).toMatchObject({ type: "sewer_diagram", from: 60, to: 60 });
  });
});

describe("what's dropped, and listed", () => {
  it("a value from a document that can't give it: no area from a sewer diagram or a contract page, no zone from a contract", () => {
    for (const page of [8, 1]) {
      const r = contract({ values: [{ ...CONTRACT_ANSWER.values[0], page }] });
      expect(r.output.values).toEqual([]);
      expect(r.issues[0]).toMatch(/Site area: left out, not on a page/);
    }
    expect(contract({ values: [{ ...CERTIFICATE_ANSWER.values[0], page: 1 }] }).output.values).toEqual([]);
  });
  it("no quote, a page that isn't there, or a figure the quote doesn't show", () => {
    const v = CONTRACT_ANSWER.values[0];
    for (const bad of [{ ...v, quote: "" }, { ...v, page: 9 }, { ...v, page: 0 }, { ...v, quote: "Area as shown" }, { ...v, quote: "Area 240 perches" }]) expect(contract({ values: [bad] }).output.values).toEqual([]);
  });
  it("the wrong unit, an unknown unit or an impossible size", () => {
    const v = CONTRACT_ANSWER.values[0];
    for (const measures of [[{ value: 24, unit: "ft" }], [{ value: 24, unit: "chains" }], [], [{ value: 24, unit: "m2" }]]) expect(contract({ values: [{ ...v, measures }] }).output.values).toEqual([]);
  });
  it("a finding with no clear answer", () => {
    expect(contract({ findings: [{ ...CONTRACT_ANSWER.findings[0], status: "unknown" }] }).output.findings).toEqual([]);
  });
  it("two different figures: the survey's is shown, and the clash is listed", () => {
    const parts = [...CONTRACT_ANSWER.parts.slice(0, 4), { type: "survey", from: 8, to: 8, date: null }];
    const r = contract({ parts, values: [CONTRACT_ANSWER.values[0], { key: "siteArea", measures: [{ value: 612.5, unit: "m2" }], page: 8, quote: "Area 612.5m²" }], findings: [] });
    expect(r.output.values).toMatchObject([{ value: 612.5, part: "survey" }]);
    expect(r.issues[0]).toMatch(/gives both 607 m².*612.5 m² is shown/);
  });
  it("pages it couldn't read are listed", () => {
    expect(contract({ unreadable: [5] }).issues).toEqual(["Couldn't read page 5."]);
  });
  it("an answer without its lists can't be used", () => {
    expect(documentShapeProblems(CERTIFICATE_ANSWER)).toEqual([]);
    expect(documentShapeProblems({ parts: [] })).toHaveLength(4);
    expect(documentShapeProblems("x")).toHaveLength(1);
  });
});

describe("personal details", () => {
  it("takes out emails, phones, ABNs, titled names and prices", () => {
    const t = stripPersonal("Call Mrs Jane Citizen on 0412 345 678 or (02) 9555 1234, jane@example.com.au, ABN 12 345 678 901, price $1,850,000", 400);
    expect(t).not.toMatch(/Jane|Citizen|0412|9555|example|345|1,850/);
  });
  it("leaves planning text alone", () => {
    for (const s of ["Easement to drain water 1.5 wide (DP 1034567)", "Canterbury-Bankstown LEP 2023 cl 4.1A", "Area 24 perches"]) expect(stripPersonal(s, 400)).toBe(s);
  });
});

describe("figures in quotes", () => {
  it("reads thousands separators and old fractions", () => {
    expect(quoted(1208, "Area 1,208m2")).toBe(true);
    expect(quoted(24.5, "24½ perches")).toBe(true);
    expect(quoted(607, "607.10 m²")).toBe(false);
  });
});

describe("the right property", () => {
  it("reads lots however they're written", () => {
    expect(lotKeys("Lot 12 DP 34567")).toEqual(["12/34567"]);
    expect(lotKeys("12//DP34567")).toEqual(["12/34567"]);
    expect(lotKeys("12/34567")).toEqual(["12/34567"]);
    expect(lotKeys("Lot 12 in Deposited Plan 34567")).toEqual(["12/34567"]);
    expect(lotKeys("Lots 1 and 2 DP 999")).toEqual(["1/999", "2/999"]);
    expect(lotKeys("43 Prince Edward Ave")).toEqual([]);
  });
  it("the Lot/DP decides, then the address; nothing to compare is never a match", () => {
    const site = { lot_dp: "Lot 12 DP 34567", address: "43 Prince Edward Ave, Earlwood" };
    const p = (lotDp: string | null, address: string | null) => [{ lotDp, address, page: 1 }];
    expect(propertyMatch(p("12/34567", "99 Other St"), site)).toBe("match");
    expect(propertyMatch(p("13/34567", "43 Prince Edward Avenue"), site)).toBe("mismatch");
    expect(propertyMatch(p(null, "43 PRINCE EDWARD AVENUE EARLWOOD"), site)).toBe("match");
    expect(propertyMatch(p(null, "45 Prince Edward Avenue"), site)).toBe("mismatch");
    expect(propertyMatch([], site)).toBe("unknown");
    expect(propertyMatch(p("12/34567", null), { lot_dp: null, address: null })).toBe("unknown");
  });
});
