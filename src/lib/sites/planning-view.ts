/**
 * What the planning lookup panel shows (Phase 5a), read from a stored run.
 * The run's content came from outside services, so every field is checked
 * and only http(s) links are kept. Pure, tested.
 */
import { safeUrl } from "./format.ts";
import { readProposals, type Proposal } from "./proposals.ts";
import type { Json, PlanningRunRow } from "./types.ts";

export type PlanningView = {
  runId: string;
  status: "ok" | "partial" | "failed" | "running";
  checkedAt: string | null;
  error: string | null;
  matchedAddress: string | null;
  candidates: string[];
  pending: Proposal[];
  filled: Proposal[];
  same: Proposal[];
  decided: Proposal[];
  gaps: { label: string; note: string; url: string | null }[];
  lmr: string | null;
  notes: string[];
  layers: { label: string; status: string; url: string | null }[];
  attribution: string[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const GAP_LABELS: Record<string, string> = { zone: "Zoning", council: "Council / LEP", maxFSR: "Max FSR", maxHt: "Max height", minSub: "Min subdivision lot size" };

export function readPlanningRun(row: PlanningRunRow | null | undefined): PlanningView | null {
  if (!row) return null;
  const step = isObj(row.step_planning) ? row.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const found = isObj(step.found) ? step.found : {};
  const address = isObj(lookup.address) ? lookup.address : {};
  const proposals = readProposals(row.proposals as Json).map((p) => ({ ...p, sourceUrl: safeUrl(p.sourceUrl) }));
  const status = (["ok", "partial", "failed", "running"] as const).find((s) => s === row.status) ?? "failed";
  return {
    runId: row.id,
    status,
    checkedAt: text(lookup.checkedAt) ?? row.finished_at,
    error: status === "failed" ? (text(address.error) ?? "The lookup failed.") : null,
    matchedAddress: text(address.matched),
    candidates: list(address.candidates).map(text).filter((s): s is string => !!s),
    pending: proposals.filter((p) => p.outcome === "pending"),
    filled: proposals.filter((p) => p.outcome === "filled"),
    same: proposals.filter((p) => p.outcome === "same"),
    decided: proposals.filter((p) => p.outcome === "accepted" || p.outcome === "rejected"),
    gaps: list(found.gaps).flatMap((g) => {
      if (!isObj(g) || !text(g.note)) return [];
      return [{ label: GAP_LABELS[String(g.field)] ?? String(g.field), note: text(g.note)!, url: safeUrl(g.sourceUrl) }];
    }),
    lmr: isObj(found.lmr) ? text(found.lmr.note) : null,
    notes: list(found.notes).map(text).filter((s): s is string => !!s),
    layers: list(lookup.layers).flatMap((l) => (isObj(l) && text(l.label) ? [{ label: text(l.label)!, status: text(l.status) ?? "failed", url: safeUrl(l.url) }] : [])),
    attribution: list(lookup.attribution).map(text).filter((s): s is string => !!s),
  };
}
