/**
 * Where Claude research stands on a site, in one place: the Research tab's
 * badge, the "Run research" banner and the line that replaces it, and when a
 * re-run is suggested (owner, 2 Jan 2027). Pure, tested.
 *
 * A suggestion is never a To resolve item and never holds a gate: it costs
 * money, so it's only offered, with its reason.
 */
import { propertyKey } from "../research/dedupe.ts";
import { sydneyDay } from "../rules/label.ts";
import { readWaivers } from "./gates.ts";
import { readSteps, type Steps } from "./research-steps.ts";
import { appraisalStaleFrom } from "./sale-price.ts";
import { devTypeOf } from "./dev-types.ts";
import { productSpec } from "./near-misses.ts";
import { GOOD_RUN, type Json, type SiteBundle } from "./types.ts";

/** The one cost line, wherever research can be started. What's held during the run (A$12) is the ledger's business. */
export const RESEARCH_COST = "Takes a few minutes; usually costs about A$3.";

export type ResearchBadge = "not-run" | "running" | "done" | "rerun";
export const BADGE_TEXT: Record<ResearchBadge, string> = { "not-run": "Not run", running: "Running", done: "Done", rerun: "Re-run suggested" };

export type ResearchState = {
  badge: ResearchBadge;
  /** "banner": prominent, not run yet. "line": one small line. "none": nothing to say (the Quick screen, or a reader). */
  show: "banner" | "line" | "none";
  /** May start a run (the server checks again). */
  canRun: boolean;
  /** When the research on file finished; null when there's none, or its date isn't known. */
  lastAt: string | null;
  hasResults: boolean;
  /** Brought over from the old tool. */
  imported: boolean;
  running: { runId: string; steps: Steps } | null;
  /** The latest try failed: when, and why. */
  failed: { at: string | null; error: string | null } | null;
  /** Why a re-run is suggested, in plain words; empty when it isn't. */
  reasons: string[];
  waived: boolean;
};

/** Stages where a re-run is worth suggesting. */
const WORKING = ["full", "prior_to_offer", "offer"];

const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A different property, not a different spelling: a suburb or postcode added later doesn't count. */
export function addressMoved(then: string, now: string): boolean {
  const [a, b] = [propertyKey(then, null), propertyKey(now, null)];
  if (!a || !b || a === b) return false;
  return !(a.startsWith(`${b} `) || b.startsWith(`${a} `));
}

/** Why the run on file no longer fits the site. */
function rerunReasons(bundle: SiteBundle, lastAt: string | null, today: string): string[] {
  const run = bundle.researchRun && GOOD_RUN.includes(bundle.researchRun.status) ? bundle.researchRun : null;
  const inputs = isObj(run?.inputs) ? run.inputs : {};
  const out: string[] = [];
  if (typeof inputs.address === "string" && bundle.site.address && addressMoved(inputs.address, bundle.site.address)) out.push("the address has changed since");
  // The comparables rule: more than one bedroom, or 25% in floor area. Runs before 2 Jan 2027 didn't record the product.
  const was = isObj(inputs.product) ? inputs.product : null;
  const now = was && productSpec(bundle.scenario, devTypeOf(bundle) ?? "duplex");
  if (was && now) {
    const [beds, gfa] = [num(was.beds), num(was.gfaEach)];
    if ((beds !== null && now.beds !== null && Math.abs(beds - now.beds) > 1) || (gfa !== null && gfa > 0 && now.gfaEach !== null && Math.abs(now.gfaEach - gfa) / gfa > 0.25)) out.push("the product has changed since");
  }
  if (run) {
    const steps = readSteps(run.steps);
    if (steps.claude.status === "failed") out.push("the planning half didn't finish");
    if (steps.sales_research?.status === "failed") out.push("the sales half didn't finish");
  }
  if (lastAt && today > appraisalStaleFrom(sydneyDay(new Date(lastAt)))) out.push("it's over 3 months old");
  return out;
}

export function researchState(bundle: SiteBundle, opts: { author: boolean; editable: boolean; now?: Date }): ResearchState {
  const run = bundle.researchRun ?? null;
  const good = run && GOOD_RUN.includes(run.status) ? run : null;
  // The newest try: beside the good run, or the only one there is.
  const last = bundle.researchTry ?? (good ? null : run);
  const imported = !good && !!bundle.research;
  const hasResults = !!good || imported;
  const lastAt = good ? (good.finished_at ?? good.started_at) : imported ? bundle.research!.finished_at : null;
  const running = last?.status === "running" ? { runId: last.id, steps: readSteps(last.steps) } : null;
  const failed = last?.status === "failed" ? { at: last.finished_at ?? last.started_at, error: last.error } : null;
  const waived = !!readWaivers(bundle.site.gate_waivers)["full.research"];
  const working = WORKING.includes(bundle.site.status);
  const canRun = opts.author && opts.editable;
  const reasons = canRun && working && hasResults && !running ? rerunReasons(bundle, lastAt, sydneyDay(opts.now ?? new Date())) : [];
  const badge: ResearchBadge = running ? "running" : hasResults ? (reasons.length ? "rerun" : "done") : "not-run";
  const show = !opts.author ? "none" : running || hasResults ? "line" : !canRun || !working ? "none" : waived ? "line" : "banner";
  return { badge, show, canRun, lastAt, hasResults, imported, running, failed, reasons, waived };
}
