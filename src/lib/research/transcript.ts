/**
 * Reading Claude's responses (Phase 5c-2): the usage to price, the pages it
 * searched up or opened, and the JSON answer. Works on a plain subset of the
 * Messages API response, so the recorded fixtures and the SDK's objects both
 * fit. Pure, tested.
 */
import type { SeenPage } from "./link-match.ts";
import { addUsage, NO_USAGE, type CallUsage, type ModelUsage } from "../spend/pricing.ts";

type Obj = Record<string, unknown>;

/** The parts of a Messages API response this code reads. */
export type ClaudeMessage = {
  id?: string;
  model: string;
  stop_reason: string | null;
  content: Obj[];
  usage: Obj;
  container?: { id?: string } | null;
};

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

function tokensOf(u: Obj, model: string): ModelUsage {
  const cc = isObj(u.cache_creation) ? u.cache_creation : null;
  const w5 = cc ? n(cc.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens);
  const w1 = cc ? n(cc.ephemeral_1h_input_tokens) : 0;
  return {
    model,
    inputTokens: n(u.input_tokens),
    outputTokens: n(u.output_tokens),
    cacheReadTokens: n(u.cache_read_input_tokens),
    cacheWriteTokens: w5,
    ...(w1 ? { cacheWrite1hTokens: w1 } : {}),
  };
}

/**
 * The usage of one response, model by model. `usage.iterations` is the
 * billing source of truth when it lists sampling attempts (it names the
 * fallback model when one served part of the call); otherwise the top-level
 * counts are used, under the response's model.
 */
export function usageOf(msg: ClaudeMessage): CallUsage {
  const u = isObj(msg.usage) ? msg.usage : {};
  const stu = isObj(u.server_tool_use) ? u.server_tool_use : {};
  const tools = { searches: n(stu.web_search_requests), fetches: n(stu.web_fetch_requests) };
  const its = Array.isArray(u.iterations) ? u.iterations.filter(isObj) : [];
  const sampled = its.filter((i) => i.type === "message" || i.type === "fallback_message");
  if (!sampled.length) return addUsage(NO_USAGE, { byModel: [tokensOf(u, msg.model)], ...tools });
  let total: CallUsage = { byModel: [], ...tools };
  for (const i of its) {
    const model = typeof i.model === "string" && i.model ? i.model : msg.model;
    total = addUsage(total, { byModel: [tokensOf(i, model)], searches: 0, fetches: 0 });
  }
  return total;
}

/** True when the refusal fallback served any part of the response. */
export function usedFallback(msg: ClaudeMessage): string | null {
  const its = isObj(msg.usage) && Array.isArray(msg.usage.iterations) ? msg.usage.iterations.filter(isObj) : [];
  const f = its.find((i) => i.type === "fallback_message");
  return f ? (typeof f.model === "string" ? f.model : msg.model) : null;
}

/** "https://Example.com/a/b/#x" → "https://example.com/a/b": the form source URLs are compared in. */
export function urlKey(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    const path = u.pathname.replace(/\/+$/, "");
    return `${u.protocol}//${u.host.toLowerCase().replace(/^www\./, "")}${path}${u.search}`;
  } catch {
    return null;
  }
}

export type SeenSource = { url: string; title: string; how: "opened" | "search" };

/**
 * Every page the run searched up or opened: search results and successful
 * web fetches. Only these may be cited. `pages` (by urlKey) holds every title
 * a page was shown with and its text when opened, to check that a sale's link
 * is about that sale (link-match.ts); it's never stored.
 */
export function seenSources(messages: ClaudeMessage[]): { opened: Set<string>; searched: Set<string>; list: SeenSource[]; pages: Map<string, SeenPage> } {
  const opened = new Set<string>();
  const searched = new Set<string>();
  const list: SeenSource[] = [];
  const pages = new Map<string, SeenPage>();
  const add = (url: unknown, title: unknown, how: "opened" | "search", body?: unknown) => {
    if (typeof url !== "string") return;
    const k = urlKey(url);
    if (!k) return;
    const page = pages.get(k) ?? { titles: [], text: "" };
    if (typeof title === "string" && title && !page.titles.includes(title)) page.titles.push(title);
    if (typeof body === "string" && !page.text) page.text = body;
    pages.set(k, page);
    const set = how === "opened" ? opened : searched;
    if (set.has(k)) return;
    set.add(k);
    list.push({ url, title: typeof title === "string" ? title.slice(0, 200) : "", how });
  };
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
        for (const r of b.content) if (isObj(r) && r.type === "web_search_result") add(r.url, r.title, "search");
      }
      if (b.type === "web_fetch_tool_result" && isObj(b.content) && b.content.type === "web_fetch_result") {
        const doc = isObj(b.content.content) ? b.content.content : {};
        // Only text documents: a PDF's source is base64.
        const source = isObj(doc.source) && doc.source.type === "text" ? doc.source.data : undefined;
        add(b.content.url, doc.title, "opened", source);
      }
    }
  }
  return { opened, searched, list, pages };
}

export type FailedFetch = { url: string; error: string };

/**
 * Sites the research never opens: both always refuse the fetch tool, and a
 * refused fetch still uses up the budget (live checks, Dec 2026). Blocked on
 * the search and fetch tools of both calls (call.ts); subdomains included.
 */
export const SKIPPED_DOMAINS: readonly string[] = ["legislation.nsw.gov.au", "austlii.edu.au"];
/** The error recorded for a fetch of one of them. */
export const SKIPPED = "skipped";

export function isSkippedSite(url: string): boolean {
  const host = URL.canParse(url) ? new URL(url).hostname.toLowerCase() : "";
  return SKIPPED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * What the run asked for: each web search's query, in order, and each web
 * fetch that didn't return a page, with its error code (e.g.
 * url_not_accessible). Searches run from code execution count the same. A
 * try at a site the research never opens is recorded as "skipped", whatever
 * error came back, or none (the try stopped the code that made it).
 */
export function toolActivity(messages: ClaudeMessage[]): { queries: string[]; failedFetches: FailedFetch[] } {
  const queries: string[] = [];
  const failedFetches: FailedFetch[] = [];
  const fetchUrl = new Map<string, string>();
  const answered = new Set(messages.flatMap((m) => m.content).filter((b) => b.type === "web_fetch_tool_result").map((b) => b.tool_use_id));
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === "server_tool_use" && isObj(b.input)) {
        if (b.name === "web_search" && typeof b.input.query === "string") queries.push(b.input.query.slice(0, 200));
        if (b.name === "web_fetch" && typeof b.input.url === "string" && typeof b.id === "string") {
          fetchUrl.set(b.id, b.input.url);
          if (!answered.has(b.id) && isSkippedSite(b.input.url)) failedFetches.push({ url: b.input.url.slice(0, 500), error: SKIPPED });
        }
      }
      if (b.type === "web_fetch_tool_result" && isObj(b.content) && b.content.type !== "web_fetch_result") {
        const id = typeof b.tool_use_id === "string" ? b.tool_use_id : "";
        const error = typeof b.content.error_code === "string" ? b.content.error_code : String(b.content.type ?? "error");
        const url = fetchUrl.get(id) ?? "";
        failedFetches.push({ url: url.slice(0, 500), error: isSkippedSite(url) ? SKIPPED : error.slice(0, 60) });
      }
    }
  }
  return { queries, failedFetches };
}

/** At most this many pages seen are stored with a run (all of them are still checked). */
export const SEEN_STORED = 400;

const SALES_PAGE = /\bsold\b|for[- ]sale|\/sale\/|sold-listings|\/property|duplex|semi|townhouse|terrace|auction|\$\s?\d/i;
const PLANNING_PAGE = /legislation\.nsw|austlii|planningportal|\.nsw\.gov\.au|council|\bLEP\b|\bDCP\b|SEPP/i;

/** 0 sales pages, 1 planning pages, 2 anything else. */
export function seenRank(s: SeenSource): number {
  const t = `${s.url} ${s.title}`;
  return SALES_PAGE.test(t) ? 0 : PLANNING_PAGE.test(t) ? 1 : 2;
}

/**
 * The pages seen as stored with a run: one entry per page (an opened page
 * replaces its search result), sales pages first, then planning, then the
 * rest, each in the order seen; at most SEEN_STORED.
 */
export function seenForStore(list: readonly SeenSource[], max = SEEN_STORED): SeenSource[] {
  const byKey = new Map<string, SeenSource>();
  for (const s of list) {
    const k = urlKey(s.url) ?? s.url;
    const had = byKey.get(k);
    if (!had || (had.how === "search" && s.how === "opened")) byKey.set(k, had ? { ...s, title: s.title || had.title } : s);
  }
  return [...byKey.values()]
    .map((s, i) => ({ s, i, r: seenRank(s) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, max)
    .map((x) => x.s);
}

/** The final answer's text: the text blocks after the last tool result. */
export function answerText(msg: ClaudeMessage): string {
  let start = 0;
  msg.content.forEach((b, i) => {
    if (b.type !== "text") start = i + 1;
  });
  return msg.content
    .slice(start)
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
}

/** The JSON object in an answer: the whole text, a ```json fence, or the outermost braces. */
export function extractJson(text: string): unknown {
  const t = text.trim();
  const tries = [t];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence) tries.push(fence[1].trim());
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(t.slice(a, b + 1));
  for (const s of tries) {
    try {
      const v = JSON.parse(s);
      if (isObj(v)) return v;
    } catch {
      // try the next form
    }
  }
  return null;
}
