/**
 * Council document reader test (Package D5a). Run by hand only; never part of
 * npm test or test:e2e.
 *
 *   npm run live:council -- --docs <folder>                    checks the files and pages, and estimates the cost (free, sends nothing)
 *   … --docs <folder> --out <folder> --confirm-spend           SPENDS MONEY: reads them with Claude, saves the answers, writes the comparison
 *   … --docs <folder> --out <folder> --compare                 the comparison again from saved answers (free, sends nothing)
 *   … --council randwick|canterbury                            one council only
 *   … --limit-aud <n>                                          stop below this (at most 16, the owner's limit for both councils)
 *
 * Reads the public documents named in src/lib/councils/test-councils.ts, then
 * marks the draft pack against the hand-built one. No site, pack, ledger or
 * storage is touched. An answer already saved in --out is never paid for
 * again: delete its file to read those pages afresh.
 *
 * Guards: refuses without --confirm-spend; uses the STAGING key only; counts
 * the tokens (free) before each read and refuses one whose worst case would
 * take the total past the limit, counting what earlier runs into --out cost.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { assembleDraft } from "../src/lib/councils/assemble.ts";
import { compareWithPack, reportText } from "../src/lib/councils/compare.ts";
import { COUNCIL_PROMPT_VERSION } from "../src/lib/councils/prompt.ts";
import { COUNCIL_MODEL, councilRequest, councilWorstAud, MAX_COUNCIL_PAGES, readCouncil } from "../src/lib/councils/read.ts";
import { TEST_COUNCILS, type TestCouncil, type TestRead } from "../src/lib/councils/test-councils.ts";
import { isScanned, pageTexts, type PageTexts } from "../src/lib/councils/text.ts";
import { combine, validateCouncil } from "../src/lib/councils/validate.ts";
import { parsePages } from "../src/lib/documents/files.ts";
import { keepPages, pdfPages } from "../src/lib/documents/pdf.ts";
import type { ClaudeFn } from "../src/lib/research/call.ts";
import type { ClaudeMessage } from "../src/lib/research/transcript.ts";
import { reviewOf, reviewText } from "../src/lib/councils/review.ts";
import { seedErrors, seedLevyErrors } from "../src/lib/councils/seeded.ts";
import { packById, PACKS } from "../src/lib/rules/packs.ts";
import { packIssues } from "../src/lib/rules/validate.ts";
import { costUsd, toAud } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({
  options: { docs: { type: "string" }, out: { type: "string" }, council: { type: "string" }, "limit-aud": { type: "string", default: "16" }, "confirm-spend": { type: "boolean", default: false }, compare: { type: "boolean", default: false } },
});
const RATE = 1.55;
const OWNER_LIMIT = 16;

function fail(m: string): never {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
}

const LIMIT_AUD = Number(values["limit-aud"]);
if (!(LIMIT_AUD > 0 && LIMIT_AUD <= OWNER_LIMIT)) fail(`--limit-aud must be more than 0 and at most ${OWNER_LIMIT}.`);
if (!values.docs) fail("Say where the PDFs are: --docs <folder>.");
if (values.compare && values["confirm-spend"]) fail("Use --compare or --confirm-spend, not both.");
const councils = TEST_COUNCILS.filter((c) => !values.council || c.key === values.council);
if (!councils.length) fail(`No test council "${values.council}".`);
const out = values.out ? resolve(values.out) : null;
if (out && !relative(process.cwd(), out).startsWith("..") && !/^[a-z]:/i.test(relative(process.cwd(), out))) fail("--out must be outside the repository.");
if ((values.compare || values["confirm-spend"]) && !out) fail("Say where the answers go: --out <folder>.");
if (out) mkdirSync(out, { recursive: true });

/** The file for a pattern such as "B7*.pdf"; of several, the shortest name (not a "(1)" copy). */
function fileFor(pattern: string): string {
  const re = new RegExp(`^${pattern.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  const hit = readdirSync(values.docs!).filter((f) => re.test(f)).sort((a, b) => a.length - b.length)[0];
  return hit ? join(values.docs!, hit) : fail(`No file like "${pattern}" in ${values.docs}.`);
}

type Saved = { version: string; model: string; pages: number[]; usd: number; answer: unknown; error: string | null };
type Job = { council: TestCouncil; read: TestRead; file: string; pages: number[]; texts: PageTexts; saved: string | null };

const opened = new Map<string, { bytes: Uint8Array; texts: PageTexts }>();
const jobs: Job[] = [];
for (const council of councils)
  for (const read of council.reads) {
    const file = fileFor(read.file);
    if (!opened.has(file)) {
      const bytes = new Uint8Array(readFileSync(file));
      opened.set(file, { bytes, texts: await pageTexts(bytes) });
    }
    const { bytes, texts } = opened.get(file)!;
    const n = await pdfPages(bytes);
    if (!n.ok) fail(`${file}: ${n.error}`);
    const p = parsePages(read.pages, n.pages);
    if (!p.ok) fail(`${read.key}: ${p.error}`);
    if (p.pages.length > MAX_COUNCIL_PAGES) fail(`${read.key}: ${p.pages.length} pages, more than ${MAX_COUNCIL_PAGES} in one read.`);
    jobs.push({ council, read, file, pages: p.pages, texts, saved: out ? join(out, `${council.key}-${read.key}.json`) : null });
  }
const load = (j: Job): Saved | null => (j.saved && existsSync(j.saved) ? (JSON.parse(readFileSync(j.saved, "utf8")) as Saved) : null);

console.log(`Model ${COUNCIL_MODEL}, prompt ${COUNCIL_PROMPT_VERSION}. At most A$${LIMIT_AUD} in all.\n`);
for (const j of jobs) {
  const scanned = j.pages.filter((p) => isScanned(j.texts[p])).length;
  // A page is roughly its text plus its picture; the real count is made before each paid read.
  const estimate = j.pages.reduce((t, p) => t + Math.round((j.texts[p] ?? "").length / 3) + 2500, 4500);
  console.log(`${j.council.key} ${j.read.key}: ${j.pages.length} pages of ${j.read.title}${scanned ? ` (${scanned} scanned)` : ""}, about ${Math.round(estimate / 1000)}k tokens in, worst case about A$${councilWorstAud(estimate, RATE).toFixed(2)}${load(j) ? ", already read" : ""}`);
}

if (values["confirm-spend"]) {
  const env = parseEnv(readFileSync(".env.test.local", "utf8")) as Record<string, string | undefined>;
  const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "")?.[1];
  if (!ref || ref !== env.SUPABASE_STAGING_PROJECT_REF?.trim() || ref === env.SUPABASE_PRODUCTION_PROJECT_REF?.trim()) fail(".env.test.local must point at the staging project, not production.");
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) fail("ANTHROPIC_API_KEY (the staging key) is missing from .env.test.local.");
  const client = new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 0 });
  const send: ClaudeFn = async (req) => (await client.beta.messages.stream(req as unknown as Parameters<typeof client.beta.messages.stream>[0]).finalMessage()) as unknown as ClaudeMessage;
  // Everything ever paid for into this folder counts, a read later deleted included.
  const ledger = join(out!, "spend.json");
  const spends: { read: string; aud: number }[] = existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : [];
  const spent = () => spends.reduce((t, s) => t + s.aud, 0);
  const pay = (j: Job, aud: number) => {
    spends.push({ read: `${j.council.key}-${j.read.key}`, aud });
    writeFileSync(ledger, JSON.stringify(spends, null, 1));
  };
  const todo = await Promise.all(
    jobs.filter((j) => !load(j)).map(async (j) => {
      const bytes = await keepPages(opened.get(j.file)!.bytes, j.pages);
      const request = councilRequest({ type: j.read.type, title: j.read.title, zone: j.council.zone, pages: j.pages.length }, Buffer.from(bytes).toString("base64"));
      const { model, system, messages } = request;
      const tokens = (await client.beta.messages.countTokens({ model, system, messages } as unknown as Parameters<typeof client.beta.messages.countTokens>[0])).input_tokens;
      return { j, request, tokens, worst: councilWorstAud(tokens, RATE), name: `${j.council.key} ${j.read.key}` };
    }),
  );
  console.log("");
  // Reads run side by side, each only once its worst case fits beside what's spent and what's still running.
  const running = new Map<string, { worst: number; done: Promise<void> }>();
  const reserved = () => [...running.values()].reduce((t, r) => t + r.worst, 0);
  const problems: string[] = [];
  const read = async ({ j, request, worst, name }: (typeof todo)[number]) => {
    const started = Date.now();
    try {
      const r = await readCouncil(send, request);
      const { usd } = costUsd(r.usage);
      pay(j, toAud(usd, RATE));
      writeFileSync(r.answer ? j.saved! : `${j.saved!}.failed`, JSON.stringify({ version: COUNCIL_PROMPT_VERSION, model: r.model, pages: j.pages, usd, answer: r.answer, error: r.error } satisfies Saved, null, 1));
      console.log(`${name}: answered by ${r.model} in ${Math.round((Date.now() - started) / 1000)} s; repair: ${r.repair}; ${r.usage.byModel.reduce((t, m) => t + m.outputTokens, 0).toLocaleString("en-AU")} tokens out; US$${usd.toFixed(4)} (A$${toAud(usd, RATE).toFixed(2)}).${r.error ? ` Error: ${r.error}` : ""}`);
      if (r.error) problems.push(`${name}: ${r.error}`);
    } catch (e) {
      // A call that broke off may still be charged, so it counts at its worst case.
      pay(j, worst);
      problems.push(`${name}: ${e instanceof Error ? e.message : "the call failed"} (counted as A$${worst.toFixed(2)})`);
    } finally {
      running.delete(name);
    }
  };
  for (const t of todo) {
    while (running.size >= 4 || (running.size && spent() + reserved() + t.worst > LIMIT_AUD)) await Promise.race([...running.values()].map((r) => r.done));
    if (spent() + t.worst > LIMIT_AUD) {
      problems.push(`${t.name}: not read, as it could take the total past A$${LIMIT_AUD}`);
      continue;
    }
    console.log(`${t.name}: ${t.tokens.toLocaleString("en-AU")} tokens in; worst case A$${t.worst.toFixed(2)}.`);
    // Registered before it can finish, so its reservation is always released.
    const entry = { worst: t.worst, done: Promise.resolve() };
    running.set(t.name, entry);
    entry.done = read(t);
  }
  await Promise.all([...running.values()].map((r) => r.done));
  for (const p of problems) console.log(`✖ ${p}`);
  console.log(`\nTotal: A$${spent().toFixed(2)}. Compare with the Console.`);
} else if (!values.compare) {
  console.log("\nNothing was sent. Reading these spends money on the staging Anthropic workspace: re-run with --out <folder> --confirm-spend once the owner has approved it.");
  process.exit(0);
}

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
for (const council of councils) {
  const mine = jobs.filter((j) => j.council === council);
  const missing = mine.filter((j) => !load(j)?.answer);
  if (missing.length) {
    console.log(`\n${council.key}: no saved answer for ${missing.map((j) => j.read.key).join(", ")}, so no comparison.`);
    continue;
  }
  const checked = mine.map((j) => {
    const s = load(j)!;
    // The pages it was read with, in case the list has changed since.
    return { j, ...validateCouncil(s.answer, { read: { type: j.read.type, title: j.read.title, zone: council.zone, pages: s.pages.length }, pages: s.pages, texts: j.texts }) };
  });
  const hand = packById(council.pack)!;
  const found = combine(checked.map((c) => c.output));
  const draft = assembleDraft(found, { id: `DRAFT-${council.key}`, name: council.name, lep: council.lep, zone: council.zone, today, hpc: hand.contributions.find((c) => c.id === "hpc") ?? null });
  const problems = packIssues(draft.pack, [...PACKS.map((p) => p.id), draft.pack.id]);
  const report = compareWithPack(hand, council.known, found);
  const seeded = (["nearby", "swapped"] as const).map((how) => {
    const each = mine.map((j) => {
      const s = load(j)!;
      const ctx = { read: { type: j.read.type, title: j.read.title, zone: council.zone, pages: s.pages.length }, pages: s.pages, texts: j.texts };
      const [r, l] = [seedErrors(s.answer as Parameters<typeof seedErrors>[0], ctx, how), seedLevyErrors(s.answer as Parameters<typeof seedLevyErrors>[0], ctx, how)];
      return { tried: r.tried + l.tried, caught: r.caught + l.caught, published: [...r.published, ...l.published], unnamed: [...r.unnamed, ...l.unnamed] };
    });
    const sum = (k: "tried" | "caught") => each.reduce((t, e) => t + e[k], 0);
    const [published, unnamed] = [each.flatMap((e) => e.published), each.flatMap((e) => e.unnamed)];
    return `- ${how === "nearby" ? "Figures moved by 10% or half" : "Figures swapped for another one in the same quote"}: ${sum("caught")} of ${sum("tried")} flagged; ${published.length} would have been published${published.length ? ` (${published.join("; ")})` : ""}${unnamed.length ? `; ${unnamed.length} still exceptions, for another reason (${unnamed.join("; ")})` : ""}.`;
  });
  const notes = [
    `\n## If published under the exceptions-only rule\n\n${reviewText(reviewOf(found, [...new Set(mine.map((j) => j.read.type))]))}`,
    `## Planted errors\n\n${seeded.join("\n")}`,
    `\n## Checks on the reading\n`,
    `- Draft pack: ${draft.pack.rules.length} rules; ${problems.length ? `problems: ${problems.join("; ")}` : "passes the same checks as the built-in packs"}.`,
    ...checked.flatMap((c) => [...c.issues.map((i) => `- ${c.j.read.key}: ${i}`), ...c.output.elsewhere.map((e) => `- ${c.j.read.key} points elsewhere: ${e}`), ...(c.output.unreadable.length ? [`- ${c.j.read.key}: couldn't read page ${c.output.unreadable.join(", ")}`] : [])]),
    `- Nothing found for: ${draft.pack.gaps.join("; ") || "none"}.`,
  ].join("\n");
  const body = `${reportText(`${council.name}: read against the hand-built pack`, report)}${notes}\n`;
  writeFileSync(join(out!, `${council.key}-comparison.md`), body);
  writeFileSync(join(out!, `${council.key}-draft-pack.json`), JSON.stringify(draft.pack, null, 2));
  console.log(`\n${body}`);
}
