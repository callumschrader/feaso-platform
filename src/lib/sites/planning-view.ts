/**
 * What the planning lookup panel shows (Phase 5a), read from a stored run.
 * The run's content came from outside services, so every field is checked
 * and only http(s) links are kept. The rows are rebuilt from the stored raw
 * lookup with mapFindings, so every run, old or new, uses the same three
 * states. Pure, tested.
 */
import type { BoundaryAnalysis, Frontage, SiteType } from "../planning/boundaries.ts";
import { mapFindings, type Finding } from "../planning/findings.ts";
import type { LmrScreen } from "../planning/lmr.ts";
import { interpret, type LayerResult } from "../planning/interpret.ts";
import { LAYERS } from "../planning/layers.ts";
import { safeUrl } from "./format.ts";
import { readProposals, type Proposal } from "./proposals.ts";
import type { Json, PlanningRunRow } from "./types.ts";

export type OnSite = "filled" | "same" | "pending" | "accepted" | "rejected" | "outranked";

export const ON_SITE_TEXT: Record<OnSite, string> = {
  filled: "Filled in on the site (unconfirmed)",
  same: "Matches the site",
  pending: "Differs from the site: see Differences to review",
  accepted: "Accepted (unconfirmed)",
  rejected: "Rejected: the site's value kept",
  outranked: "Differs, but the site's value comes from a deposited plan, survey or a confirmed answer: kept",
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

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const SITE_TYPES: readonly SiteType[] = ["mid_block", "corner", "rear_lane", "rear_road", "no_road"];
const ROLES = ["primary", "corner", "rear", "minor"] as const;
const pt = (v: unknown): [number, number] | null => (Array.isArray(v) && num(v[0]) !== null && num(v[1]) !== null ? [v[0] as number, v[1] as number] : null);

/** A stored boundary analysis (P1), trusted only as far as its shape is right. */
export function storedAnalysis(v: unknown): BoundaryAnalysis | null {
  if (!isObj(v)) return null;
  const siteType = SITE_TYPES.find((t) => t === v.siteType);
  if (!siteType) return null;
  const frontages: Frontage[] = list(v.frontages).flatMap((f) => {
    if (!isObj(f)) return [];
    const road = text(f.road);
    const lengthM = num(f.lengthM);
    const role = ROLES.find((r) => r === f.role);
    const a = pt(f.a);
    const b = pt(f.b);
    return road && lengthM !== null && role && a && b ? [{ road, lengthM, role, lane: f.lane === true, majorRoad: f.majorRoad === true, a, b }] : [];
  });
  const boundaries = list(v.boundaries).flatMap((b) => {
    if (!isObj(b)) return [];
    const kind = (["road", "lot", "other"] as const).find((k) => k === b.kind);
    const lengthM = num(b.lengthM);
    const a = pt(b.a);
    const e = pt(b.b);
    if (!kind || lengthM === null || !a || !e) return [];
    return [{ kind, lengthM, a, b: e, ...(text(b.road) ? { road: text(b.road)! } : {}), ...(text(b.neighbour) ? { neighbour: text(b.neighbour)! } : {}) }];
  });
  const widths = list(v.widths).flatMap((w) => (isObj(w) && num(w.setbackM) !== null ? [{ setbackM: w.setbackM as number, widthM: num(w.widthM) }] : []));
  return { siteType, frontages, boundaries, widths, notes: list(v.notes).map(text).filter((x): x is string => !!x) };
}

/** A stored low and mid-rise housing screen (P1). */
export function storedLmr(v: unknown): LmrScreen | null {
  if (!isObj(v)) return null;
  const state = (["outside", "check", "unread"] as const).find((x) => x === v.state);
  if (!state) return null;
  const st = isObj(v.nearestStation) && text(v.nearestStation.name) && num(v.nearestStation.distanceM) !== null ? { name: text(v.nearestStation.name)!, distanceM: v.nearestStation.distanceM as number } : null;
  const tc = isObj(v.townCentre) && num(v.townCentre.distanceM) !== null ? { label: text(v.townCentre.label) ?? "Town Centre", distanceM: v.townCentre.distanceM as number } : null;
  return { state, nearestStation: st, townCentre: tc, excluded: typeof v.excluded === "boolean" ? v.excluded : null, note: text(v.note) ?? "" };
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
    const st = isObj(lookup.site) ? lookup.site : null;
    const site = st ? { status: stepStatus(st.status), url: safeUrl(st.url) ?? "", analysis: storedAnalysis(st.analysis) } : null;
    const lm = isObj(lookup.lmr) ? lookup.lmr : null;
    const lmr = lm ? { status: stepStatus(lm.status), url: safeUrl(lm.url) ?? "", screen: storedLmr(lm.screen) } : null;
    const outcome = new Map(proposals.map((x) => [x.field, x.outcome]));
    findings = mapFindings({ layers, lot, property, site, lmr }, interpret(layers, (checkedAt ?? "").slice(0, 10), lmr?.screen ?? null)).map((f) => ({
      ...f,
      url: f.url || null,
      onSite: ((outcome.get(f.field) ?? outcome.get(`fact:${f.field}`)) as OnSite | undefined) ?? null,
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
