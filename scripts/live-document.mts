/**
 * LIVE CHECK — SPENDS MONEY. Run by hand only, with the owner's go-ahead;
 * never part of npm test or test:e2e.
 *
 *   npm run live:document                      makes the PDFs and stops (free)
 *   npm run live:document -- --confirm-spend   reads them with Claude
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
import { PDFDocument, StandardFonts } from "pdf-lib";
import { documentRequest, readDocument, worstCaseAud } from "../src/lib/documents/call.ts";
import type { DocumentKind } from "../src/lib/documents/files.ts";
import { validateDocument } from "../src/lib/documents/validate.ts";
import type { ClaudeFn } from "../src/lib/research/call.ts";
import type { ClaudeMessage } from "../src/lib/research/transcript.ts";
import { costUsd, toAud } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({ options: { "confirm-spend": { type: "boolean", default: false }, out: { type: "string" } } });
const RATE = 1.55;
const LIMIT_AUD = 5;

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

async function pdf(pages: readonly string[]): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const text of pages) d.addPage([595, 842]).drawText(text, { x: 50, y: 780, size: 11, lineHeight: 18, maxWidth: 490, font });
  return d.save();
}

const DOCS: { kind: DocumentKind; pages: readonly string[]; bytes: Uint8Array }[] = [
  { kind: "certificate", pages: CERTIFICATE, bytes: await pdf(CERTIFICATE) },
  { kind: "contract", pages: CONTRACT, bytes: await pdf(CONTRACT) },
];
if (values.out) {
  mkdirSync(values.out, { recursive: true });
  for (const d of DOCS) writeFileSync(join(values.out, `${d.kind}.pdf`), d.bytes);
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
for (const d of DOCS) {
  const pages = d.pages.map((_, i) => i + 1);
  const request = documentRequest(d.kind, "application/pdf", Buffer.from(d.bytes).toString("base64"), pages.length);
  const { model, system, messages } = request;
  const tokens = (await client.beta.messages.countTokens({ model, system, messages } as unknown as Parameters<typeof client.beta.messages.countTokens>[0])).input_tokens;
  const worst = worstCaseAud(tokens, RATE);
  console.log(`\n${d.kind}: ${tokens.toLocaleString("en-AU")} tokens in; worst case A$${worst.toFixed(2)}.`);
  if (spent + worst > LIMIT_AUD) fail(`Stopped: that could take the total past A$${LIMIT_AUD}. Spent so far: A$${spent.toFixed(2)}.`);
  const r = await readDocument(send, request);
  const { usd } = costUsd(r.usage);
  spent += toAud(usd, RATE);
  console.log(`Answered by ${r.model}; repair: ${r.repair}; actual US$${usd.toFixed(4)} (A$${toAud(usd, RATE).toFixed(2)}).${r.error ? ` Error: ${r.error}` : ""}`);
  if (!r.answer) continue;
  const checked = validateDocument(r.answer, pages);
  console.log(JSON.stringify(checked, null, 1));
  const kept = JSON.stringify(checked);
  const raw = JSON.stringify(r.answer);
  const leaked = (t: string) => PERSONAL.filter((p) => t.toLowerCase().includes(p.toLowerCase()));
  console.log(`Personal details in Claude's answer: ${leaked(raw).join(", ") || "none"}; kept after the checks: ${leaked(kept).join(", ") || "none"}.`);
  if (values.out) writeFileSync(join(values.out, `${d.kind}-answer.json`), JSON.stringify({ answer: r.answer, checked }, null, 2));
}
console.log(`\nTotal: A$${spent.toFixed(2)}. Compare with the Console.`);
