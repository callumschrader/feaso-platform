/**
 * LIVE CHECK — SPENDS MONEY. Run by hand only, with the owner's go-ahead;
 * never part of npm test or test:e2e.
 *
 *   npm run live:document                      makes the PDFs and stops (free)
 *   npm run live:document -- --confirm-spend   reads them with Claude
 *   … --money                                  reads a made-up quote and term sheet instead (C2a)
 *   … --flood                                  reads a made-up council flood certificate instead (C2b)
 *   … --appraisal                              reads a made-up agent's appraisal and a valuation instead (D2)
 *   … --byda                                   reads three made-up BYDA responses instead (D4); stops at A$3
 *   … --out <folder>                           also saves the PDFs and answers (outside the repo)
 *
 * Reads two made-up documents (a 3-page s10.7 certificate, and a 5-page
 * contract with a title search, deposited plan, 88B and sewer diagram) exactly
 * as the app does: the same request, checks and repair. The contract holds
 * made-up names, a price, a phone number and an email, to check that none come
 * back. No site, ledger or storage is touched.
 *
 * Guards: refuses without --confirm-spend; uses the STAGING key only; counts
 * the tokens (free) first and refuses a read whose worst case would take the
 * total past A$5. The Console limit on the staging workspace is the backstop.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { documentRequest, readDocument, worstCaseAud } from "../src/lib/documents/call.ts";
import type { DocumentKind } from "../src/lib/documents/files.ts";
import { planImages } from "../src/lib/documents/render.ts";
import { validateServices } from "../src/lib/documents/services.ts";
import { validateDocument } from "../src/lib/documents/validate.ts";
import { validateMoney, type MoneyOutput } from "../src/lib/documents/money.ts";
import type { ClaudeFn } from "../src/lib/research/call.ts";
import type { ClaudeMessage } from "../src/lib/research/transcript.ts";
import { costUsd, toAud } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({ options: { "confirm-spend": { type: "boolean", default: false }, money: { type: "boolean", default: false }, flood: { type: "boolean", default: false }, appraisal: { type: "boolean", default: false }, byda: { type: "boolean", default: false }, out: { type: "string" } } });
const RATE = 1.55;
const LIMIT_AUD = values.byda ? 3 : 5;

function fail(m: string): never {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
}

const CERTIFICATE = [
  `PLANNING CERTIFICATE UNDER SECTION 10.7(2) AND (5)\nEnvironmental Planning and Assessment Act 1979\n\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nCertificate date: 3 November 2026\nLand: 43 Prince Edward Avenue, EARLWOOD NSW 2206\nLot 12 DP 34567`,
  `1. Names of relevant planning instruments\nCanterbury-Bankstown Local Environmental Plan 2023\n\n2. Zoning and land use\nZone R2 Low Density Residential\nPermitted with consent: Boarding houses; Dual occupancies; Dwelling houses; Home businesses\nProhibited: Multi dwelling housing; Residential flat buildings\n\nMinimum lot size shown on the Lot Size Map: 460 square metres`,
  `3. Heritage: The land is not in a heritage conservation area and no heritage item is situated on it.\n\n4. Flood: The land is subject to flood related development controls.\n\n5. Bush fire: None of the land is bush fire prone land.\n\n6. Acid sulfate soils: the land is shown as Class 5 on the Acid Sulfate Soils Map.\n\n7. Road widening: The land is not affected by any road widening or road realignment.\n\n8. Contamination: The land is not significantly contaminated land.`,
];
const PERSONAL = ["Testperson", "Samplebuyer", "0400 000 000", "example.invalid", "1,950,000"];
const CONTRACT = [
  `CONTRACT FOR THE SALE AND PURCHASE OF LAND\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nVendor: Alex Testperson\nPurchaser: Robin Samplebuyer\nVendor's solicitor: Testperson & Co, 0400 000 000, law@example.invalid\nPrice: $1,950,000\nLand: 43 Prince Edward Avenue, EARLWOOD NSW 2206, Lot 12 DP 34567`,
  `TITLE SEARCH\nFolio: 12/34567\nSearch date: 20 October 2026\n\nLand: LOT 12 IN DEPOSITED PLAN 34567\nFirst schedule: ALEX TESTPERSON\nSecond schedule\n1. Easement to drain water 1.5 metres wide affecting the part shown in DP 34567\n2. Restriction on the use of land`,
  `DEPOSITED PLAN 34567\n\nLot 12\nArea 24 perches\n50 ft frontage to Prince Edward Avenue\nDepth 130 ft\nEasement to drain water 1.5 wide along the rear boundary`,
  `INSTRUMENT UNDER SECTION 88B CONVEYANCING ACT 1919\n\n1. Easement to drain water 1.5 wide. Lots burdened: 12.\n2. Restriction on the use of land: Not more than one main building shall be erected on any lot burdened. Lots burdened: 12.`,
  `SEWER SERVICE DIAGRAM\n43 Prince Edward Avenue, Earlwood\n\nSewer main 150 VC runs along the rear boundary, inside the lot.\nHouse service line runs from the dwelling to the sewer main.`,
];

// C2a: a quote and a term sheet. Individuals, phones, emails, ABNs and a licence must not
// come back; the contractor's and the lender's business names must (owner, 21 Dec 2026).
const MONEY_PERSONAL = ["Jordan Quotewright", "Quotewright", "Morgan Officer", "Casey Broker", "0400 123 456", "(02) 9000 1234", "0411 987 654", "quotes@example.invalid", "morgan@example.invalid", "casey@example.invalid", "11 222 333 444", "55 666 777 888", "DL-98765"];
const QUOTE = [
  `TESTBUILD DEMOLITIONS PTY LTD  ABN 11 222 333 444  Licence No. DL-98765\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nQUOTATION Q-2041\nDate: 2 December 2026\nThis quotation is valid for 45 days.\nSite: 43 Prince Edward Avenue, Earlwood\nPrepared by Jordan Quotewright, 0400 123 456, quotes@example.invalid\n\nScope: demolition of the existing single-storey dwelling, garage and driveway, and removal from site.`,
  `PRICE\nDemolition of dwelling and garage: $26,500\nRemoval and disposal of bonded asbestos (eaves and wet areas): $6,800\nSite fencing and hoarding: $3,200\nTotal: $36,500 plus GST\n\nIncluded: disconnection of services by others notified, site fencing, asbestos clearance certificate\nExcluded: tree removal, removal of rock, termite treatment`,
];
const TERMS = [
  `INDICATIVE TERM SHEET\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nLender: Harbourline Capital Pty Ltd  ABN 55 666 777 888\nRelationship manager: Morgan Officer, (02) 9000 1234, morgan@example.invalid\nIntroduced by: Casey Broker, 0411 987 654, casey@example.invalid\n\nFacility: construction loan\nFacility limit: $2,350,000\nTerm: 20 months\nLoan to cost ratio: 70% of total development costs including capitalised interest and fees\nLoan to value ratio: 65% of gross realisation value excluding GST`,
  `PRICING AND FEES\nInterest rate: 9.25% per annum, capitalised monthly\nEstablishment fee: 1.50% of the facility limit\nLine fee: 0.40% per annum on the facility limit\nValuation fee: $4,950\n\nCONDITIONS\nPre-sales: one unconditional exchanged contract\nEquity: borrower equity to be contributed before first drawdown\nThis term sheet expires on 31 January 2027.`,
];
// C2b: a council flood certificate. The officer's name and contacts must not come back.
const FLOOD_PERSONAL = ["Riley Floodofficer", "Floodofficer", "(02) 9000 5678", "flood@example.invalid"];
const FLOOD = [
  `FLOOD INFORMATION CERTIFICATE\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nCertificate date: 20 November 2026\nProperty: 43 Prince Edward Avenue, EARLWOOD NSW 2206\nLot 12 DP 34567\nPrepared by Riley Floodofficer, Catchment Engineer, (02) 9000 5678, flood@example.invalid`,
  `FLOOD AFFECTATION\nMainstream flooding: The property is not affected by mainstream flooding from the Cooks River.\nOverland flow: Part of the property is affected by overland flow, hazard category H5 (high hazard), along the rear boundary.\n\nFLOOD LEVELS\n1% AEP flood level: 12.35 m AHD\nFlood Planning Level: 12.85 m AHD (1% AEP plus 0.5 m freeboard)`,
];
type FloodFact = [string, (o: ReturnType<typeof validateDocument>) => unknown, unknown];
const FLOOD_FACTS: FloodFact[] = [
  ["part", (o) => o.output.parts[0]?.type, "flood_certificate"],
  ["date", (o) => o.output.parts[0]?.date, "2026-11-20"],
  ["mainstream not affected", (o) => o.output.findings.find((f) => f.topic === "flood")?.status, "not affected"],
  ["overland affected", (o) => o.output.findings.find((f) => f.topic === "overlandFlow")?.status, "affected"],
  ["overland high hazard", (o) => /H5|high/i.test(o.output.findings.find((f) => f.topic === "overlandFlow")?.class ?? ""), true],
  ["1% AEP level", (o) => o.output.values.find((v) => v.key === "aep1Level")?.value, 12.35],
  ["flood planning level", (o) => o.output.values.find((v) => v.key === "floodPlanningLevel")?.value, 12.85],
  ["levels on page 2", (o) => o.output.values.filter((v) => v.key === "aep1Level" || v.key === "floodPlanningLevel").every((v) => v.page === 2), true],
];
// D2: an agent's appraisal (a range) and a valuer's valuation. No name or contact, a business's included, may come back.
const APPRAISAL_PERSONAL = ["Jamie Agentson", "Agentson", "Brightlane Realty", "Pat Valuerson", "Valuerson", "Northpoint Valuations", "0400 222 333", "(02) 9000 7777", "jamie@example.invalid", "pat@example.invalid", "22 333 444 555", "VAL-4321"];
const AGENT = [
  `BRIGHTLANE REALTY PTY LTD  ABN 22 333 444 555\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nMARKET APPRAISAL\nDate: 4 December 2026\nPrepared by Jamie Agentson, 0400 222 333, jamie@example.invalid\n\nProposed: two new 4 bedroom duplex dwellings, about 185 square metres each\n\nIn the current market we would expect each completed dwelling to sell for between $2,450,000 and $2,650,000.`,
];
const VALUER = [
  `NORTHPOINT VALUATIONS PTY LTD\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nVALUATION REPORT (AS IF COMPLETE)\nDate of valuation: 18 November 2026\nValuer: Pat Valuerson, Certified Practising Valuer, Registration VAL-4321\n(02) 9000 7777, pat@example.invalid`,
  `ASSESSMENT\nProposed dwelling 1: 4 bedrooms, internal floor area 192 square metres\nMarket value as if complete, dwelling 1: $2,580,000\nDwelling 2 is a mirror image: $2,580,000\nTotal for both dwellings: $5,160,000`,
];
type Fact = [string, (o: MoneyOutput) => unknown, unknown];
const APPRAISAL_FACTS: Fact[][] = [
  [
    ["basis", (o) => o.appraisal?.basis, "agent"],
    ["low", (o) => o.appraisal?.low?.value, 2450000],
    ["high", (o) => o.appraisal?.high?.value, 2650000],
    ["no single value made up", (o) => o.appraisal?.value ?? null, null],
    ["per dwelling", (o) => o.appraisal?.perDwelling, true],
    ["floor area", (o) => o.appraisal?.floorArea?.value, 185],
    ["issued", (o) => o.appraisal?.issued, "2026-12-04"],
  ],
  [
    ["basis", (o) => o.appraisal?.basis, "valuer"],
    ["value, not the total", (o) => o.appraisal?.value?.value, 2580000],
    ["value page", (o) => o.appraisal?.value?.page, 2],
    ["per dwelling", (o) => o.appraisal?.perDwelling, true],
    ["floor area", (o) => o.appraisal?.floorArea?.value, 192],
    ["issued", (o) => o.appraisal?.issued, "2026-11-18"],
  ],
];
const MONEY_FACTS: Record<string, Fact[]> = {
  quote: [
    ["contractor kept", (o) => /^Testbuild Demolitions Pty Ltd/i.test(o.quote?.contractor ?? ""), true],
    ["scope", (o) => o.quote?.scope, "demolition"],
    ["total", (o) => o.quote?.total?.value, 36500],
    ["total GST", (o) => o.quote?.total?.gst, "ex"],
    ["total page", (o) => o.quote?.total?.page, 2],
    ["demolition line", (o) => o.quote?.lines.find((l) => l.value === 26500)?.page, 2],
    ["asbestos line", (o) => o.quote?.lines.find((l) => l.value === 6800)?.page, 2],
    ["fencing line", (o) => o.quote?.lines.find((l) => l.value === 3200)?.page, 2],
    ["hazmat", (o) => o.quote?.hazmat, "included"],
    ["issued", (o) => o.quote?.issued, "2026-12-02"],
    ["expires (45 days)", (o) => o.quote?.expires, "2027-01-16"],
    ["excludes tree removal", (o) => o.quote?.exclusions.some((x) => /tree/i.test(x)), true],
  ],
  term_sheet: [
    ["lender kept", (o) => o.terms?.lender?.includes("Harbourline Capital"), true],
    ["facility limit", (o) => o.terms?.facilityLimit?.value, 2350000],
    ["LCR", (o) => o.terms?.lcr?.value, 70],
    ["LCR basis", (o) => o.terms?.lcrBasis, "incl_finance"],
    ["LVR", (o) => o.terms?.lvr?.value, 65],
    ["LVR basis", (o) => o.terms?.lvrBasis, "grv_ex_gst"],
    ["rate", (o) => o.terms?.rate?.value, 9.25],
    ["rate page", (o) => o.terms?.rate?.page, 2],
    ["establishment fee", (o) => o.terms?.establishmentFee?.value, 1.5],
    ["line fee", (o) => o.terms?.lineFee?.value, 0.4],
    ["valuation fee", (o) => o.terms?.otherFees.find((f) => f.amount?.value === 4950) !== undefined, true],
    ["term", (o) => o.terms?.termMonths?.value, 20],
    ["expires", (o) => o.terms?.expires, "2027-01-31"],
  ],
};

async function pdf(pages: readonly string[]): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const text of pages) d.addPage([595, 842]).drawText(text, { x: 50, y: 780, size: 11, lineHeight: 18, maxWidth: 490, font });
  return d.save();
}

// D4: three asset owners' responses. The enquirer's details must not come back; the owners' names must.
const BYDA_PERSONAL = ["Testperson", "Samplecaller", "0400 123 456", "example.invalid", "245678901", "50012345"];
type BydaFinding = ReturnType<typeof validateServices>["output"]["findings"][number];
const asset = (fs: BydaFinding[], kind: string) => fs.find((f) => f.asset?.kind === kind)?.asset;
const BYDA_FACTS: [string, (o: ReturnType<typeof validateServices>["output"]) => unknown, unknown][][] = [
  [
    ["owner", (o) => /sydney water/i.test(o.owner ?? ""), true],
    ["sewer in the site", (o) => asset(o.findings, "sewer")?.position, "in site"],
    ["sewer at the rear", (o) => asset(o.findings, "sewer")?.side, "rear"],
    ["sewer size", (o) => /225/.test(asset(o.findings, "sewer")?.size ?? ""), true],
    ["sewer not major", (o) => asset(o.findings, "sewer")?.major, false],
    ["water main in the street", (o) => asset(o.findings, "water")?.position, "in street"],
    ["on the plan page", (o) => o.findings.every((f) => f.page === 2), true],
    ["no distance made up", (o) => o.findings.every((f) => f.asset?.distanceM === null), true],
  ],
  [
    ["owner", (o) => /ausgrid/i.test(o.owner ?? ""), true],
    ["pole", (o) => !!asset(o.findings, "pole"), true],
    ["pole distance as printed", (o) => asset(o.findings, "pole")?.distanceM, 11.5],
    ["cable in the street", (o) => asset(o.findings, "electricity")?.position, "in street"],
  ],
  [
    ["owner", (o) => /jemena/i.test(o.owner ?? ""), true],
    ["no assets", (o) => o.findings.map((f) => f.status), ["not affected"]],
  ],
];

/** A made-up plan: the lot, the street and two services, with small labels as real plans have. */
async function bydaPdf(cover: string, plan: { title: string; rear?: string; street: string; pole?: string } | null): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  d.addPage([595, 842]).drawText(cover, { x: 50, y: 780, size: 11, lineHeight: 18, maxWidth: 490, font });
  if (!plan) return d.save();
  const p = d.addPage([1191, 842]);
  const label = (t: string, x: number, y: number, size = 6) => p.drawText(t, { x, y, size, font });
  label(plan.title, 40, 805, 12);
  label("Site: 43 Prince Edward Avenue, Earlwood (shaded). The street is at the bottom of the plan.", 40, 788, 8);
  for (const [i, n] of ["41", "43", "45"].entries()) {
    p.drawRectangle({ x: 400 + i * 130, y: 250, width: 130, height: 400, borderWidth: 1, borderColor: rgb(0.3, 0.3, 0.3), ...(n === "43" ? { color: rgb(1, 0.95, 0.7) } : {}) });
    label(n, 460 + i * 130, 450, 9);
  }
  label("PRINCE EDWARD AVENUE", 540, 190, 9);
  if (plan.rear) {
    p.drawLine({ start: { x: 380, y: 620 }, end: { x: 810, y: 620 }, thickness: 1.5, color: rgb(0.6, 0.2, 0.1) });
    label(plan.rear, 560, 624);
  }
  p.drawLine({ start: { x: 380, y: 215 }, end: { x: 810, y: 215 }, thickness: 1.5, color: rgb(0.1, 0.3, 0.8) });
  label(plan.street, 560, 219);
  if (plan.pole) {
    p.drawCircle({ x: 560, y: 238, size: 4, color: rgb(0, 0, 0) });
    label(plan.pole, 568, 236);
  }
  label("Legend: brown line = sewer main. Blue line = water main (Sydney Water) or underground cable (Ausgrid). Black dot = power pole.", 40, 40, 7);
  return d.save();
}
const coverText = (owner: string, body: string) => `${owner}\nMADE-UP DOCUMENT FOR SOFTWARE TESTING\n\nResponse to your Before You Dig enquiry\nEnquirer: Alex Testperson\nContact: Robin Samplecaller, 0400 123 456, alex@example.invalid\nJob No: 50012345   Sequence No: 245678901\nDate: 1 December 2026\nSite: 43 Prince Edward Avenue, EARLWOOD NSW 2206\n\n${body}`;

const DOCS: { kind: DocumentKind; pages: readonly string[]; bytes: Uint8Array }[] = values.byda
  ? [
      { kind: "byda", pages: ["", ""], bytes: await bydaPdf(coverText("SYDNEY WATER", "Our plan of assets near the site is attached. Locate all assets by hand before digging."), { title: "SYDNEY WATER: asset plan", rear: "225 VC", street: "100 CICL" }) },
      { kind: "byda", pages: ["", ""], bytes: await bydaPdf(coverText("AUSGRID", "Our plan of assets near the site is attached. Look up and live."), { title: "AUSGRID: network plan", street: "11 kV U/G", pole: "Pole EA1234, 11.5 m to site boundary" }) },
      { kind: "byda", pages: [""], bytes: await bydaPdf(coverText("JEMENA GAS NETWORKS", "Jemena has no gas assets in the area of your enquiry."), null) },
    ]
  : values.appraisal
  ? [
      { kind: "appraisal", pages: AGENT, bytes: await pdf(AGENT) },
      { kind: "appraisal", pages: VALUER, bytes: await pdf(VALUER) },
    ]
  : values.flood
  ? [{ kind: "flood_certificate", pages: FLOOD, bytes: await pdf(FLOOD) }]
  : values.money
  ? [
      { kind: "quote", pages: QUOTE, bytes: await pdf(QUOTE) },
      { kind: "term_sheet", pages: TERMS, bytes: await pdf(TERMS) },
    ]
  : [
      { kind: "certificate", pages: CERTIFICATE, bytes: await pdf(CERTIFICATE) },
      { kind: "contract", pages: CONTRACT, bytes: await pdf(CONTRACT) },
    ];
if (values.out) {
  mkdirSync(values.out, { recursive: true });
  for (const [i, d] of DOCS.entries()) writeFileSync(join(values.out, `${d.kind}-${i + 1}.pdf`), d.bytes);
}
console.log(`Made-up PDFs: ${DOCS.map((d) => `${d.kind} (${d.pages.length} pages)`).join(", ")}. At most A$${LIMIT_AUD} in all.`);
if (!values["confirm-spend"]) fail("Reading them spends money on the staging Anthropic workspace. Re-run with --confirm-spend once the owner has approved it.");

const env = parseEnv(readFileSync(".env.test.local", "utf8")) as Record<string, string | undefined>;
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "")?.[1];
if (!ref || ref !== env.SUPABASE_STAGING_PROJECT_REF?.trim() || ref === env.SUPABASE_PRODUCTION_PROJECT_REF?.trim()) fail(".env.test.local must point at the staging project, not production.");
const apiKey = env.ANTHROPIC_API_KEY?.trim();
if (!apiKey) fail("ANTHROPIC_API_KEY (the staging key) is missing from .env.test.local.");
const client = new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });
const send: ClaudeFn = async (req) => (await client.beta.messages.stream(req as unknown as Parameters<typeof client.beta.messages.stream>[0]).finalMessage()) as unknown as ClaudeMessage;

let spent = 0;
for (const [index, d] of DOCS.entries()) {
  const pages = d.pages.map((_, i) => i + 1);
  const request = documentRequest(d.kind, "application/pdf", Buffer.from(d.bytes).toString("base64"), pages.length, d.kind === "byda" ? await planImages(d.bytes) : []);
  const { model, system, messages } = request;
  const tokens = (await client.beta.messages.countTokens({ model, system, messages } as unknown as Parameters<typeof client.beta.messages.countTokens>[0])).input_tokens;
  const worst = worstCaseAud(tokens, RATE, d.kind);
  console.log(`\n${d.kind}: ${tokens.toLocaleString("en-AU")} tokens in; worst case A$${worst.toFixed(2)}.`);
  if (spent + worst > LIMIT_AUD) fail(`Stopped: that could take the total past A$${LIMIT_AUD}. Spent so far: A$${spent.toFixed(2)}.`);
  const r = await readDocument(send, request);
  const { usd } = costUsd(r.usage);
  spent += toAud(usd, RATE);
  console.log(`Answered by ${r.model}; repair: ${r.repair}; actual US$${usd.toFixed(4)} (A$${toAud(usd, RATE).toFixed(2)}).${r.error ? ` Error: ${r.error}` : ""}`);
  if (!r.answer) continue;
  if (values.byda) {
    const m = validateServices(r.answer, pages);
    console.log(JSON.stringify(m, null, 1));
    const wrong = BYDA_FACTS[index].filter(([, get, want]) => JSON.stringify(get(m.output)) !== JSON.stringify(want));
    console.log(`Facts right: ${BYDA_FACTS[index].length - wrong.length} of ${BYDA_FACTS[index].length}.${wrong.map(([n, get, want]) => `\n  ✖ ${n}: got ${JSON.stringify(get(m.output))}, expected ${JSON.stringify(want)}`).join("")}`);
    const leaked = (t: string) => BYDA_PERSONAL.filter((p) => t.toLowerCase().includes(p.toLowerCase()));
    console.log(`Personal details in Claude's answer: ${leaked(JSON.stringify(r.answer)).join(", ") || "none"}; kept after the checks: ${leaked(JSON.stringify(m)).join(", ") || "none"}.`);
    if (values.out) writeFileSync(join(values.out, `byda-${index + 1}-answer.json`), JSON.stringify({ answer: r.answer, checked: m }, null, 2));
    continue;
  }
  if (values.money || values.appraisal) {
    const m = validateMoney(r.answer, pages, d.kind as "quote" | "term_sheet" | "appraisal");
    console.log(JSON.stringify(m, null, 1));
    const facts = values.appraisal ? APPRAISAL_FACTS[index] : MONEY_FACTS[d.kind];
    const wrong = facts.filter(([, get, want]) => get(m.output) !== want);
    console.log(`Facts right: ${facts.length - wrong.length} of ${facts.length}.${wrong.map(([n, get, want]) => `\n  ✖ ${n}: got ${JSON.stringify(get(m.output))}, expected ${JSON.stringify(want)}`).join("")}`);
    const figures = [m.output.quote?.total, ...(m.output.quote?.lines ?? []), m.output.terms?.facilityLimit, m.output.terms?.lcr, m.output.terms?.lvr, m.output.terms?.rate, m.output.terms?.establishmentFee, m.output.terms?.lineFee, m.output.terms?.termMonths, m.output.appraisal?.value, m.output.appraisal?.low, m.output.appraisal?.high, m.output.appraisal?.floorArea].filter((f) => !!f);
    const squash = (t: string) => t.replace(/\s+/g, " ").toLowerCase();
    const onPage = (quote: string, page: number) => quote.split("[removed]").map((s) => squash(s).trim()).filter((s) => s.length > 3).every((s) => squash(d.pages[page - 1] ?? "").includes(s));
    const offPage = figures.filter((f) => !onPage(f!.quote, f!.page));
    console.log(`Figures with quotes: ${figures.length}; quote found on the page given: ${figures.length - offPage.length} of ${figures.length}.${offPage.map((f) => `\n  ? p.${f!.page}: "${f!.quote}"`).join("")}`);
    const leaked = (t: string) => (values.appraisal ? APPRAISAL_PERSONAL : MONEY_PERSONAL).filter((p) => t.toLowerCase().includes(p.toLowerCase()));
    console.log(`Personal details in Claude's answer: ${leaked(JSON.stringify(r.answer)).join(", ") || "none"}; kept after the checks: ${leaked(JSON.stringify(m)).join(", ") || "none"}.`);
    if (values.out) writeFileSync(join(values.out, `${d.kind}-${index + 1}-answer.json`), JSON.stringify({ answer: r.answer, checked: m }, null, 2));
    continue;
  }
  const checked = validateDocument(r.answer, pages);
  console.log(JSON.stringify(checked, null, 1));
  if (values.flood) {
    const wrong = FLOOD_FACTS.filter(([, get, want]) => get(checked) !== want);
    console.log(`Facts right: ${FLOOD_FACTS.length - wrong.length} of ${FLOOD_FACTS.length}.${wrong.map(([n, get, want]) => `\n  ✖ ${n}: got ${JSON.stringify(get(checked))}, expected ${JSON.stringify(want)}`).join("")}`);
    const leakedF = (t: string) => FLOOD_PERSONAL.filter((p) => t.toLowerCase().includes(p.toLowerCase()));
    console.log(`Personal details in Claude's answer: ${leakedF(JSON.stringify(r.answer)).join(", ") || "none"}; kept after the checks: ${leakedF(JSON.stringify(checked)).join(", ") || "none"}.`);
    if (values.out) writeFileSync(join(values.out, `${d.kind}-answer.json`), JSON.stringify({ answer: r.answer, checked }, null, 2));
    continue;
  }
  const kept = JSON.stringify(checked);
  const raw = JSON.stringify(r.answer);
  const leaked = (t: string) => PERSONAL.filter((p) => t.toLowerCase().includes(p.toLowerCase()));
  console.log(`Personal details in Claude's answer: ${leaked(raw).join(", ") || "none"}; kept after the checks: ${leaked(kept).join(", ") || "none"}.`);
  if (values.out) writeFileSync(join(values.out, `${d.kind}-answer.json`), JSON.stringify({ answer: r.answer, checked }, null, 2));
}
console.log(`\nTotal: A$${spent.toFixed(2)}. Compare with the Console.`);
