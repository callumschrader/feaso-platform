import { describe, expect, it } from "vitest";
import type { ClaudeRequest } from "../research/call.ts";
import { answerMessage } from "../research/test-claude.ts";
import type { ClaudeMessage } from "../research/transcript.ts";
import { documentRequest, readDocument } from "./call.ts";
import { APPRAISAL_PROMPT, isMoneyKind, MONEY_PROMPT, MONEY_PROMPT_VERSION, moneyShapeProblems, stripContacts, validateMoney } from "./money.ts";
import { DOCUMENT_PROMPT, DOCUMENT_PROMPT_VERSION } from "./prompt.ts";
import { APPRAISAL_ANSWER, CERTIFICATE_ANSWER, QUOTE_ANSWER, REPORT_ANSWER, TERMS_ANSWER } from "./test-documents.ts";

const replay = (...list: ClaudeMessage[]) => {
  const requests: ClaudeRequest[] = [];
  return { requests, send: async (r: ClaudeRequest) => (requests.push(structuredClone(r)), list.shift() ?? Promise.reject(new Error("no more answers"))) };
};
const PRIVATE = /Testperson|0400 111 222|jt@example|12 345 678 901|DL12345|Jane Officer|9999 8888|Sam Broker|broker\.example|0411 222 333|Alex Surveyor/;

describe("the request (C2a)", () => {
  it("money kinds get their own prompt; the certificate's is unchanged", () => {
    expect(isMoneyKind("quote") && isMoneyKind("term_sheet") && isMoneyKind("report")).toBe(true);
    expect(isMoneyKind("certificate")).toBe(false);
    const q = documentRequest("quote", "application/pdf", "AAAA", 2);
    const c = documentRequest("certificate", "application/pdf", "AAAA", 2);
    expect(JSON.stringify(q.system)).toContain(JSON.stringify(MONEY_PROMPT).slice(1, -1));
    expect(JSON.stringify(c.system)).toContain(JSON.stringify(DOCUMENT_PROMPT).slice(1, -1));
    expect(JSON.stringify(c.system)).not.toContain(JSON.stringify(MONEY_PROMPT).slice(1, 80));
    expect(DOCUMENT_PROMPT_VERSION).not.toBe(MONEY_PROMPT_VERSION);
    expect(MONEY_PROMPT).toMatch(/never write a person.s name, a phone number, an email/);
  });
  it("checks a money answer against the money format, and a certificate against its own", async () => {
    const q = await readDocument(replay(answerMessage(QUOTE_ANSWER)).send, documentRequest("quote", "application/pdf", "AAAA", 2));
    expect(q).toMatchObject({ error: null, repair: "none" });
    const bad = replay(answerMessage(CERTIFICATE_ANSWER), answerMessage(TERMS_ANSWER));
    const t = await readDocument(bad.send, documentRequest("term_sheet", "application/pdf", "AAAA", 2));
    expect(t).toMatchObject({ error: null, repair: "ok" });
    expect(moneyShapeProblems(CERTIFICATE_ANSWER).length).toBeGreaterThan(0);
  });
});

describe("an appraisal (D2)", () => {
  it("has its own prompt, and is checked against the money format", async () => {
    const r = documentRequest("appraisal", "application/pdf", "AAAA", 1);
    expect(r.system).toEqual([{ type: "text", text: APPRAISAL_PROMPT }]);
    expect(await readDocument(replay(answerMessage(APPRAISAL_ANSWER)).send, r)).toMatchObject({ error: null, repair: "none" });
    expect(APPRAISAL_PROMPT).toMatch(/never write a person's name, a business's name/);
  });
  it("keeps the range, floor area and date, and no name or contact", () => {
    const { output, issues } = validateMoney(APPRAISAL_ANSWER, [1], "appraisal");
    expect(output.appraisal).toMatchObject({ basis: "agent", value: null, low: { value: 2_500_000 }, high: { value: 2_700_000 }, floorArea: { value: 190 }, issued: "2026-12-01" });
    expect(issues).toEqual([]);
    expect(JSON.stringify(output)).not.toMatch(PRIVATE);
    expect(JSON.stringify(output)).not.toMatch(/Made-Up Realty/);
  });
  it("whose it is, also when it comes with a page and quote (live check, 27 Dec 2026)", () => {
    const basis = (b: unknown) => validateMoney({ ...APPRAISAL_ANSWER, appraisal: { ...APPRAISAL_ANSWER.appraisal, basis: b } }, [1], "appraisal").output.appraisal!.basis;
    expect([{ value: "valuer", page: 1, quote: "Certified Practising Valuer" }, "valuer", "agent", { value: "friend" }, "friend", null].map(basis)).toEqual(["valuer", "valuer", "agent", null, null, null]);
  });
  it("a total for both dwellings is never divided: the person enters the value", () => {
    const { output, issues } = validateMoney({ ...APPRAISAL_ANSWER, appraisal: { ...APPRAISAL_ANSWER.appraisal, perDwelling: false } }, [1], "appraisal");
    expect(output.appraisal).toMatchObject({ value: null, low: null, high: null });
    expect(issues).toContain("Its figures aren't for one dwelling: enter the value per dwelling by hand.");
  });
  it("other kinds' stored answers don't change shape", () => {
    expect(validateMoney(QUOTE_ANSWER, [1, 2], "quote").output).not.toHaveProperty("appraisal");
  });
});

describe("a quote", () => {
  const { output, issues } = validateMoney(QUOTE_ANSWER, [1, 2], "quote");
  it("keeps figures in their quotes, with the expiry from the days it's valid", () => {
    expect(output.quote).toMatchObject({ scope: "demolition", total: { value: 38500, gst: "inc", page: 1 }, hazmat: "included", issued: "2026-12-01", expires: "2026-12-31" });
    expect(output.quote!.lines.map((l) => l.value)).toEqual([30000, 5000]);
    expect(issues).toContain("Line 3: left out, the figure isn't in the quoted text.");
  });
  it("keeps the contractor's business name; leaves out people, phones, emails, ABNs and licences", () => {
    expect(JSON.stringify(output)).not.toMatch(PRIVATE);
    expect(output.quote!.contractor).toBe("Made-Up Demolitions Pty Ltd [removed]");
    expect(output.quote!.inclusions).toEqual(["Site fencing", "Made-Up Demolitions Pty Ltd [removed] will cap services"]);
  });
  it("a report's consultant business goes", () => {
    const r = validateMoney({ ...REPORT_ANSWER, report: { ...REPORT_ANSWER.report, finding: "Surveyed by Example Hygiene Pty Ltd: bonded asbestos" } }, [1, 2, 3], "report");
    expect(r.output.report!.finding).toBe("Surveyed by [removed]: bonded asbestos");
  });
  it("a figure on a page not read, or out of range, is dropped and listed", () => {
    const r = validateMoney({ ...QUOTE_ANSWER, quote: { ...QUOTE_ANSWER.quote, total: { ...QUOTE_ANSWER.quote.total, page: 5 } } }, [1, 2], "quote");
    expect(r.output.quote!.total).toBeNull();
    expect(r.issues).toEqual(expect.arrayContaining(["Total: left out, not on a page that was read.", "No total was found: enter it by hand."]));
  });
  it("pages are the original file's", () => {
    expect(validateMoney(QUOTE_ANSWER, [7, 9], "quote").output.quote!.total!.page).toBe(7);
  });
});

describe("a term sheet", () => {
  const { output, issues } = validateMoney(TERMS_ANSWER, [1, 2], "term_sheet");
  it("keeps the lender's business name and strips the people", () => {
    expect(output.terms!.lender).toBe("Example Lending Pty Ltd");
    expect(JSON.stringify(output)).not.toMatch(PRIVATE);
    expect(issues).toEqual([]);
  });
  it("reads limits, bases, rate, fees and term", () => {
    expect(output.terms).toMatchObject({ facilityLimit: { value: 2400000 }, lcr: { value: 65 }, lcrBasis: "incl_finance", lvr: { value: 70 }, lvrBasis: "grv_ex_gst", rate: { value: 9.5 }, establishmentFee: { value: 1.5 }, lineFee: { value: 0.5 }, termMonths: { value: 24 }, expires: "2027-01-31" });
    expect(output.terms!.otherFees).toEqual([{ label: expect.stringMatching(/^Valuation fee/), amount: expect.objectContaining({ value: 4400 }), percent: null }]);
  });
  it("a rate it can't settle is listed for a person", () => {
    const r = validateMoney({ ...TERMS_ANSWER, terms: { ...TERMS_ANSWER.terms, rate: null, rateText: "BBSY + 4.25% margin" } }, [1, 2], "term_sheet");
    expect(r.issues).toContain('The rate is "BBSY + 4.25% margin": enter the all-in rate by hand.');
  });
});

describe("a report", () => {
  it("keeps the finding and cost, without the author", () => {
    const { output } = validateMoney(REPORT_ANSWER, [1, 2, 3], "report");
    expect(output.report).toMatchObject({ topic: "Hazardous materials survey", cost: { value: 8800, gst: "inc", page: 3 } });
    expect(JSON.stringify(output)).not.toMatch(PRIVATE);
  });
  it("a file uploaded as one kind that reads as another is flagged", () => {
    expect(validateMoney(REPORT_ANSWER, [1], "quote").issues).toEqual(expect.arrayContaining(["It was uploaded as quote, but reads like report. Check the upload.", "Nothing usable was read."]));
  });
});

describe("stripContacts", () => {
  it("keeps dollar amounts and plain words", () => {
    expect(stripContacts("Total $1,234,567.00 inc GST", 100)).toBe("Total $1,234,567.00 inc GST");
    expect(stripContacts("Call 1300 123 456 or +61 412 345 678", 100)).toBe("Call [removed] or [removed]");
    expect(stripContacts(42, 10)).toBe("");
  });
});
