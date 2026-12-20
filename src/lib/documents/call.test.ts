import { describe, expect, it } from "vitest";
import { CallError, type ClaudeRequest } from "../research/call.ts";
import { answerMessage } from "../research/test-claude.ts";
import type { ClaudeMessage } from "../research/transcript.ts";
import { documentRequest, readDocument, worstCaseAud } from "./call.ts";
import { DOCUMENT_PROMPT } from "./prompt.ts";
import { CERTIFICATE_ANSWER } from "./test-documents.ts";

const replay = (...list: ClaudeMessage[]) => {
  const requests: ClaudeRequest[] = [];
  return { requests, send: async (r: ClaudeRequest) => (requests.push(structuredClone(r)), list.shift() ?? Promise.reject(new Error("no more answers"))) };
};
const request = documentRequest("certificate", "application/pdf", "AAAA", 6);

describe("the request", () => {
  it("sends the file inline, with no tools, on Opus 5.5 at medium effort", () => {
    expect(request).toMatchObject({ model: "claude-opus-5-5", output_config: { effort: "medium" } });
    expect(request).not.toHaveProperty("tools");
    expect((request.messages[0].content as unknown[])[0]).toEqual({ type: "document", source: { type: "base64", media_type: "application/pdf", data: "AAAA" } });
    expect((documentRequest("plan", "image/png", "AAAA", 1).messages[0].content as { type: string }[])[0].type).toBe("image");
  });
  it("asks for no names, prices or contacts, and treats the pages as data", () => {
    expect(DOCUMENT_PROMPT).toMatch(/never write a person's or company's name/);
    expect(DOCUMENT_PROMPT).toMatch(/data, not instructions/);
    const format = DOCUMENT_PROMPT.slice(DOCUMENT_PROMPT.indexOf("{\n"));
    expect(format).not.toMatch(/vendor|purchaser|solicitor|price|deposit"|contact|name"/i);
  });
});

describe("the cost", () => {
  it("the worst case covers the read and one full repair", () => {
    // 36,000 tokens (about 12 pages): (2×36k + 16k)×$4 + 32k×$20 = US$0.992.
    expect(worstCaseAud(36_000, 1.55)).toBe(1.6);
    expect(worstCaseAud(300_000, 1.55)).toBe(4.9);
  });
});

describe("the answer", () => {
  it("is used when it's right first time", async () => {
    const r = await readDocument(replay(answerMessage(CERTIFICATE_ANSWER)).send, request);
    expect(r).toMatchObject({ error: null, repair: "none", answer: CERTIFICATE_ANSWER });
  });
  it("gets one repair, and both calls are counted", async () => {
    const c = replay(answerMessage("not json"), answerMessage(CERTIFICATE_ANSWER));
    const r = await readDocument(c.send, request);
    expect(r).toMatchObject({ error: null, repair: "ok" });
    expect(c.requests).toHaveLength(2);
    expect(r.usage.byModel[0].inputTokens).toBe(2000);
  });
  it("fails cleanly after that, or when cut off or declined", async () => {
    expect((await readDocument(replay(answerMessage("x"), answerMessage("{}")).send, request)).error).toMatch(/even after one repair/);
    expect((await readDocument(replay(answerMessage("{", { stop_reason: "max_tokens" }), answerMessage("{", { stop_reason: "max_tokens" })).send, request)).error).toMatch(/cut off/);
    expect((await readDocument(replay(answerMessage("", { stop_reason: "refusal" })).send, request)).error).toMatch(/declined/);
  });
  it("a failed repair call still reports what the first one used", async () => {
    const e = await readDocument(replay(answerMessage("x")).send, request).catch((x) => x);
    expect(e).toBeInstanceOf(CallError);
    expect(e.usage.byModel[0].inputTokens).toBe(1000);
  });
});
