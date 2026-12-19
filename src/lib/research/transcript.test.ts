import { describe, expect, it } from "vitest";
import { costUsd } from "../spend/pricing.ts";
import fixture from "./fixtures/earlwood.json" with { type: "json" };
import { answerText, extractJson, seenForStore, seenRank, seenSources, isSkippedSite, toolActivity, urlKey, usageOf, usedFallback, type ClaudeMessage, type SeenSource } from "./transcript.ts";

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

describe("toolActivity", () => {
  it("lists each search query in order", () => {
    expect(toolActivity(msgs).queries).toEqual([
      "43 Prince Edward Ave Earlwood sold",
      "Canterbury-Bankstown LEP 2023 dual occupancy 4.1A",
      "Earlwood new duplex sold 2026",
      "Canterbury Bankstown flood Earlwood",
      "Earlwood duplex sold Banks Street",
    ]);
    expect(toolActivity(msgs).failedFetches).toEqual([]);
  });

  it("lists each fetch that failed, with its link and error code, including searches and fetches run from code", () => {
    const m: ClaudeMessage = {
      model: "claude-opus-5-5",
      stop_reason: "end_turn",
      usage: {},
      content: [
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "sold Earlwood duplex November 2026" }, caller: { type: "code_execution_20260120" } },
        { type: "server_tool_use", id: "f1", name: "web_fetch", input: { url: "https://adrianwilliam.com.au/3307/37a" } },
        { type: "web_fetch_tool_result", tool_use_id: "f1", content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } },
        { type: "server_tool_use", id: "f2", name: "web_fetch", input: { url: "https://ok.example/a" } },
        { type: "web_fetch_tool_result", tool_use_id: "f2", content: { type: "web_fetch_result", url: "https://ok.example/a", content: {} } },
        { type: "web_fetch_tool_result", tool_use_id: "unknown", content: { type: "web_fetch_tool_result_error" } },
      ],
    };
    expect(toolActivity([m])).toEqual({
      queries: ["sold Earlwood duplex November 2026"],
      failedFetches: [
        { url: "https://adrianwilliam.com.au/3307/37a", error: "url_not_accessible" },
        { url: "", error: "web_fetch_tool_result_error" },
      ],
    });
  });
});

describe("sites the research never opens (5c-2.8)", () => {
  it("matches the sites and their subdomains only", () => {
    expect(isSkippedSite("https://legislation.nsw.gov.au/view/x")).toBe(true);
    expect(isSkippedSite("https://classic.austlii.edu.au/au/legis")).toBe(true);
    expect(isSkippedSite("https://www.planningportal.nsw.gov.au/?from=legislation.nsw.gov.au")).toBe(false);
    expect(isSkippedSite("https://notaustlii.edu.au/")).toBe(false);
    expect(isSkippedSite("not a url")).toBe(false);
  });

  it("records a try as skipped, whatever came back, or nothing did", () => {
    const use = (id: string, url: string) => ({ type: "server_tool_use", id, name: "web_fetch", input: { url } });
    const m: ClaudeMessage = {
      model: "claude-opus-5-5",
      stop_reason: "end_turn",
      usage: {},
      content: [
        use("a", "https://legislation.nsw.gov.au/a"),
        { type: "web_fetch_tool_result", tool_use_id: "a", content: { type: "web_fetch_tool_result_error", error_code: "url_not_allowed" } },
        use("b", "https://www6.austlii.edu.au/b"),
        use("c", "https://council.example/c"),
      ],
    };
    expect(toolActivity([m]).failedFetches).toEqual([
      { url: "https://legislation.nsw.gov.au/a", error: "skipped" },
      { url: "https://www6.austlii.edu.au/b", error: "skipped" },
    ]);
  });
});

describe("seenForStore", () => {
  const s = (url: string, title: string, how: SeenSource["how"] = "search"): SeenSource => ({ url, title, how });

  it("ranks sales pages first, then planning, then the rest", () => {
    expect(seenRank(s("https://www.domain.com.au/sold-listings/earlwood-nsw-2206/duplex/", "Duplexes sold"))).toBe(0);
    expect(seenRank(s("https://legislation.nsw.gov.au/view/epi-2023-0336", "Canterbury-Bankstown LEP 2023"))).toBe(1);
    expect(seenRank(s("https://www.yourinvestmentpropertymag.com.au/top-suburbs", "Suburb profile"))).toBe(2);
  });

  it("keeps one entry per page (the opened one), sales pages first, up to the cap", () => {
    const list = [
      s("https://legislation.nsw.gov.au/a", "LEP"),
      s("https://example.com/news", "News"),
      s("https://www.domain.com.au/37b-earlwood-avenue", "Sold 37B Earlwood Avenue"),
      s("https://www.domain.com.au/37b-earlwood-avenue/", "", "opened"),
    ];
    expect(seenForStore(list)).toEqual([
      s("https://www.domain.com.au/37b-earlwood-avenue/", "Sold 37B Earlwood Avenue", "opened"),
      s("https://legislation.nsw.gov.au/a", "LEP"),
      s("https://example.com/news", "News"),
    ]);
    expect(seenForStore(list, 2).map((x) => x.title)).toEqual(["Sold 37B Earlwood Avenue", "LEP"]);
  });
});
