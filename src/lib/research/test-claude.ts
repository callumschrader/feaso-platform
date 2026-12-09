/**
 * Test helper (no test of its own): a ClaudeFn that replays recorded
 * responses in order and keeps the requests it was sent. It never reaches the
 * network; running out of responses throws.
 */
import earlwood from "./fixtures/earlwood.json" with { type: "json" };
import type { ClaudeFn, ClaudeRequest } from "./call.ts";
import type { ClaudeMessage } from "./transcript.ts";

export const CLAUDE_FIXTURES = { earlwood } as const;
export type ClaudeFixtureName = keyof typeof CLAUDE_FIXTURES;

export function replayClaude(responses: ClaudeMessage[] | ClaudeFixtureName): ClaudeFn & { requests: ClaudeRequest[] } {
  const list = typeof responses === "string" ? (CLAUDE_FIXTURES[responses].responses as unknown as ClaudeMessage[]) : responses;
  const requests: ClaudeRequest[] = [];
  const fn = (async (req: ClaudeRequest) => {
    requests.push(structuredClone(req));
    const next = list[requests.length - 1];
    if (!next) throw new Error("replayClaude: no more recorded responses");
    return structuredClone(next);
  }) as ClaudeFn & { requests: ClaudeRequest[] };
  fn.requests = requests;
  return fn;
}

/** A one-response conversation whose answer is `answer` (JSON), for small tests. */
export function answerMessage(answer: unknown, over: Partial<ClaudeMessage> = {}): ClaudeMessage {
  return {
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
    usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } },
    ...over,
  };
}
