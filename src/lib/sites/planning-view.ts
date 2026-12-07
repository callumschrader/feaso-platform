/**
 * What the planning lookup panel shows (Phase 5a), read from a stored run.
 * The run's content came from outside services, so every field is checked
 * and only http(s) links are kept. The rows are rebuilt from the stored raw
 * lookup with mapFindings, so every run, old or new, uses the same three
 * states. Pure, tested.
 */
import { mapFindings, type Finding } from "../planning/findings.ts";
import { interpret, type LayerResult } from "../planning/interpret.ts";
import { LAYERS } from "../planning/layers.ts";
import { safeUrl } from "./format.ts";
import { readProposals, type Proposal } from "./proposals.ts";
import type { Json, PlanningRunRow } from "./types.ts";

export type OnSite = "filled" | "same" | "pending" | "accepted" | "rejected";

export const ON_SITE_TEXT: Record<OnSite, string> = {
  filled: "Filled in on the site (unconfirmed)",
  same: "Matches the site",
  pending: "Differs from the site: see Differences to review",
  accepted: "Accepted (unconfirmed)",
  rejected: "Rejected: the site's value kept",
};

export type FindingRow = Finding & { onSite: OnSite | null };

export type PlanningView = {
  runId: string;
  status: "ok" | "partial" | "failed" | "running";
  checkedAt: string | null;
  error: string | null;
  matchedAddress: string | null;
  candidates: string[];
  /** One row per value and hazard; empty when the address wasn't found. */
  findings: FindingRow[];
  pending: Proposal[];
  decided: Proposal[];
  lmr: string | null;
  attribution: string[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const STATUSES = ["found", "not found", "failed"] as const;
const stepStatus = (v: unknown) => STATUSES.find((s) => s === v) ?? "failed";
const LABEL_OF = new Map<string, string>(LAYERS.map((l) => [l.key, l.label]));

/** The stored layers, trusted only as far as their shape is right. Unknown layers are dropped, so they count as not read. */
function storedLayers(v: unknown): LayerResult[] {
  return list(v).flatMap((l) => {
    if (!isObj(l) || typeof l.key !== "string" || !LABEL_OF.has(l.key)) return [];
    const key = l.key as LayerResult["key"];
    return [{ key, label: LABEL_OF.get(key)!, status: stepStatus(l.status), features: list(l.features).filter(isObj), url: safeUrl(l.url) ?? "" }];
  });
}

export function readPlanningRun(row: PlanningRunRow | null | undefined): PlanningView | null {
  if (!row) return null;
  const step = isObj(row.step_planning) ? row.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const found = isObj(step.found) ? step.found : {};
  const address = isObj(lookup.address) ? lookup.address : {};
  const proposals = readProposals(row.proposals as Json).map((p) => ({ ...p, sourceUrl: safeUrl(p.sourceUrl) }));
  const runStatus = (["ok", "partial", "failed", "running"] as const).find((s) => s === row.status) ?? "failed";
  const checkedAt = text(lookup.checkedAt) ?? row.finished_at;

  let findings: FindingRow[] = [];
  if (address.status === "found") {
    const layers = storedLayers(lookup.layers);
    const l = isObj(lookup.lot) ? lookup.lot : null;
    const lot = l ? { status: stepStatus(l.status), lotDp: text(l.lotDp), url: safeUrl(l.url) ?? "" } : null;
    const p = isObj(lookup.property) ? lookup.property : null;
    const property = p ? { status: stepStatus(p.status), areaM2: typeof p.areaM2 === "number" && p.areaM2 > 0 ? p.areaM2 : null, url: safeUrl(p.url) ?? "" } : null;
    const outcome = new Map(proposals.map((x) => [x.field, x.outcome]));
    findings = mapFindings({ layers, lot, property }, interpret(layers, (checkedAt ?? "").slice(0, 10))).map((f) => ({
      ...f,
      url: f.url || null,
      onSite: (outcome.get(f.field) as OnSite | undefined) ?? null,
    }));
  }

  return {
    runId: row.id,
    status: runStatus,
    checkedAt,
    error: runStatus === "failed" ? (text(address.error) ?? "The lookup failed.") : null,
    matchedAddress: text(address.matched),
    candidates: list(address.candidates).map(text).filter((s): s is string => !!s),
    findings,
    pending: proposals.filter((p) => p.outcome === "pending"),
    decided: proposals.filter((p) => p.outcome === "accepted" || p.outcome === "rejected"),
    lmr: isObj(found.lmr) ? text(found.lmr.note) : null,
    attribution: list(lookup.attribution).map(text).filter((s): s is string => !!s),
  };
}
