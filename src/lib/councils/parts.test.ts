import { describe, expect, it } from "vitest";
import { suggestPages, toReads } from "./parts.ts";

const pages = (o: Record<number, string>, count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, o[i + 1] ?? `Plain planning words that fill page ${i + 1} of this made-up document.`]));
const chosen = (s: ReturnType<typeof suggestPages>) => s.topics.map((t) => [t.label, t.pages]);

describe("an LEP", () => {
  const texts = pages({
    1: "Contents\nPart 1 Preliminary......3\nPart 2 Permitted or prohibited development......4\nLand Use Table......5\nZone R2 Low Density Residential......5\nPart 4 Principal development standards......9\nPart 6 Additional local provisions......15",
    3: "Part 1 Preliminary\n1.1 Name of Plan",
    4: "Part 2 Permitted or prohibited development\nPart 2 of the Madeup Act 1999 applies to land in Zone R2 Low Density Residential",
    5: "Zone RU1 Primary Production\n1 Objectives of zone\nZone R2 Low Density Residential\n1 Objectives of zone\n2 Permitted without consent",
    6: "Prohibited\nZone R3 Medium Density Residential\n1 Objectives of zone",
    8: "Part 3 Exempt and complying development",
    9: "Part 4 Principal development standards\n4.1 Minimum subdivision lot size",
    12: "Part 5 Miscellaneous provisions",
    14: "5.21 Flood planning",
    15: "Part 6 Additional local provisions\nPart 7 of another Act",
    19: "Part 7 Madeup Harbour land",
    21: "Schedule 1 Additional permitted uses",
  }, 25);
  it("chooses the zone's Land Use Table, Part 4 and the local provisions, not the contents page or a mention", () => {
    expect(chosen(suggestPages("lep", texts, "R2"))).toEqual([
      ["Land Use Table, Zone R2", [5, 6]],
      ["Part 4 Principal development standards", [9, 10, 11, 12]],
      ["Part 6 Additional local provisions", [15, 16, 17, 18, 19]],
      ["Clause 5.21 Flood planning", [14]],
    ]);
  });
  it("one Part heading that can't be read doesn't hide the ones after it", () => {
    const labels = suggestPages("lep", { ...texts, 3: "", 8: "" }, "R2").topics.map((t) => t.label);
    expect(labels).toEqual(expect.arrayContaining(["Part 4 Principal development standards", "Part 6 Additional local provisions"]));
  });
  it("puts them in one read, in page order", () => expect(suggestPages("lep", texts, "R2").parts.map((p) => p.pages)).toEqual([[5, 6, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19]]));
});

describe("a DCP", () => {
  it("chooses sections by topic, allowing for printed page numbers that differ from the file's", () => {
    const texts = pages({
      2: "Contents\n1. Introduction 1\n2. Dual occupancies and semi-detached\ndwellings 3\n3. Multi dwelling housing 6\n3.1. Private open space 7\n4. Car parking and access 9\n5. Landscaping and trees 11\n6. Signs 13\nMadeup DCP Page 2 of 16",
      5: "2. Dual occupancies and semi-detached dwellings",
      8: "3. Multi dwelling housing",
      11: "4. Car parking and access",
      13: "5. Landscaping and trees",
      15: "6. Signs",
    }, 16);
    expect(chosen(suggestPages("dcp", texts, "R2")).map((t) => t[1])).toEqual([[5, 6, 7, 8], [11, 12, 13], [13, 14, 15]]);
  });
  it("a chapter all on one topic is read whole, leaving out what isn't for new dwellings", () => {
    const texts = pages({ 1: "Madeup DCP\nC9 Low density\nresidential", 2: "Contents\n1. Site planning 3\n2. Alterations and additions to dwellings 5\n3. Setbacks 8\n4. Fences 10\n5. Solar access 12", 3: "1. Site planning", 5: "2. Alterations and additions to dwellings", 8: "3. Setbacks", 10: "4. Fences", 12: "5. Solar access" }, 13);
    expect(suggestPages("dcp", texts, "R2").topics[0].pages).toEqual([3, 4, 5, 8, 9, 10, 12, 13]);
  });
  it("with no contents list, goes by headings", () => expect(suggestPages("dcp", pages({ 4: "Car parking rates\nEach dwelling needs a space." }, 9), "R2").topics.map((t) => t.pages)).toEqual([[4, 5]]));
});

it("a scanned document suggests nothing it can't see, and lists its scanned pages", () => {
  expect(suggestPages("dcp", { 1: "", 2: " " }, "R2")).toEqual({ topics: [], parts: [], scanned: [1, 2] });
  expect(suggestPages("contributions", { 1: "", 2: "" }, "R2").parts[0].pages).toEqual([1, 2]);
});

describe("splitting into reads", () => {
  const topic = (label: string, from: number, n: number) => ({ label, pages: Array.from({ length: n }, (_, i) => from + i) });
  it("never more than 40 pages, never the same page twice, and a topic that fits isn't cut", () => {
    const r = toReads([topic("B", 31, 30), topic("A", 1, 31)]);
    expect(r.map((x) => [x.pages[0], x.pages.at(-1), x.pages.length])).toEqual([[1, 31, 31], [32, 60, 29]]);
  });
  it("a long topic is cut into even parts", () => expect(toReads([topic("A", 1, 50)]).map((x) => [x.topics[0], x.pages.length])).toEqual([["A (part 1 of 2)", 25], ["A (part 2 of 2)", 25]]));
});

it("a chapter of named places: only its pages about these dwellings (D5c)", () => {
  const texts: Record<number, string> = { 1: "Madeup DCP", 2: "Contents\n1 Introduction 3\n2 Dual occupancy 4\n3 Commercial premises 6\n4 Specific Places 7\n5 Schedules 10", 3: "1 Introduction", 4: "2 Dual occupancy", 5: "x", 6: "3 Commercial premises", 7: "4 Specific Places", 8: "Hilltop: a dual occupancy must be set back.", 9: "Shops in the village.", 10: "5 Schedules" };
  expect(suggestPages("dcp", texts, "R2").topics.at(-1)).toEqual({ label: "Controls for local areas", pages: [8] });
});
it("a long contributions plan: its rates, the land it's for, and the page that's only a map (D5c)", () => {
  const texts: Record<number, string> = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i + 1, "Works and schedules in words. ".repeat(12)]));
  Object.assign(texts, { 8: "This plan applies to all land in Port Madeup.", 20: "A levy of 1% of the cost of the work applies. ".repeat(4), 55: "" });
  expect(suggestPages("contributions", texts, "R2").topics.map((t) => t.pages)).toEqual([[20], [8, 55]]);
});
