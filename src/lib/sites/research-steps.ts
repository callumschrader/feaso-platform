/**
 * The steps of a Claude research run (5c-2), as stored in research_runs.steps
 * and polled by the page. Pure, tested (research-run-view.test.ts).
 */
import type { Json } from "./types.ts";

export type StepState = "waiting" | "running" | "done" | "failed" | "skipped";
/** `claude` is the planning research; `sales_research` the sales call beside it (part 4; absent on older runs). */
export type Steps = {
  planning: { status: StepState; runId?: string; reused?: boolean };
  claude: { status: StepState };
  sales_research?: { status: StepState };
  sales: { status: StepState; added?: number };
};

export const WAITING: Steps = { planning: { status: "waiting" }, claude: { status: "waiting" }, sales_research: { status: "waiting" }, sales: { status: "waiting" } };

export function readSteps(json: Json | undefined): Steps {
  const out: Steps = structuredClone(WAITING);
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  // Older runs made one call: no sales research step to show.
  if (!("sales_research" in json)) delete out.sales_research;
  const ok = ["waiting", "running", "done", "failed", "skipped"];
  for (const k of ["planning", "claude", "sales_research", "sales"] as const) {
    const v = (json as Record<string, Json>)[k];
    if (v && typeof v === "object" && !Array.isArray(v) && ok.includes(String(v.status))) out[k] = { ...(v as object), status: v.status as StepState } as never;
  }
  return out;
}
