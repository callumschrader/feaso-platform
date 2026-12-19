/**
 * LIVE CHECK — SPENDS MONEY. Run by hand only, with the owner's go-ahead;
 * never part of npm test or test:e2e.
 *
 *   npm run live:claude -- --confirm-spend                 Opus 5.5, then Sonnet 5.5
 *   npm run live:claude -- --confirm-spend --record        also save sanitised fixtures
 *   npm run live:claude -- --confirm-spend --org <uuid>    also reserve/settle in the
 *                                                          STAGING spend ledger for that org
 *   npm run live:claude -- --confirm-spend --opus-only
 *   … --limit-usd 2.6    stop resuming at this much per run (default 5)
 *   … --out <folder>     save the raw responses and a report (outside the repo)
 *
 * What it does: runs the planning lookup for 43 Prince Edward Ave, Earlwood
 * (free, public NSW services) and the suburbs near it, then the Claude
 * research exactly as the app makes it (src/lib/research/split.ts: the
 * planning and sales calls side by side, current prompt, and the rule pack), on claude-opus-5-5
 * at medium effort and then on claude-sonnet-5-5 for comparison. Each answer
 * goes through the app's checks (validate.ts) and the run's actual cost is
 * reported from its usage. Nothing is written to any site.
 *
 * Guards: refuses without --confirm-spend; reads .env.test.local only (the
 * STAGING key and project) and refuses if it points at production; stops
 * before the Sonnet run if the Opus run cost more than the limit (US$5 unless --limit-usd); each call stops
 * resuming once it reaches half of it. The Anthropic Console limit on the staging
 * workspace (US$10/month) is the backstop.
 *
 * Each answer is plain JSON in the format written into its system prompt:
 * the API refused the enforced schema as too large (5c-2.2).
 * runCall handles that refusal and makes one repair attempt, as in the app.
 *
 * Paste extraction (5c-3) gets its own synthetic check when it's built.
 */
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import type { FetchFn } from "../src/lib/planning/arcgis.ts";
import { interpret } from "../src/lib/planning/interpret.ts";
import { lookUpPlanning } from "../src/lib/planning/lookup.ts";
import { CALL_LIMITS, PACK_PLANNING_LIMITS, type ClaudeFn } from "../src/lib/research/call.ts";
import { runResearchCalls, type SplitResult } from "../src/lib/research/split.ts";
import { nearbySuburbs } from "../src/lib/research/suburbs.ts";
import { isSkippedSite, seenSources, toolActivity, type ClaudeMessage } from "../src/lib/research/transcript.ts";
import { validateOutput } from "../src/lib/research/validate.ts";
import { packForResearch } from "../src/lib/sites/pack-proposals.ts";
import { settleConstraints } from "../src/lib/sites/lookup-constraints.ts";
import { planningForPrompt } from "../src/lib/sites/research-run.ts";
import type { SiteBundle } from "../src/lib/sites/types.ts";
import { releaseSpend, reserveSpend, settleSpend } from "../src/lib/spend/ledger.ts";
import { costUsd, RESERVE_AUD, toAud } from "../src/lib/spend/pricing.ts";

const { values } = parseArgs({
  options: {
    "confirm-spend": { type: "boolean", default: false },
    record: { type: "boolean", default: false },
    "opus-only": { type: "boolean", default: false },
    org: { type: "string" },
    "limit-usd": { type: "string", default: "5" },
    out: { type: "string" },
  },
});

const ADDRESS = "43 Prince Edward Ave, Earlwood";
const RATE = 1.55;
const STOP_USD = Number(values["limit-usd"]);
const RUNS = [
  { model: "claude-opus-5-5", slug: "opus" },
  ...(values["opus-only"] ? [] : [{ model: "claude-sonnet-5-5", slug: "sonnet" }]),
];

function fail(m: string): never {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
}

console.log(`Live Claude research check: ${ADDRESS}, ${RUNS.map((r) => r.model).join(" then ")}, medium effort; planning and sales calls side by side.`);
console.log(`Worst case: up to US$${STOP_USD} per run (stops resuming at that point; a single request can run past it), so about US$${(STOP_USD * RUNS.length).toFixed(0)} in all. Typical: well under US$2 per run.`);
if (!values["confirm-spend"]) fail("This spends money on the staging Anthropic workspace. Re-run with --confirm-spend once the owner has approved it.");

if (!(STOP_USD > 0 && STOP_USD <= 5)) fail("--limit-usd must be more than 0 and at most 5.");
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
// The site's product as the app tells the research (4 bedrooms, 3 bathrooms, 154 m² each).
const PRODUCT = { beds: 4, baths: 3, gfaEach: 154 };
const suburbs = lookup.address.point ? await nearbySuburbs(live, lookup.address.point, lookup.address.matched) : null;
console.log(`Suburbs: ${suburbs?.own ?? "—"}; nearby ${suburbs?.nearby.join(", ") || "none"}.`);
const input = { address: ADDRESS, devType: "duplex" as const, today, planning: planningForPrompt({ lookup, found }), product: PRODUCT, suburbs };
// The rule pack and the Portal's values, as the app passes them: a side-by-side Torrens duplex.
const site = { scenario: { dev_type: "duplex", product: { title: "Torrens", type: "Attached side-by-side" } }, site: { address: ADDRESS, zone: null, site_area_m2: null } } as unknown as Pick<SiteBundle, "scenario" | "site">;
const pack = packForResearch(found, site, lookup.property?.areaM2 ?? null, today);
const portal = { zone: found.zone?.value ?? null, maxFSR: found.maxFSR?.value ?? null, maxHt: found.maxHt?.value ?? null, minSub: found.minSub?.value ?? null };
const lim = pack ? PACK_PLANNING_LIMITS : CALL_LIMITS.planning;
console.log(`Rule pack: ${pack?.brief.id ?? "none"}; planning budget ${lim.searches} searches, ${lim.fetches} fetches.`);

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

type Row = { model: string; ms: number; split: SplitResult | null; usd: number; error: string | null };
const rows: Row[] = [];

for (const r of RUNS) {
  console.log(`\n— ${r.model} —`);
  const reservation = secret ? await reserveSpend(secret, { orgId: values.org!, siteId: null, runId: null, userId: ledgerUser!, kind: "research", amountAud: RESERVE_AUD.research }) : null;
  if (reservation && !reservation.ok) fail(`Staging ledger refused the reservation (${reservation.refused ? "budget" : reservation.error}).`);
  const t0 = Date.now();
  // The same two calls, answer formats, retry and repair as the app (runResearchCalls → runCall).
  const split = await runResearchCalls(claude, { ...input, pack: pack?.brief ?? null }, { model: r.model }, STOP_USD);
  const usd = costUsd(split.usage).usd;
  if (reservation?.ok) {
    // Settled at the actual cost whenever anything was used; released only if nothing was.
    if (split.planning.called || split.sales.called) await settleSpend(secret!, reservation.usageId, split.model, split.usage, RATE);
    else await releaseSpend(secret!, reservation.usageId);
  }
  rows.push({ model: r.model, ms: Date.now() - t0, split, usd, error: split.answer ? (split.issues.join(" ") || null) : split.issues.join(" ") || "no answer" });

  for (const c of [split.planning, split.sales]) {
    const o = c.outcome;
    console.log(`  ${c.kind}: ${o ? `stop ${o.stopReason}; requests ${o.messages.length}; fallback ${o.fallbackModel ?? "none"}; repair ${o.repair}; searches ${o.usage.searches}, fetches ${o.usage.fetches}` : "no outcome"}${c.error ? `; error: ${c.error}` : ""}`);
  }
  for (const m of split.usage.byModel) console.log(`  ${m.model}: input ${m.inputTokens}, output ${m.outputTokens}, cache read ${m.cacheReadTokens}, cache write ${m.cacheWriteTokens}`);
  const seen = seenSources(split.messages);
  console.log(`  pages opened ${seen.opened.size}, search results ${seen.searched.size}`);
  console.log(`  cost US$${usd.toFixed(4)} = A$${toAud(usd, RATE).toFixed(2)} at ${RATE}`);
  const v = split.answer ? validateOutput(split.answer, seen, today, portal, PRODUCT, !!pack) : null;
  if (v) {
    v.output.constraints = settleConstraints(v.output.constraints, lookup, found);
    const c = v.output.controls;
    console.log(`  controls kept: ${Object.entries(c).map(([k, x]) => `${k}=${x!.value}`).join(", ") || "none"}`);
    console.log(`  sales kept: ${v.output.sales.length} (${v.output.sales.filter((s) => s.seenIn === "opened").length} opened); near misses ${v.output.nearMisses.length}; constraints ${v.output.constraints.length}; gaps ${v.output.gaps.length}; left out by the checks ${v.issues.length}`);
    for (const i of v.issues) console.log(`    · ${i}`);
  }
  for (const c of [split.planning, split.sales]) {
    const msgs = c.outcome?.messages ?? [];
    const act = toolActivity(msgs);
    console.log(`  ${c.kind} (US$${costUsd(c.usage).usd.toFixed(4)}) searches: ${act.queries.join(" | ")}`);
    for (const s of seenSources(msgs).list.filter((x) => x.how === "opened")) console.log(`    opened ${isSkippedSite(s.url) ? "(BLOCKED SITE) " : ""}${s.url}`);
    for (const f of act.failedFetches) console.log(`    ${f.error}: ${f.url}`);
  }
  if (v) {
    for (const d of v.output.dcp) console.log(`  DCP ${d.control}: ${d.value} <${d.sourceUrl}>`);
    for (const x of v.output.constraints) console.log(`  constraint ${x.item}: ${x.status} (${x.from ?? "web"}); ${x.note} <${x.sourceUrl ?? ""}>`);
    for (const g of [...(pack?.gaps ?? []), ...v.output.gaps]) console.log(`  gap ${g}`);
  }
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, `${r.slug}.json`), JSON.stringify({ usd, planning: split.planning, sales: split.sales, checked: v }, null, 1));
  }
  if (values.record) {
    mkdirSync("src/lib/research/fixtures", { recursive: true });
    const file = `src/lib/research/fixtures/earlwood-live-${r.slug}.json`;
    const responses = { planning: (split.planning.outcome?.messages ?? []).map(sanitise), sales: (split.sales.outcome?.messages ?? []).map(sanitise) };
    writeFileSync(file, JSON.stringify({ synthetic: false, recordedAt: new Date().toISOString(), address: ADDRESS, devType: "duplex", today, model: r.model, responses }, null, 2) + "\n");
    console.log(`  recorded ${file}`);
  }

  if (r.slug === "opus" && usd > STOP_USD) {
    console.log(`\nOpus run cost US$${usd.toFixed(2)}, over US$${STOP_USD}: stopping before the comparison run.`);
    break;
  }
}

console.log("\nSide by side:");
console.log(["model".padEnd(20), "time".padStart(7), "US$".padStart(8), "A$".padStart(7), "searches".padStart(9), "fetches".padStart(8), "  result"].join(""));
for (const r of rows) {
  const u = r.split?.usage;
  console.log(
    [r.model.padEnd(20), `${Math.round(r.ms / 1000)}s`.padStart(7), r.usd.toFixed(4).padStart(8), toAud(r.usd, RATE).toFixed(2).padStart(7), String(u?.searches ?? 0).padStart(9), String(u?.fetches ?? 0).padStart(8), `  ${r.error ?? "ok"}`].join(""),
  );
}
const total = rows.reduce((a, r) => a + r.usd, 0);
console.log(`\nTotal: US$${total.toFixed(4)} (A$${toAud(total, RATE).toFixed(2)}). Check it against the Anthropic Console (staging workspace).`);
