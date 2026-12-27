import { describe, expect, it } from "vitest";
import { addUsage, costUsd, MODEL_PRICES_USD_PER_MTOK, NO_USAGE, RESERVE_AUD, toAud, WEB_SEARCH_USD_PER_SEARCH, type CallUsage } from "./pricing";

const opus = (o: Partial<CallUsage["byModel"][number]> = {}) => ({
  model: "claude-opus-5-5",
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...o,
});

describe("price table (pricing page, 8 Dec 2026)", () => {
  it("holds the published rates", () => {
    expect(MODEL_PRICES_USD_PER_MTOK["claude-opus-5-5"]).toEqual({ input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 });
    expect(MODEL_PRICES_USD_PER_MTOK["claude-opus-5-6"]).toEqual(MODEL_PRICES_USD_PER_MTOK["claude-opus-5-5"]);
    expect(MODEL_PRICES_USD_PER_MTOK["claude-sonnet-5-5"]).toEqual({ input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 });
    expect(WEB_SEARCH_USD_PER_SEARCH).toBe(0.01);
  });

  it("reserves A$12 per research run and A$1 per paste (owner decision)", () => {
    expect(RESERVE_AUD).toEqual({ research: 12, paste_sales: 1 });
  });
});

describe("costUsd", () => {
  it("prices each kind of token and each search", () => {
    // 1M of each → 4 + 20 + 0.2 + 5 + 8; 25 searches → 0.25
    const u: CallUsage = {
      byModel: [opus({ inputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 1e6, cacheWriteTokens: 1e6, cacheWrite1hTokens: 1e6 })],
      searches: 25,
      fetches: 10,
    };
    expect(costUsd(u)).toEqual({ usd: 37.45, unpriced: [] });
  });

  it("a typical research run: 200k in, 50k cached, 15k out, 18 searches", () => {
    const u: CallUsage = { byModel: [opus({ inputTokens: 200_000, cacheReadTokens: 50_000, outputTokens: 15_000 })], searches: 18, fetches: 9 };
    // 0.8 + 0.01 + 0.3 + 0.18
    expect(costUsd(u).usd).toBeCloseTo(1.29, 6);
  });

  it("web fetches cost nothing beyond tokens", () => {
    expect(costUsd({ byModel: [], searches: 0, fetches: 40 }).usd).toBe(0);
  });

  it("prices a fallback model at its own rates", () => {
    const u: CallUsage = {
      byModel: [opus({ inputTokens: 1e6 }), { model: "claude-sonnet-5-5", inputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0 }],
      searches: 0,
      fetches: 0,
    };
    expect(costUsd(u)).toEqual({ usd: 16, unpriced: [] });
  });

  it("prices an unknown model at the dearest known rates and flags it, so the cap never under-counts", () => {
    const u: CallUsage = { byModel: [{ model: "claude-opus-4-8", inputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0 }], searches: 0, fetches: 0 };
    expect(costUsd(u)).toEqual({ usd: 24, unpriced: ["claude-opus-4-8"] });
  });

  it("ignores negative, missing or non-finite counts", () => {
    const u = { byModel: [opus({ inputTokens: -5, outputTokens: Number.NaN })], searches: -1, fetches: 0 } as CallUsage;
    expect(costUsd(u).usd).toBe(0);
  });
});

describe("toAud and addUsage", () => {
  it("converts at the org's rate to 4 dp", () => {
    expect(toAud(1.29, 1.55)).toBe(1.9995);
    expect(toAud(0.123456, 1.55)).toBe(0.1914);
  });

  it("adds continuations model by model", () => {
    const a: CallUsage = { byModel: [opus({ inputTokens: 10, outputTokens: 1 })], searches: 2, fetches: 1 };
    const b: CallUsage = {
      byModel: [opus({ inputTokens: 5, cacheReadTokens: 3 }), { model: "claude-sonnet-5-5", inputTokens: 7, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }],
      searches: 1,
      fetches: 0,
    };
    expect(addUsage(a, b)).toEqual({
      byModel: [opus({ inputTokens: 15, outputTokens: 1, cacheReadTokens: 3 }), { model: "claude-sonnet-5-5", inputTokens: 7, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }],
      searches: 3,
      fetches: 1,
    });
    expect(a.byModel[0].inputTokens).toBe(10); // inputs untouched
    expect(addUsage(NO_USAGE, a)).toEqual(a);
  });
});
