import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { checkQuote, listOf, missingNumbers, numbersIn, pageTexts, squash, zoneTable } from "./text.ts";

const FILL = "This chapter applies to residential development in the made-up area. ";
const TEXTS = {
  1: `${FILL}The minimum lot size is 1,234m2\nfor a dual occu\ufffepancy on any land.`,
  2: `${FILL}Site area Rate\nUp to 111 sqm 22%\n112 to 333 sqm 33%`,
  3: "",
  4: `${FILL}The setback must be`,
  5: `at least 3.75 m from the street. ${FILL}`,
};
const sent = [1, 2, 3, 4, 5];

describe("a quote against the page", () => {
  it("is found whatever the line breaks, hyphens, thousands commas and unit signs", () => {
    expect(checkQuote("The minimum lot size is 1234 m² for a dual occupancy", 1, TEXTS, sent)).toEqual({ state: "found" });
  });
  it("can skip words, over the foot of a page too, but only in order", () => {
    expect(checkQuote("Up to 111 sqm … 22% | 33%", 2, TEXTS, sent).state).toBe("found");
    expect(checkQuote("The setback must be at least 3.75m", 4, TEXTS, sent).state).toBe("found");
    expect(checkQuote("33% … Up to 111 sqm", 2, TEXTS, sent).state).toBe("scattered");
  });
  it("on another page says which; a changed number is missing", () => {
    expect(checkQuote("112 to 333 sqm 33%", 1, TEXTS, sent)).toEqual({ state: "other_page", page: 2 });
    expect(checkQuote("112 to 334 sqm 33%", 2, TEXTS, sent).state).toBe("missing");
    expect(checkQuote("22%", 2, TEXTS, sent).state).toBe("missing");
  });
  it("on a scanned page can't be checked, and never passes", () => {
    expect(checkQuote("The levy is 1% of the cost", 3, TEXTS, sent).state).toBe("scanned");
  });
  it("a decimal isn't confused with the digits around it", () => {
    expect(squash("0.65:1")).toBe("0.65 1");
    expect(checkQuote("Up to 11 | 22%", 2, TEXTS, sent).state).not.toBe("found");
    expect(checkQuote("setback of 37.5 m from the street", 5, TEXTS, sent).state).not.toBe("found");
  });
});

describe("numbers", () => {
  it("leaves out the 2 in m², reads words and millimetres", () => {
    expect(numbersIn("300m2 and 450 m²")).toEqual([300, 450]);
    expect(missingNumbers([2], "at least 300 m²")).toEqual([2]);
    expect(missingNumbers([2, 0.9, 1200], "two spaces, 900mm wide, 1,200 m2")).toEqual([]);
    expect(missingNumbers([601], "up to 600")).toEqual([601]);
  });
});

describe("the Land Use Table", () => {
  const t = {
    1: "Zone R2 Low Density Residential\n1 Objectives of zone\n• To house people.\n2 Permitted without consent\nHome occupations\n3 Permitted with consent\nDual occupancies (attached); Dwelling houses; Semi\ufffe",
    2: "detached dwellings; Shops\nMade-up LEP Page 1 of 9\n4 Prohibited\nHostels; Any other development not specified in item 2 or 3\nZone R3 Medium Density Residential\n1 Objectives of zone\n• X\n2 Permitted without consent\nNil\n3 Permitted with consent\nDual occupancies\n4 Prohibited\nAny other development not specified in item 2 or 3",
  };
  const r2 = zoneTable("R2", t, [1, 2])!;
  it("reads one zone's lists, across pages", () => {
    expect(r2.rest).toBe("prohibited");
    expect(["Home occupations", "Dual occupancies (attached)", "Dwelling houses", "Shops", "Hostels"].map((x) => listOf(r2, x))).toEqual(["without consent", "with consent", "with consent", "with consent", "prohibited"]);
  });
  it("never takes one form of dual occupancy for both", () => {
    expect(listOf(r2, "Dual occupancies")).toBe("not listed");
    expect(listOf(r2, "Dual occupancies (detached)")).toBe("not listed");
  });
  it("is null when the zone isn't on the pages", () => {
    expect(zoneTable("R1", t, [1, 2])).toBeNull();
    expect(zoneTable("R2", { 1: "Zone R2 is mentioned only" }, [1])).toBeNull();
  });
});

it("reads each page's own text from a PDF", async () => {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  d.addPage([400, 400]).drawText("In the made-up area, the minimum frontage is 12.3 m", { x: 20, y: 300, size: 11, font });
  d.addPage([400, 400]);
  const out = await pageTexts(await d.save());
  expect(checkQuote("minimum frontage is 12.3m", 1, out, [1, 2]).state).toBe("found");
  expect(checkQuote("minimum frontage is 12.3m", 2, { 2: out[2] }, [2]).state).toBe("scanned");
});
