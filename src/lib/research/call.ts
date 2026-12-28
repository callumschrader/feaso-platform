/**
 * One Claude research call (Phase 5c-2): the request settings, and the loop
 * that resumes a paused server-tool turn. The function that actually calls
 * the API is passed in (ClaudeFn): the app passes the SDK (client.server.ts),
 * the live check its own SDK client, tests a replay of recorded responses.
 * The app and the live check both go through runCall, so they handle errors
 * the same way. Pure apart from that function.
 *
 * Owner decisions (5c): claude-opus-5-5 at medium effort, web search and web
 * fetch, refusal fallback on ("default") and logged. Between continuations
 * the cost so far is checked against the reservation, so a run never spends
 * past what was reserved for it.
 *
 * Answer format (5c-2.2): plain JSON, its format written into the cached
 * system prompt and checked in code. If a request ever asks the API to
 * enforce the schema (structured: true) and the API refuses it, the call is
 * retried once without. If the answer isn't valid JSON or doesn't have the
 * format's shape, ONE repair request asks for the corrected JSON (no new
 * research); if that fails too, the call fails cleanly with its usage, so
 * the run is settled at its actual cost.
 */
import { costUsd, NO_USAGE, addUsage, type CallUsage } from "../spend/pricing.ts";
import { schemaFor, systemPrompt, SYSTEM_PROMPTS, userMessage, type CallKind, type PromptInput } from "./prompt.ts";
import { answerText, extractJson, SKIPPED_DOMAINS, usageOf, usedFallback, type ClaudeMessage } from "./transcript.ts";
import { shapeProblems } from "./validate.ts";

export const RESEARCH_MODEL = "claude-opus-5-5";
export const PASTE_MODEL = "claude-sonnet-5-5";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Search and fetch budgets per call (part 4: planning and sales run side by side, 35 searches and 25 fetches in all). */
export const CALL_LIMITS: Record<CallKind, { searches: number; fetches: number }> = {
  planning: { searches: 15, fetches: 10 },
  sales: { searches: 20, fetches: 15 },
};
/** The planning call's budget where a rule pack covers the site: no LEP research to do (5c-2.8). */
export const PACK_PLANNING_LIMITS = { searches: 10, fetches: 12 };
export const MAX_FETCH_TOKENS = 20_000;
export const MAX_CONTINUATIONS = 3;
export const MAX_TOKENS = 32_000;

/** The request body (Messages API, beta: refusal fallback). */
export type ClaudeRequest = Record<string, unknown> & { model: string; messages: { role: "user" | "assistant"; content: unknown }[] };

/** Sends one request and returns the final message (streamed by the real client). */
export type ClaudeFn = (req: ClaudeRequest) => Promise<ClaudeMessage>;

export type CallSettings = {
  model?: string;
  effort?: "low" | "medium" | "high";
  /** Ask the API to enforce OUTPUT_SCHEMA. Off: the API refused it as too large (9 Dec 2026). */
  structured?: boolean;
};

export function researchRequest(input: PromptInput, s: CallSettings = {}, kind: CallKind = "planning"): ClaudeRequest {
  const limits = kind === "planning" && input.pack ? PACK_PLANNING_LIMITS : CALL_LIMITS[kind];
  return {
    model: s.model ?? RESEARCH_MODEL,
    max_tokens: MAX_TOKENS,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    // Fixed system prompt (with the answer format), cached across runs.
    system: [{ type: "text", text: systemPrompt(kind, !!input.pack), cache_control: { type: "ephemeral" } }],
    output_config: { effort: s.effort ?? "medium", ...(s.structured ? { format: { type: "json_schema", schema: schemaFor(kind) } } : {}) },
    tools: [
      {
        type: "web_search_20260318",
        name: "web_search",
        max_uses: limits.searches,
        blocked_domains: [...SKIPPED_DOMAINS],
        user_location: { type: "approximate", country: "AU", region: "New South Wales", city: "Sydney", timezone: "Australia/Sydney" },
      },
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: limits.fetches, blocked_domains: [...SKIPPED_DOMAINS], max_content_tokens: MAX_FETCH_TOKENS },
    ],
    messages: [{ role: "user", content: userMessage(input, kind, limits) }],
  };
}

/** The API refused to enforce the output schema (e.g. "The compiled grammar is too large"). */
export function isFormatRefusal(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  const status = (e as { status?: unknown } | null)?.status;
  return (status === undefined || status === 400) && /grammar|output_config|json_schema|strict tools|format/i.test(msg);
}

export function repairMessage(problems: string[]): string {
  return `Your last reply couldn't be used: ${problems.join("; ")}. Don't search or fetch again. Reply with only the corrected JSON object in the answer format from your instructions, nothing before or after it.`;
}

export type CallOutcome = {
  messages: ClaudeMessage[];
  usage: CallUsage;
  /** The model that produced the answer (the fallback's, if it served the end). */
  model: string;
  fallbackModel: string | null;
  stopReason: string | null;
  answer: unknown;
  /** Why there's no usable answer, if there isn't one. */
  error: string | null;
  /** The API was asked to enforce the schema, refused, and the call went on without. */
  formatRetried: boolean;
  /** A repair request was sent (and whether it produced a usable answer). */
  repair: "none" | "ok" | "failed";
};

/** A thrown ClaudeFn error, with the usage so far attached. */
export class CallError extends Error {
  readonly usage: CallUsage;
  readonly model: string;
  constructor(message: string, usage: CallUsage, model: string) {
    super(message);
    this.usage = usage;
    this.model = model;
  }
}

/** The kind of call a request is (by its system prompt). */
export function kindOf(req: ClaudeRequest): CallKind {
  const text = (req.system as { text?: string }[] | undefined)?.[0]?.text;
  return text === SYSTEM_PROMPTS.sales ? "sales" : "planning";
}

/** Why an answer can't be used ([] if it can), and the parsed answer. */
function readAnswer(msg: ClaudeMessage, shape: (a: unknown) => string[]): { answer: unknown; problems: string[] } {
  const answer = extractJson(answerText(msg));
  if (!answer) return { answer: null, problems: ["it wasn't valid JSON"] };
  return { answer, problems: shape(answer) };
}

/**
 * Runs the call, resuming `pause_turn` up to MAX_CONTINUATIONS times while
 * the cost so far (US$) stays under `limitUsd`, then repairs an unusable
 * answer once. Never throws for an API answer it can read; a thrown ClaudeFn
 * error propagates as a CallError with the usage so far. `shape` says why an
 * answer can't be used: the research calls' own, unless the caller has another.
 */
export async function runCall(claude: ClaudeFn, request: ClaudeRequest, limitUsd: number, shape: (a: unknown) => string[] = (a) => shapeProblems(a, kindOf(request))): Promise<CallOutcome> {
  const messages: ClaudeMessage[] = [];
  let usage = NO_USAGE;
  let container: string | null = null;
  let req = request;
  let formatRetried = false;

  const send = async (convo: ClaudeRequest["messages"]): Promise<ClaudeMessage> => {
    for (;;) {
      try {
        const msg = await claude({ ...req, messages: convo, ...(container ? { container } : {}) });
        messages.push(msg);
        usage = addUsage(usage, usageOf(msg));
        if (msg.container?.id) container = msg.container.id;
        return msg;
      } catch (e) {
        // Same handling in the app and the live check: drop the enforced schema once and retry.
        const cfg = req.output_config as { format?: unknown } | undefined;
        if (!formatRetried && cfg?.format && isFormatRefusal(e)) {
          formatRetried = true;
          const { format: _drop, ...rest } = cfg as Record<string, unknown>;
          void _drop;
          req = { ...req, output_config: rest };
          continue;
        }
        throw new CallError(e instanceof Error ? e.message : "Claude call failed", usage, messages.at(-1)?.model ?? req.model);
      }
    }
  };

  /** Sends, then resumes paused turns within the limits. Returns the conversation and the last message. */
  const converse = async (convo: ClaudeRequest["messages"]) => {
    let msg = await send(convo);
    for (let i = 0; i < MAX_CONTINUATIONS && msg.stop_reason === "pause_turn" && costUsd(usage).usd < limitUsd; i++) {
      // Resume: the paused response goes back unchanged as the assistant turn.
      convo = [...convo, { role: "assistant", content: msg.content }];
      msg = await send(convo);
    }
    return { convo: [...convo, { role: "assistant" as const, content: msg.content }], last: msg };
  };

  const first = await converse(req.messages);
  const convo = first.convo;
  let last = first.last;
  const done = (over: Partial<CallOutcome>): CallOutcome => ({
    messages,
    usage,
    model: last.model,
    fallbackModel: messages.map(usedFallback).find((m) => m) ?? null,
    stopReason: last.stop_reason,
    answer: null,
    error: null,
    formatRetried,
    repair: "none",
    ...over,
  });

  if (last.stop_reason === "refusal") return done({ error: "Claude declined the request." });
  if (last.stop_reason === "pause_turn") return done({ error: costUsd(usage).usd >= limitUsd ? "Stopped at the run's spending limit." : "Stopped after too many continuations." });

  let read = last.stop_reason === "max_tokens" ? { answer: null, problems: ["it was cut off before the end"] } : readAnswer(last, shape);
  if (!read.problems.length) return done({ answer: read.answer });

  // One repair attempt, if there's budget left for it.
  if (costUsd(usage).usd >= limitUsd) return done({ error: `The answer couldn't be used (${read.problems.join("; ")}), and the run reached its spending limit.` });
  ({ last } = await converse([...convo, { role: "user", content: repairMessage(read.problems) }]));
  if (last.stop_reason === "refusal") return done({ error: "Claude declined the request.", repair: "failed" });
  read = last.stop_reason === "max_tokens" ? { answer: null, problems: ["it was cut off before the end"] } : readAnswer(last, shape);
  if (read.problems.length) return done({ error: `The answer couldn't be used, even after one repair attempt (${read.problems.join("; ")}).`, repair: "failed" });
  return done({ answer: read.answer, repair: "ok" });
}
