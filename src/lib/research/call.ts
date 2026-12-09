/**
 * One Claude research call (Phase 5c-2): the request settings, and the loop
 * that resumes a paused server-tool turn. The function that actually calls
 * the API is passed in (ClaudeFn): the app passes the SDK (client.server.ts),
 * tests a replay of recorded responses. Pure apart from that function.
 *
 * Owner decisions (5c): claude-opus-5-5 at medium effort, web search and web
 * fetch, refusal fallback on ("default") and logged. Between continuations
 * the cost so far is checked against the reservation, so a run never spends
 * past what was reserved for it.
 */
import { costUsd, NO_USAGE, addUsage, type CallUsage } from "../spend/pricing.ts";
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, userMessage, type PromptInput } from "./prompt.ts";
import { answerText, extractJson, usageOf, usedFallback, type ClaudeMessage } from "./transcript.ts";

export const RESEARCH_MODEL = "claude-opus-5-5";
export const PASTE_MODEL = "claude-sonnet-5-5";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
export const MAX_SEARCHES = 25;
export const MAX_FETCHES = 15;
export const MAX_FETCH_TOKENS = 20_000;
export const MAX_CONTINUATIONS = 3;
export const MAX_TOKENS = 32_000;

/** The request body (Messages API, beta: refusal fallback). */
export type ClaudeRequest = Record<string, unknown> & { model: string; messages: { role: "user" | "assistant"; content: unknown }[] };

/** Sends one request and returns the final message (streamed by the real client). */
export type ClaudeFn = (req: ClaudeRequest) => Promise<ClaudeMessage>;

export type CallSettings = { model?: string; effort?: "low" | "medium" | "high"; structured?: boolean };

export function researchRequest(input: PromptInput, s: CallSettings = {}): ClaudeRequest {
  return {
    model: s.model ?? RESEARCH_MODEL,
    max_tokens: MAX_TOKENS,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    // Fixed system prompt, cached across runs.
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    output_config: { effort: s.effort ?? "medium", ...(s.structured === false ? {} : { format: { type: "json_schema", schema: OUTPUT_SCHEMA } }) },
    tools: [
      {
        type: "web_search_20260318",
        name: "web_search",
        max_uses: MAX_SEARCHES,
        user_location: { type: "approximate", country: "AU", region: "New South Wales", city: "Sydney", timezone: "Australia/Sydney" },
      },
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: MAX_FETCHES, max_content_tokens: MAX_FETCH_TOKENS },
    ],
    messages: [{ role: "user", content: userMessage(input) }],
  };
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
};

/**
 * Runs the call, resuming `pause_turn` up to MAX_CONTINUATIONS times while
 * the cost so far (US$) stays under `limitUsd`. Never throws for an API
 * answer it can read; a thrown ClaudeFn error propagates with the usage so
 * far attached (`CallError`).
 */
export class CallError extends Error {
  readonly usage: CallUsage;
  readonly model: string;
  constructor(message: string, usage: CallUsage, model: string) {
    super(message);
    this.usage = usage;
    this.model = model;
  }
}

export async function runCall(claude: ClaudeFn, req: ClaudeRequest, limitUsd: number): Promise<CallOutcome> {
  const messages: ClaudeMessage[] = [];
  let usage = NO_USAGE;
  let convo = [...req.messages];
  let container: string | null = null;
  let last: ClaudeMessage | null = null;
  for (let i = 0; i <= MAX_CONTINUATIONS; i++) {
    let msg: ClaudeMessage;
    try {
      msg = await claude({ ...req, messages: convo, ...(container ? { container } : {}) });
    } catch (e) {
      throw new CallError(e instanceof Error ? e.message : "Claude call failed", usage, last?.model ?? req.model);
    }
    messages.push(msg);
    usage = addUsage(usage, usageOf(msg));
    last = msg;
    if (msg.container?.id) container = msg.container.id;
    if (msg.stop_reason !== "pause_turn") break;
    if (i === MAX_CONTINUATIONS) break;
    if (costUsd(usage).usd >= limitUsd) break;
    // Resume: the paused response goes back unchanged as the assistant turn.
    convo = [...convo, { role: "assistant", content: msg.content }];
  }
  const fallbackModel = messages.map(usedFallback).find((m) => m) ?? null;
  const out: CallOutcome = { messages, usage, model: last!.model, fallbackModel, stopReason: last!.stop_reason, answer: null, error: null };
  if (last!.stop_reason === "refusal") return { ...out, error: "Claude declined the request." };
  if (last!.stop_reason === "pause_turn") return { ...out, error: costUsd(usage).usd >= limitUsd ? "Stopped at the run's spending limit." : "Stopped after too many continuations." };
  if (last!.stop_reason === "max_tokens") return { ...out, error: "The answer was cut off (too long)." };
  const answer = extractJson(answerText(last!));
  if (!answer) return { ...out, error: "The answer wasn't valid JSON." };
  return { ...out, answer };
}
