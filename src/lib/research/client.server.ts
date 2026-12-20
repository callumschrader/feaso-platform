import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { DocumentClaude } from "../documents/call.ts";
import type { ClaudeFn } from "./call.ts";
import type { ClaudeMessage } from "./transcript.ts";

/**
 * The real Claude call (Phase 5c-2). ANTHROPIC_API_KEY is read here, on the
 * server only. Streamed (long research turns) and collected with
 * finalMessage(). The SDK retries 429/5xx itself, twice.
 *
 * Refuses to run under the test runner: tests replay recorded responses and
 * must never reach the paid API.
 */
export const NO_KEY = "Claude research isn't set up on this server.";

export function claudeConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY?.trim();
}

function sdk(): Anthropic {
  if (process.env.VITEST) throw new Error("Tests must not call the Claude API: pass a replayed ClaudeFn.");
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new Error(NO_KEY);
  return new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });
}

export function serverClaude(): ClaudeFn {
  const client = sdk();
  return async (req) => {
    // The request is built and typed by call.ts; the SDK's param types lag the beta fields.
    const stream = client.beta.messages.stream(req as unknown as Parameters<typeof client.beta.messages.stream>[0]);
    return (await stream.finalMessage()) as unknown as ClaudeMessage;
  };
}

/** Reading documents (C1): the free token count, and the paid call. */
export function serverDocumentClaude(): DocumentClaude {
  const client = sdk();
  return {
    count: async ({ model, system, messages }) =>
      (await client.beta.messages.countTokens({ model, system, messages } as unknown as Parameters<typeof client.beta.messages.countTokens>[0])).input_tokens,
    send: serverClaude(),
  };
}
