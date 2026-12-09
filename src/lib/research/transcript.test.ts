import { describe, expect, it } from "vitest";
import { costUsd } from "../spend/pricing.ts";
import fixture from "./fixtures/earlwood.json" with { type: "json" };
import { answerText, extractJson, seenSources, urlKey, usageOf, usedFallback, type ClaudeMessage } from "./transcript.ts";

const msgs = fixture.responses as unknown as ClaudeMessage[];

describe("usageOf", () => {
  it("uses the top-level counts when there are no iterations (5-minute cache writes from cache_creation)", () => {
    const u = usageOf(msgs[0]);
    expect(u).toEqual({
      byModel: [{ model: "claude-opus-5-5", inputTokens: 12000, outputTokens: 1500, cacheReadTokens: 0, cacheWriteTokens: 3000 }],
      searches: 4,
      fetches: 1,
    });
  });

  it("sums the sampling iterations when present", () => {
    const u = usageOf(msgs[1]);
    expect(u.byModel).toEqual([{ model: "claude-opus-5-5", inputTokens: 38000, outputTokens: 6500, cacheReadTokens: 3000, cacheWriteTokens: 0 }]);
    expect(u.searches).toBe(1);
  });

  it("prices a fallback attempt at the fallback model's own rates", () => {
    const m: ClaudeMessage = {
      model: "claude-sonnet-5-5",
      stop_reason: "end_turn",
      content: [],
      usage: {
        input_tokens: 500,
        output_tokens: 100,
        server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 },
        iterations: [
          { type: "message", model: "claude-opus-5-5", input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          { type: "fallback_message", model: "claude-sonnet-5-5", input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        ],
      },
    };
    const u = usageOf(m);
    expect(u.byModel.map((x) => x.model)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
    // Opus 1,000 in × $4 + Sonnet 1,000 in × $2 + 1,000 out × $10, per million, + 2 searches.
    expect(costUsd(u).usd).toBeCloseTo(0.004 + 0.002 + 0.01 + 0.02, 6);
    expect(usedFallback(m)).toBe("claude-sonnet-5-5");
    expect(usedFallback(msgs[1])).toBeNull();
  });

  it("the fixture run costs about US$0.43", () => {
    const total = costUsd({
      byModel: [...usageOf(msgs[0]).byModel, ...usageOf(msgs[1]).byModel],
      searches: usageOf(msgs[0]).searches + usageOf(msgs[1]).searches,
      fetches: 0,
    });
    expect(total.usd).toBeCloseTo(0.4256, 4);
  });
});

describe("seenSources", () => {
  it("separates pages opened with web fetch from search results", () => {
    const s = seenSources(msgs);
    expect(s.opened.size).toBe(4);
    expect(s.opened.has("https://legislation.nsw.gov.au/view/html/inforce/current/epi-2023-0012")).toBe(true);
    expect(s.searched.has("https://cbcity.nsw.gov.au/development/flooding")).toBe(true);
    expect(s.opened.has("https://cbcity.nsw.gov.au/development/flooding")).toBe(false);
  });

  it("compares URLs without the fragment, www., trailing slash or utm_ tags", () => {
    expect(urlKey("https://WWW.Example.com/a/b/?utm_source=x&id=2#top")).toBe("https://example.com/a/b?id=2");
    expect(urlKey("javascript:alert(1)")).toBeNull();
    expect(urlKey("not a url")).toBeNull();
  });
});

describe("answerText and extractJson", () => {
  it("reads the text after the last tool result", () => {
    const j = extractJson(answerText(msgs[1])) as { summary: string };
    expect(j.summary).toContain("619 m²");
  });

  it("accepts a fenced block or surrounding words, and refuses non-objects", () => {
    expect(extractJson('Here you go:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Result: {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
    expect(extractJson("[1,2]")).toBeNull();
    expect(extractJson("no json")).toBeNull();
  });
});
