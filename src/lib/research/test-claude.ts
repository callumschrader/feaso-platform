/**
 * Test helper (no test of its own): a ClaudeFn that replays recorded
 * responses in order and keeps the requests it was sent. It never reaches the
 * network; running out of responses throws.
 *
 * Research runs make two calls side by side (part 4): each kind of call
 * (planning, sales; told apart by the system prompt) replays the responses
 * from the start on its own cursor, so the order they interleave in doesn't
 * matter. Pass `{ planning, sales }` to give each its own responses.
 */
import earlwood from "./fixtures/earlwood.json" with { type: "json" };
import { kindOf, type ClaudeFn, type ClaudeRequest } from "./call.ts";
import type { CallKind } from "./prompt.ts";
import type { ClaudeMessage } from "./transcript.ts";

export const CLAUDE_FIXTURES = { earlwood } as const;
export type ClaudeFixtureName = keyof typeof CLAUDE_FIXTURES;

type Responses = ClaudeMessage[] | ClaudeFixtureName;
const listOf = (r: Responses) => (typeof r === "string" ? (CLAUDE_FIXTURES[r].responses as unknown as ClaudeMessage[]) : r);

export function replayClaude(responses: Responses | { planning: Responses; sales: Responses }): ClaudeFn & { requests: ClaudeRequest[] } {
  const lists: Record<CallKind, ClaudeMessage[]> =
    typeof responses === "object" && !Array.isArray(responses) ? { planning: listOf(responses.planning), sales: listOf(responses.sales) } : { planning: listOf(responses), sales: listOf(responses) };
  const used: Record<CallKind, number> = { planning: 0, sales: 0 };
  const requests: ClaudeRequest[] = [];
  const fn = (async (req: ClaudeRequest) => {
    requests.push(structuredClone(req));
    const kind = kindOf(req);
    const next = lists[kind][used[kind]++];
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
