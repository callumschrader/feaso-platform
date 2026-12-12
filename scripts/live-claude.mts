/**
 * LIVE CHECK — SPENDS MONEY. Run by hand only, with the owner's go-ahead;
 * never part of npm test or test:e2e.
 *
 *   npm run live:claude -- --confirm-spend                 Opus 5.5, then Sonnet 5.5
 *   npm run live:claude -- --confirm-spend --record        also save sanitised fixtures
 *   npm run live:claude -- --confirm-spend --org <uuid>    also reserve/settle in the
 *                                                          STAGING spend ledger for that org
 *   npm run live:claude -- --confirm-spend --opus-only
 *
 * What it does: runs the planning lookup for 43 Prince Edward Ave, Earlwood
 * (free, public NSW services), then the Claude research call exactly as the
 * app builds it (src/lib/research/call.ts), on claude-opus-5-5 at medium
 * effort and then on claude-sonnet-5-5 for comparison. Each answer goes
 * through the app's checks (validate.ts) and the run's actual cost is
 * reported from its usage. Nothing is written to any site.
 *
 * Guards: refuses without --confirm-spend; reads .env.test.local only (the
 * STAGING key and project) and refuses if it points at production; stops
 * before the Sonnet run if the Opus run cost more than US$5; each run stops
 * resuming once it reaches US$5. The Anthropic Console limit on the staging
 * workspace (US$10/month) is the backstop.
 *
 * The answer is plain JSON in the format written into the system prompt
 * (prompt version 5c-2.2): the API refused the enforced schema as too large.
 * runCall handles that refusal and makes one repair attempt, as in the app.
 *
 * Paste extraction (5c-3) gets its own synthetic check when it's built.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import type { FetchFn } from "../src/lib/planning/arcgis.ts";
import { interpret } from "../src/lib/planning/interpret.ts";
import { lookUpPlanning } from "../src/lib/planning/lookup.ts";
import { CallError, researchRequest, runCall, type CallOutcome, type ClaudeFn } from "../src/lib/research/call.ts";
import { seenSources, type ClaudeMessage } from "../src/lib/research/transcript.ts";
import { validateOutput } from "../src/lib/research/validate.ts";
import { planningForPrompt } from "../src/lib/sites/research-run.ts";
import { releaseSpend, reserveSpend, settleSpend } from "../src/lib/spend/ledger.ts";
import { costUsd, RESERVE_AUD, toAud } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({
  options: {
    "confirm-spend": { type: "boolean", default: false },
    record: { type: "boolean", default: false },
    "opus-only": { type: "boolean", default: false },
    org: { type: "string" },
  },
});

const ADDRESS = "43 Prince Edward Ave, Earlwood";
const RATE = 1.55;
const STOP_USD = 5;
const RUNS = [
  { model: "claude-opus-5-5", slug: "opus" },
  ...(values["opus-only"] ? [] : [{ model: "claude-sonnet-5-5", slug: "sonnet" }]),
];

function fail(m: string): never {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
}

console.log(`Live Claude research check: ${ADDRESS}, ${RUNS.map((r) => r.model).join(" then ")}, medium effort, web search (≤25) and web fetch (≤15).`);
console.log(`Worst case: up to US$${STOP_USD} per run (stops resuming at that point; a single request can run past it), so about US$${(STOP_USD * RUNS.length).toFixed(0)} in all. Typical: well under US$2 per run.`);
if (!values["confirm-spend"]) fail("This spends money on the staging Anthropic workspace. Re-run with --confirm-spend once the owner has approved it.");

const env = parseEnv(readFileSync(".env.test.local", "utf8")) as Record<string, string | undefined>;
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "")?.[1];
if (!ref || ref !== env.SUPABASE_STAGING_PROJECT_REF?.trim() || ref === env.SUPABASE_PRODUCTION_PROJECT_REF?.trim()) fail(".env.test.local must point at the staging project, not production.");
const apiKey = env.ANTHROPIC_API_KEY?.trim();
if (!apiKey) fail("ANTHROPIC_API_KEY (the staging key) is missing from .env.test.local.");

const secret = values.org ? createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
let ledgerUser: string | null = null;
if (secret) {
  const m = await secret.from("memberships").select("user_id").eq("org_id", values.org!).eq("role", "admin").limit(1).maybeSingle();
  if (!m.data) fail(`No Admin found in staging org ${values.org}.`);
  ledgerUser = m.data.user_id as string;
}

// 1. Planning lookup (free).
const live: FetchFn = async (url, init) => {
  const res = await fetch(url, { signal: init?.signal, cache: "no-store" });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text: async () => text };
};
const lookup = await lookUpPlanning(live, ADDRESS);
const found = interpret(lookup.layers, lookup.checkedAt.slice(0, 10), lookup.lmr?.screen ?? null);
console.log(`Planning lookup: ${lookup.address.status}; zone ${found.zone?.value ?? "—"}, height ${found.maxHt?.value ?? "—"}, FSR ${found.maxFSR?.value ?? "not mapped"}.`);
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
const input = { address: ADDRESS, devType: "duplex" as const, today, planning: planningForPrompt({ lookup, found }) };

// 2. Claude, as the app calls it.
const client = new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });
const claude: ClaudeFn = async (req) => (await client.beta.messages.stream(req as unknown as Parameters<typeof client.beta.messages.stream>[0]).finalMessage()) as unknown as ClaudeMessage;

/** Drops page text, encrypted search content and thinking from a recording. */
function sanitise(m: ClaudeMessage): ClaudeMessage {
  const content = m.content.map((b) => {
    if (b.type === "thinking") return { ...b, thinking: "", signature: "redacted" };
    if (b.type === "redacted_thinking") return { ...b, data: "redacted" };
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) return { ...b, content: b.content.map((r: Record<string, unknown>) => ({ ...r, encrypted_content: "x" })) };
    // Code execution (used by the web tools to filter pages): its output is derived from page content.
    if (b.type === "code_execution_tool_result" && b.content && typeof b.content === "object") {
      const c = b.content as Record<string, unknown>;
      return { ...b, content: { ...c, ...("encrypted_stdout" in c ? { encrypted_stdout: "x" } : {}), ...("stdout" in c ? { stdout: "" } : {}), ...("stderr" in c ? { stderr: "" } : {}) } };
    }
    if (b.type === "web_fetch_tool_result" && b.content && typeof b.content === "object") {
      const c = b.content as Record<string, unknown>;
      const doc = (c.content ?? {}) as Record<string, unknown>;
      return { ...b, content: { ...c, content: { ...doc, source: { type: "text", media_type: "text/plain", data: "(page text omitted from the fixture)" } } } };
    }
    return b;
  });
  return { ...m, content };
}

type Row = { model: string; ms: number; outcome: CallOutcome | null; usd: number; error: string | null };
const rows: Row[] = [];

for (const r of RUNS) {
  console.log(`\n— ${r.model} —`);
  const reservation = secret ? await reserveSpend(secret, { orgId: values.org!, siteId: null, runId: null, userId: ledgerUser!, kind: "research", amountAud: RESERVE_AUD.research }) : null;
  if (reservation && !reservation.ok) fail(`Staging ledger refused the reservation (${reservation.refused ? "budget" : reservation.error}).`);
  const t0 = Date.now();
  let outcome: CallOutcome | null = null;
  let error: string | null = null;
  // The same call, answer format, retry and repair as the app (runCall).
  let usage = null as CallOutcome["usage"] | null;
  let usedModel = r.model;
  try {
    outcome = await runCall(claude, researchRequest(input, { model: r.model }), STOP_USD);
    usage = outcome.usage;
    usedModel = outcome.model;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    if (e instanceof CallError && e.usage.byModel.length) {
      usage = e.usage;
      usedModel = e.model;
    }
  }
  const usd = usage ? costUsd(usage).usd : 0;
  if (reservation?.ok) {
    // Settled at the actual cost whenever anything was used; released only if nothing was.
    if (usage) await settleSpend(secret!, reservation.usageId, usedModel, usage, RATE);
    else await releaseSpend(secret!, reservation.usageId);
  }
  const structured = false;
  rows.push({ model: r.model, ms: Date.now() - t0, outcome, usd, error: error ?? outcome?.error ?? null });

  if (outcome) {
    const seen = seenSources(outcome.messages);
    const v = outcome.answer ? validateOutput(outcome.answer, seen, today) : null;
    console.log(`  stop: ${outcome.stopReason}; requests: ${outcome.messages.length}; fallback: ${outcome.fallbackModel ?? "none"}; schema enforced by the API: ${structured ? "yes" : "no"}${outcome.formatRetried ? " (refused, retried without)" : ""}; repair: ${outcome.repair}`);
    for (const m of outcome.usage.byModel) console.log(`  ${m.model}: input ${m.inputTokens}, output ${m.outputTokens}, cache read ${m.cacheReadTokens}, cache write ${m.cacheWriteTokens}`);
    console.log(`  searches ${outcome.usage.searches}, fetches ${outcome.usage.fetches}; pages opened ${seen.opened.size}, search results ${seen.searched.size}`);
    console.log(`  cost US$${usd.toFixed(4)} = A$${toAud(usd, RATE).toFixed(2)} at ${RATE}`);
    if (v) {
      const c = v.output.controls;
      console.log(`  controls kept: ${Object.entries(c).map(([k, x]) => `${k}=${x!.value}`).join(", ") || "none"}`);
      console.log(`  sales kept: ${v.output.sales.length} (${v.output.sales.filter((s) => s.seenIn === "opened").length} opened); constraints ${v.output.constraints.length}; gaps ${v.output.gaps.length}; left out by the checks ${v.issues.length}`);
      for (const i of v.issues) console.log(`    · ${i}`);
    }
    if (values.record) {
      mkdirSync("src/lib/research/fixtures", { recursive: true });
      const file = `src/lib/research/fixtures/earlwood-live-${r.slug}.json`;
      writeFileSync(file, JSON.stringify({ synthetic: false, recordedAt: new Date().toISOString(), address: ADDRESS, devType: "duplex", today, model: r.model, responses: outcome.messages.map(sanitise) }, null, 2) + "\n");
      console.log(`  recorded ${file}`);
    }
  } else console.log(`  failed: ${error}`);

  if (r.slug === "opus" && usd > STOP_USD) {
    console.log(`\nOpus run cost US$${usd.toFixed(2)}, over US$${STOP_USD}: stopping before the comparison run.`);
    break;
  }
}

console.log("\nSide by side:");
console.log(["model".padEnd(20), "time".padStart(7), "US$".padStart(8), "A$".padStart(7), "searches".padStart(9), "fetches".padStart(8), "  result"].join(""));
for (const r of rows) {
  const u = r.outcome?.usage;
  console.log(
    [r.model.padEnd(20), `${Math.round(r.ms / 1000)}s`.padStart(7), r.usd.toFixed(4).padStart(8), toAud(r.usd, RATE).toFixed(2).padStart(7), String(u?.searches ?? 0).padStart(9), String(u?.fetches ?? 0).padStart(8), `  ${r.error ?? "ok"}`].join(""),
  );
}
const total = rows.reduce((a, r) => a + r.usd, 0);
console.log(`\nTotal: US$${total.toFixed(4)} (A$${toAud(total, RATE).toFixed(2)}). Check it against the Anthropic Console (staging workspace).`);
