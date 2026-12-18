/**
 * The research as two calls side by side (research improvements part 4):
 * planning (listing, controls, LMR, DCP, constraints) and sales (comparables,
 * context, near misses), each with its own prompt, search budget and half of
 * the run's spending limit. One reservation covers both; their usage is
 * added for one settlement. If one call fails the other's answer is still
 * used, and the run is partial. The app and the live check both use this.
 */
import { NO_USAGE, addUsage, type CallUsage } from "../spend/pricing.ts";
import { CallError, researchRequest, runCall, RESEARCH_MODEL, type CallOutcome, type CallSettings, type ClaudeFn } from "./call.ts";
import { ANSWER_KEYS, CALL_KINDS, type CallKind, type PromptInput } from "./prompt.ts";
import type { ClaudeMessage } from "./transcript.ts";

export type CallResult = {
  kind: CallKind;
  /** The finished call (it may still have no usable answer: see `error`). */
  outcome: CallOutcome | null;
  usage: CallUsage;
  model: string;
  /** Why there's no usable answer from this call. */
  error: string | null;
  /** Whether a request reached the API. */
  called: boolean;
};

export type SplitResult = {
  planning: CallResult;
  sales: CallResult;
  usage: CallUsage;
  /** The model to record for the run (the planning call's, else the sales call's). */
  model: string;
  messages: ClaudeMessage[];
  /** Both answers merged into one (the shape validate.ts reads), or null if neither call gave one. */
  answer: Record<string, unknown> | null;
  /** One line per call that failed. */
  issues: string[];
};

const CALL_NAME: Record<CallKind, string> = { planning: "planning research", sales: "sales research" };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** One answer from the two: each call's own keys, with gaps and sources joined and the summaries one after the other. */
export function mergeAnswers(planning: unknown, sales: unknown): Record<string, unknown> | null {
  const p = isObj(planning) ? planning : null;
  const s = isObj(sales) ? sales : null;
  if (!p && !s) return null;
  const out: Obj = {};
  for (const [part, kind] of [[p, "planning"], [s, "sales"]] as const) {
    if (!part) continue;
    for (const k of ANSWER_KEYS[kind]) if (!["summary", "gaps", "sources"].includes(k) && k in part) out[k] = part[k];
  }
  out.summary = [p?.summary, s?.summary].filter((x): x is string => typeof x === "string" && !!x.trim()).join("\n\n");
  out.gaps = [...arr(p?.gaps), ...arr(s?.gaps)];
  out.sources = [...arr(p?.sources), ...arr(s?.sources)];
  return out;
}

async function one(claude: ClaudeFn, input: PromptInput, settings: CallSettings | undefined, kind: CallKind, limitUsd: number): Promise<CallResult> {
  const req = researchRequest(input, settings, kind);
  try {
    const outcome = await runCall(claude, req, limitUsd);
    return { kind, outcome, usage: outcome.usage, model: outcome.model, error: outcome.answer ? null : (outcome.error ?? "No usable answer."), called: true };
  } catch (e) {
    if (e instanceof CallError) return { kind, outcome: null, usage: e.usage, model: e.model, error: e.message, called: e.usage.byModel.length > 0 };
    return { kind, outcome: null, usage: NO_USAGE, model: req.model, error: e instanceof Error ? e.message : "Claude call failed", called: false };
  }
}

/** Runs the planning and sales calls side by side, each within half of `limitUsd`. Never throws. */
export async function runResearchCalls(claude: ClaudeFn, input: PromptInput, settings: CallSettings | undefined, limitUsd: number): Promise<SplitResult> {
  const [planning, sales] = await Promise.all(CALL_KINDS.map((k) => one(claude, input, settings, k, limitUsd / 2)));
  const answer = mergeAnswers(planning.outcome?.answer, sales.outcome?.answer);
  return {
    planning,
    sales,
    usage: addUsage(planning.usage, sales.usage),
    model: planning.called ? planning.model : sales.called ? sales.model : (settings?.model ?? RESEARCH_MODEL),
    messages: [...(planning.outcome?.messages ?? []), ...(sales.outcome?.messages ?? [])],
    answer,
    issues: [planning, sales].filter((c) => c.error).map((c) => `The ${CALL_NAME[c.kind]} didn't finish: ${c.error}`),
  };
}
