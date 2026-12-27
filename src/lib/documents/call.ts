/**
 * Reading one document with Claude (Package C1): the request, its worst-case
 * cost, and one repair attempt. Pure apart from the function passed in: the
 * app passes the SDK (research/client.server.ts), tests a replay.
 *
 * The file goes inline in the request, never through the Files API, which
 * keeps files until they're deleted. No tools: nothing in a document can make
 * Claude search, fetch or write anything.
 */
import { CallError, FALLBACK_BETA, type CallOutcome, type ClaudeFn, type ClaudeRequest } from "../research/call.ts";
import { answerText, extractJson, usageOf, usedFallback, type ClaudeMessage } from "../research/transcript.ts";
import { addUsage, MODEL_PRICES_USD_PER_MTOK, NO_USAGE, toAud } from "../spend/pricing.ts";
import type { DocumentKind, DocumentMime } from "./files.ts";
import { APPRAISAL_PROMPT, isMoneyKind, MONEY_PROMPT, moneyPrompt, moneyShapeProblems, moneyUserText } from "./money.ts";
import { DOCUMENT_PROMPT, userText } from "./prompt.ts";
import type { PlanImage } from "./render.ts";
import { SERVICES_MAX_TOKENS, SERVICES_PROMPT, servicesShapeProblems, servicesUserText } from "./services.ts";
import { documentShapeProblems } from "./validate.ts";

export const DOCUMENT_MODEL = "claude-opus-5-5";
export const DOCUMENT_MAX_TOKENS = 16_000;

/** The free token count for a request. */
export type CountFn = (req: ClaudeRequest) => Promise<number>;
export type DocumentClaude = { count: CountFn; send: ClaudeFn };

const maxTokensFor = (kind: DocumentKind): number => (kind === "byda" ? SERVICES_MAX_TOKENS : DOCUMENT_MAX_TOKENS);

/** `plans`: a BYDA response's plan pages again, as sharper images (D4). */
export function documentRequest(kind: DocumentKind, mime: DocumentMime, base64: string, pages: number, plans: readonly PlanImage[] = []): ClaudeRequest {
  const source = { type: "base64", media_type: mime, data: base64 };
  return {
    model: DOCUMENT_MODEL,
    max_tokens: maxTokensFor(kind),
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    // Quotes, term sheets and reports (C2a) have their own prompt; certificates and contracts keep C1's.
    system: [{ type: "text", text: kind === "byda" ? SERVICES_PROMPT : isMoneyKind(kind) ? moneyPrompt(kind) : DOCUMENT_PROMPT }],
    output_config: { effort: "medium" },
    messages: [
      {
        role: "user",
        content: [
          { type: mime === "application/pdf" ? "document" : "image", source },
          ...plans.flatMap((p) => [
            { type: "text", text: `Page ${p.page} of the file again, as a sharper image:` },
            { type: "image", source: { type: "base64", media_type: "image/png", data: p.base64 } },
          ]),
          { type: "text", text: kind === "byda" ? servicesUserText(pages) : isMoneyKind(kind) ? moneyUserText(kind, pages) : userText(kind, pages) },
        ],
      },
    ],
  };
}

/** The most a read can cost (A$, rounded up to 10 cents): the call, then one repair that sends everything again. */
export function worstCaseAud(inputTokens: number, rate: number, kind: DocumentKind = "certificate"): number {
  const out = maxTokensFor(kind);
  const p = MODEL_PRICES_USD_PER_MTOK[DOCUMENT_MODEL];
  const usd = (2 * inputTokens * p.input + out * p.input + 2 * out * p.output) / 1e6;
  return Math.ceil(toAud(usd, rate) * 10) / 10;
}

function problemsIn(msg: ClaudeMessage, shape: (a: unknown) => string[]): { answer: unknown; problems: string[] } {
  if (msg.stop_reason === "max_tokens") return { answer: null, problems: ["it was cut off before the end"] };
  const answer = extractJson(answerText(msg));
  return answer ? { answer, problems: shape(answer) } : { answer: null, problems: ["it wasn't valid JSON"] };
}

/** The format the request asked for: told apart by its system prompt. */
const shapeOf = (request: ClaudeRequest): ((a: unknown) => string[]) => {
  const system = JSON.stringify(request.system ?? null);
  if (system.includes(JSON.stringify(SERVICES_PROMPT).slice(1, 80))) return servicesShapeProblems;
  return [MONEY_PROMPT, APPRAISAL_PROMPT].some((p) => system.includes(JSON.stringify(p).slice(1, 80))) ? moneyShapeProblems : documentShapeProblems;
};

export const readDocument = (send: ClaudeFn, request: ClaudeRequest): Promise<CallOutcome> => readWith(send, request, shapeOf(request));

/** Sends the request and checks the answer's shape, with one repair attempt. Council documents (D5) bring their own shape. */
export async function readWith(send: ClaudeFn, request: ClaudeRequest, shape: (a: unknown) => string[]): Promise<CallOutcome> {
  const messages: ClaudeMessage[] = [];
  let usage = NO_USAGE;
  const ask = async (convo: ClaudeRequest["messages"]) => {
    try {
      const m = await send({ ...request, messages: convo });
      messages.push(m);
      usage = addUsage(usage, usageOf(m));
      return m;
    } catch (e) {
      throw new CallError(e instanceof Error ? e.message : "Claude call failed", usage, messages.at(-1)?.model ?? request.model);
    }
  };
  const done = (last: ClaudeMessage, over: Partial<CallOutcome>): CallOutcome => ({
    messages, usage, model: last.model, fallbackModel: messages.map(usedFallback).find((m) => m) ?? null, stopReason: last.stop_reason, answer: null, error: null, formatRetried: false, repair: "none", ...over,
  });

  const first = await ask(request.messages);
  if (first.stop_reason === "refusal") return done(first, { error: "Claude declined to read this document." });
  const one = problemsIn(first, shape);
  if (!one.problems.length) return done(first, { answer: one.answer });
  const second = await ask([
    ...request.messages,
    { role: "assistant", content: first.content },
    { role: "user", content: `Your last reply couldn't be used: ${one.problems.join("; ")}. Reply with only the corrected JSON object in the format from your instructions, nothing before or after it.` },
  ]);
  if (second.stop_reason === "refusal") return done(second, { error: "Claude declined to read this document.", repair: "failed" });
  const two = problemsIn(second, shape);
  return two.problems.length ? done(second, { error: `The answer couldn't be used, even after one repair attempt (${two.problems.join("; ")}).`, repair: "failed" }) : done(second, { answer: two.answer, repair: "ok" });
}
