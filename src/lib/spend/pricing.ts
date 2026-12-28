/**
 * What a paid Claude call cost, from its usage (Phase 5c-1). Pure, tested.
 *
 * Prices are US$ per million tokens, from the Claude pricing page (read
 * 8 Dec 2026, https://platform.claude.com/docs/en/about-claude/pricing):
 *   Opus 5.5    input 4, 5-min cache write 5, 1-hour cache write 8, cache read 0.20, output 20
 *   Opus 5.6    the same prices as Opus 5.5 (read 27 Dec 2026)
 *   Sonnet 5.5  input 2, 5-min cache write 2.50, 1-hour cache write 4, cache read 0.10, output 10
 *   Web search  US$10 per 1,000 searches; web fetch has no charge beyond tokens.
 * When the price list changes, update this table (and its test) before the
 * next paid call.
 *
 * A call can be served by more than one model (the refusal fallback reruns a
 * declined request on another model), so usage is priced model by model. A
 * model missing from the table is priced at the dearest rates we know and
 * flagged, so the cap never under-counts.
 */

export type ModelPrice = { input: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number; output: number };

export const MODEL_PRICES_USD_PER_MTOK: Readonly<Record<string, ModelPrice>> = {
  "claude-opus-5-5": { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
  "claude-opus-5-6": { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
  "claude-sonnet-5-5": { input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 },
};

export const WEB_SEARCH_USD_PER_SEARCH = 10 / 1000;

/** Worst-case amounts reserved before a call (owner decision, 5c Q1). */
export const RESERVE_AUD = { research: 12, paste_sales: 1 } as const;
/** A document read (C1) or council read (D5c) reserves its own worst case, from a free token count; a council search a fixed one (councils/finder.ts). */
export type SpendKind = keyof typeof RESERVE_AUD | "document" | "council";

export type ModelUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** 5-minute cache writes. */
  cacheWriteTokens: number;
  cacheWrite1hTokens?: number;
};

export type CallUsage = { byModel: ModelUsage[]; searches: number; fetches: number };

export type Cost = { usd: number; unpriced: string[] };

const DEAREST: ModelPrice = Object.values(MODEL_PRICES_USD_PER_MTOK).reduce((a, p) => ({
  input: Math.max(a.input, p.input),
  cacheWrite5m: Math.max(a.cacheWrite5m, p.cacheWrite5m),
  cacheWrite1h: Math.max(a.cacheWrite1h, p.cacheWrite1h),
  cacheRead: Math.max(a.cacheRead, p.cacheRead),
  output: Math.max(a.output, p.output),
}));

const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

/** US$ cost of one call's usage, rounded to 6 decimal places. */
export function costUsd(usage: CallUsage): Cost {
  const unpriced: string[] = [];
  let total = 0;
  for (const u of usage.byModel) {
    let p = MODEL_PRICES_USD_PER_MTOK[u.model];
    if (!p) {
      p = DEAREST;
      if (!unpriced.includes(u.model)) unpriced.push(u.model);
    }
    total +=
      (count(u.inputTokens) * p.input +
        count(u.cacheWriteTokens) * p.cacheWrite5m +
        count(u.cacheWrite1hTokens) * p.cacheWrite1h +
        count(u.cacheReadTokens) * p.cacheRead +
        count(u.outputTokens) * p.output) /
      1_000_000;
  }
  total += count(usage.searches) * WEB_SEARCH_USD_PER_SEARCH;
  return { usd: Math.round(total * 1e6) / 1e6, unpriced };
}

/** A$ from US$ at the organisation's rate, to 4 dp (as settle_spend stores it). */
export function toAud(usd: number, rate: number): number {
  return Math.round(usd * rate * 1e4) / 1e4;
}

/** Adds one usage record to another (continuations of the same call). */
export function addUsage(a: CallUsage, b: CallUsage): CallUsage {
  const byModel = a.byModel.map((m) => ({ ...m }));
  for (const m of b.byModel) {
    const same = byModel.find((x) => x.model === m.model);
    if (!same) {
      byModel.push({ ...m });
      continue;
    }
    same.inputTokens += count(m.inputTokens);
    same.outputTokens += count(m.outputTokens);
    same.cacheReadTokens += count(m.cacheReadTokens);
    same.cacheWriteTokens += count(m.cacheWriteTokens);
    if (m.cacheWrite1hTokens) same.cacheWrite1hTokens = count(same.cacheWrite1hTokens) + count(m.cacheWrite1hTokens);
  }
  return { byModel, searches: count(a.searches) + count(b.searches), fetches: count(a.fetches) + count(b.fetches) };
}

export const NO_USAGE: CallUsage = { byModel: [], searches: 0, fetches: 0 };
