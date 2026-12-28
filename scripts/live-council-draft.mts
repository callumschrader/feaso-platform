/**
 * LIVE CHECK — SPENDS MONEY. Run by hand only, with the owner's go-ahead;
 * never part of npm test or test:e2e.
 *
 *   npm run live:council-draft                       suggests pages and estimates (free)
 *   npm run live:council-draft -- --confirm-spend    reads the made-up documents, and searches once
 *   … --council "<name>"                             the council to find documents for (default Georges River)
 *   … --only reads | search                          one half only
 *   … --out <folder>                                 also saves the PDFs and answers (outside the repo)
 *
 * Package D5c: a made-up LEP, DCP and contributions plan go through the app's
 * own steps (page suggestions, request, checks, the review), then one "Find
 * the documents" search runs as the app does it. No draft, ledger or storage
 * is touched, and only the council's name is sent with the search.
 *
 * Guards: refuses without --confirm-spend; the STAGING key only; a read isn't
 * started when its estimate would take the made-up documents past A$1. The
 * Console limit on the staging workspace is the backstop.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { workOut, type DraftDocument, type DraftRead } from "../src/lib/councils/draft.ts";
import { FINDER_RESERVE_AUD, FINDER_USUAL, findDocuments, validateFinder } from "../src/lib/councils/finder.ts";
import { suggestPages } from "../src/lib/councils/parts.ts";
import type { CouncilRead } from "../src/lib/councils/prompt.ts";
import { COUNCIL_MODEL, councilRequest, councilWorstAud, readCouncil } from "../src/lib/councils/read.ts";
import type { DocType } from "../src/lib/councils/slots.ts";
import { LEP_DOCUMENT, textPdf } from "../src/lib/councils/test-documents.ts";
import { pageTexts } from "../src/lib/councils/text.ts";
import { validateCouncil } from "../src/lib/councils/validate.ts";
import { keepPages } from "../src/lib/documents/pdf.ts";
import { pagesText } from "../src/lib/documents/files.ts";
import type { ClaudeFn } from "../src/lib/research/call.ts";
import type { ClaudeMessage } from "../src/lib/research/transcript.ts";
import type { Rule } from "../src/lib/rules/types.ts";
import { costUsd, MODEL_PRICES_USD_PER_MTOK, toAud, type CallUsage } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({ options: { "confirm-spend": { type: "boolean", default: false }, council: { type: "string", default: "Georges River" }, only: { type: "string" }, out: { type: "string" } } });
const RATE = 1.55;
const READS_LIMIT_AUD = 1;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date());

function fail(m: string): never {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
}

const DCP = [
  "Madeup Development Control Plan 2021\nPart C1 Dual occupancy and semi-detached dwellings\nIn force from 1 May 2026",
  "Contents\n1. Aims 3\n2. Building setbacks 4\n3. Private open space and landscaping 5\n4. Car parking and access 6\n5. Building design 7\n6. Swimming pools 8",
  "1. Aims\nThis Part applies to dual occupancies (attached) and semi-detached dwellings in Zone R2 Low Density Residential.",
  "2. Building setbacks\n2.1 The minimum setback from the front boundary is 6.7m for dual occupancies (attached) and semi-detached dwellings.\n2.2 The minimum setback from the rear boundary is 7.3m for dual occupancies (attached) and semi-detached dwellings.",
  "3. Private open space and landscaping\n3.1 Each dwelling must have at least 77m2 of private open space.\n3.2 On corner lots, a minimum of 23% of the site must be deep soil.",
  "4. Car parking and access\n4.1 Parking must be provided at the following rates.\nDwelling size     Minimum car spaces for each dwelling\n1 or 2 bedrooms     1 space\n3 or more bedrooms     2 spaces",
  "5. Building design\n5.1 Dual occupancies (attached) must be no more than 2 storeys.",
  "6. Swimming pools\n6.1 The coping of a pool must be at least 1.3m from a side boundary.",
];
const PLAN = ["Madeup Section 7.12 Contributions Plan 2025\nIn force from 1 February 2025\nThis plan applies to all land in the Madeup local government area.", "2.3 How much is the levy?\nProposed cost of the development     Levy\nUp to and including $100,000     Nil\nMore than $100,000 and up to and including $200,000     0.5%\nMore than $200,000     1%"];
const DOCUMENTS: { type: DocType; title: string; pages: string[] }[] = [
  { type: "lep", title: "Madeup LEP 2020", pages: LEP_DOCUMENT },
  { type: "dcp", title: "Madeup DCP 2021 Part C1", pages: DCP },
  { type: "contributions", title: "Madeup s7.12 Plan 2025", pages: PLAN },
];

const env = parseEnv(readFileSync(".env.test.local", "utf8"));
const apiKey = env.ANTHROPIC_API_KEY?.trim();
if (!apiKey) fail("No ANTHROPIC_API_KEY in .env.test.local (the staging key).");
const client = new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });
const send: ClaudeFn = async (req) => (await client.beta.messages.stream(req as unknown as Parameters<typeof client.beta.messages.stream>[0]).finalMessage()) as unknown as ClaudeMessage;
const save = (name: string, data: string | Uint8Array) => {
  if (!values.out) return;
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, name), data);
};
const cost = (u: CallUsage) => toAud(costUsd(u).usd, RATE);
let total = 0;

if (values.only !== "search") {
  const p = MODEL_PRICES_USD_PER_MTOK[COUNCIL_MODEL];
  const jobs = await Promise.all(
    DOCUMENTS.map(async (d) => {
      const bytes = await textPdf(d.pages);
      save(`${d.type}.pdf`, bytes);
      const texts = await pageTexts(bytes);
      const s = suggestPages(d.type, texts, "R2");
      const pages = s.parts[0]?.pages ?? [];
      const read: CouncilRead = { type: d.type, title: d.title, zone: "R2", pages: pages.length };
      const request = councilRequest(read, Buffer.from(await keepPages(bytes, pages)).toString("base64"));
      const tokens = (await client.beta.messages.countTokens({ model: request.model, system: request.system, messages: request.messages } as unknown as Parameters<typeof client.beta.messages.countTokens>[0])).input_tokens;
      // Short documents: an answer of about 4,000 tokens.
      return { d, texts, s, pages, read, request, usual: toAud((tokens * p.input + 4_000 * p.output) / 1e6, RATE), most: councilWorstAud(tokens, RATE) };
    }),
  );
  for (const j of jobs) console.log(`${j.d.title}: suggested pages ${pagesText(j.pages)} (${j.s.topics.map((t) => t.label).join("; ")}); about A$${j.usual.toFixed(2)}, at most A$${j.most.toFixed(2)}`);
  console.log(`Made-up documents: about A$${jobs.reduce((n, j) => n + j.usual, 0).toFixed(2)}; no read starts past A$${READS_LIMIT_AUD}.`);
  if (values["confirm-spend"]) {
    const reads: DraftRead[] = [];
    const documents: DraftDocument[] = [];
    for (const [i, j] of jobs.entries()) {
      if (total + j.usual > READS_LIMIT_AUD) {
        console.log(`✖ ${j.d.title} not read: it could pass A$${READS_LIMIT_AUD}.`);
        continue;
      }
      const r = await readCouncil(send, j.request);
      total += cost(r.usage);
      console.log(`${j.d.title}: A$${cost(r.usage).toFixed(3)}, repair ${r.repair ?? "none"}${r.error ? `, ${r.error}` : ""}`);
      save(`${j.d.type}.json`, JSON.stringify(r.answer, null, 1));
      if (!r.answer) continue;
      const v = validateCouncil(r.answer, { read: j.read, pages: j.pages, texts: j.texts });
      if (v.issues.length) console.log(`  Left out or unclear: ${v.issues.join("; ")}`);
      documents.push({ id: j.d.type, type: j.d.type, title: j.d.title, page_count: j.d.pages.length, parts: j.s, scanned: j.s.scanned });
      reads.push({ id: String(i), document_id: j.d.type, pages: j.pages, status: "ok", created_at: String(i), output: v.output });
    }
    const w = workOut({ council: "Madeup", lep: "Madeup LEP 2020", zone: "R2", areaMethod: "none", areas: [], addresses: [{ address: "1 Madeup St", lep: "Madeup LEP 2020", zone: "R2", localProvisions: null, fsr: [], lotSize: [], at: "" }], decisions: {}, documents, reads, base: null, hpc: null, names: new Map(), packIds: [], today });
    const rules = w.pack?.rules ?? [];
    const of = (id: string) => rules.filter((r: Rule) => r.id === id || r.id.startsWith(`${id}_`));
    const number = (id: string, n: number) => of(id).some((r) => r.value.type === "number" && r.value.value === n && r.status === "Confirmed");
    const facts: [string, boolean][] = [
      ["dual occupancy (attached) permitted", w.pack?.pathways.dual_occ?.permission?.value === "Permitted"],
      ["parent lot 777 m²", number("lot_parent", 777)],
      ["FSR table 0.44 / 0.41", rules.some((r) => r.id.startsWith("fsr") && r.value.type === "bands" && r.value.bands.map((b) => b.value).join() === "0.44,0.41")],
      ["front setback 6.7 m", number("setback_front", 6.7)],
      ["rear setback 7.3 m", number("setback_rear", 7.3)],
      ["open space 77 m²", number("open_space", 77)],
      ["storeys 2", number("storeys", 2)],
      ["parking 1 then 2 by bedrooms", of("parking_rate").some((r) => r.value.type === "bands" && r.value.basis === "bedrooms" && r.value.bands.map((b) => b.value).join() === "1,2")],
      ["deep soil waits, for its corner-lot condition", w.items.some((i) => i.what === "Deep soil" || (i.condition !== null && /corner/i.test(i.condition) && i.state !== "left_out"))],
      ["levy nil / 0.5% / 1%", !!w.pack?.contributions.some((c) => c.percentOfCost?.map((b) => b.percent).join() === "0,0.5,1")],
      ["no pool rule", !JSON.stringify(rules).includes("1.3")],
    ];
    for (const [name, right] of facts) console.log(`  ${right ? "✓" : "✖"} ${name}`);
    console.log(`${facts.filter((f) => f[1]).length} of ${facts.length} facts right. ${w.counts.byChecks} confirmed by the checks; open: ${w.items.filter((i) => i.state === "open").map((i) => `${i.what} (${i.why})`).join("; ") || "none"}`);
    console.log(`Made-up documents cost A$${total.toFixed(2)}.`);
  }
}

if (values.only !== "reads") {
  console.log(`\nFind the documents for ${values.council}: ${FINDER_USUAL}, at most about A$${FINDER_RESERVE_AUD}.`);
  if (values["confirm-spend"]) {
    const r = await findDocuments(send, values.council, today);
    total += cost(r.usage);
    console.log(`Search: A$${cost(r.usage).toFixed(2)} (${r.usage.searches} searches), repair ${r.repair ?? "none"}${r.error ? `, ${r.error}` : ""}`);
    save("search.json", JSON.stringify(r.answer, null, 1));
    if (r.answer) {
      const { result, issues } = validateFinder(r.answer, r.messages);
      for (const d of result.documents) console.log(`  [${d.need}] ${d.title}${d.sections ? ` (${d.sections})` : ""} · ${d.date ?? "no date"}\n      ${d.url ?? "no link"}${d.sourceUrl ? `\n      source ${d.sourceUrl}` : ""}${d.note ? `\n      ${d.note}` : ""}`);
      for (const x of result.replacing) console.log(`  REPLACING ${x.what} · ${x.status} · ${x.date ?? ""}`);
      console.log(`  Not found: ${result.missing.join(", ") || "nothing"}${issues.length ? `\n  Left out: ${issues.join("; ")}` : ""}`);
    }
  }
}
console.log(values["confirm-spend"] ? `\nTotal A$${total.toFixed(2)}.` : "\nNothing was spent. Add --confirm-spend to run it, with the owner's go-ahead.");
