/**
 * One read of a council document (Package D5a): the request and its worst
 * case. The loop, with its one repair, is the documents' own (readWith).
 * Pure, tested.
 */
import { readWith } from "../documents/call.ts";
import { FALLBACK_BETA, type CallOutcome, type ClaudeFn, type ClaudeRequest } from "../research/call.ts";
import { MODEL_PRICES_USD_PER_MTOK, toAud } from "../spend/pricing.ts";
import { COUNCIL_PROMPT, councilUserText, type CouncilRead } from "./prompt.ts";
import { councilShapeProblems } from "./validate.ts";

export const COUNCIL_MODEL = "claude-opus-5-6";
/** Thinking counts towards it; a long chapter's answer is about 10,000. */
export const COUNCIL_MAX_TOKENS = 24_000;
/** Pages in one read, so an answer fits the server's 300 seconds. */
export const MAX_COUNCIL_PAGES = 40;

export function councilRequest(read: CouncilRead, base64: string): ClaudeRequest {
  return {
    model: COUNCIL_MODEL,
    max_tokens: COUNCIL_MAX_TOKENS,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    system: [{ type: "text", text: COUNCIL_PROMPT }],
    output_config: { effort: "medium" },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
          { type: "text", text: councilUserText(read) },
        ],
      },
    ],
  };
}

/** The most a read can cost (A$, rounded up to 10 cents): the call, then one repair that sends everything again. */
export function councilWorstAud(inputTokens: number, rate: number): number {
  const p = MODEL_PRICES_USD_PER_MTOK[COUNCIL_MODEL];
  const out = COUNCIL_MAX_TOKENS;
  return Math.ceil(toAud((2 * inputTokens * p.input + out * p.input + 2 * out * p.output) / 1e6, rate) * 10) / 10;
}

export const readCouncil = (send: ClaudeFn, request: ClaudeRequest): Promise<CallOutcome> => readWith(send, request, councilShapeProblems);
