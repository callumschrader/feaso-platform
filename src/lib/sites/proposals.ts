/**
 * Values research proposes for a site, and how they reach it (Phase 5a,
 * approved rules, 7 Dec 2026). Pure, tested.
 *
 * - An empty field is filled with the researched value, UNCONFIRMED, with its
 *   source ("filled").
 * - A field that already holds the same value is left alone ("same").
 * - A field that holds a different value, confirmed or not, is never
 *   overwritten: the difference waits for the user to Accept or Reject it
 *   ("pending"). Accepting writes the researched value, still unconfirmed.
 * - Nothing is ever confirmed automatically.
 */
import type { Interpreted } from "../planning/interpret.ts";
import type { PlanningLookup } from "../planning/lookup.ts";
import { configFor, devTypeOf } from "./dev-types.ts";
import { readChecks, readControls } from "./engine-request.ts";
import { readFieldMeta, writeFieldMeta, type FieldMeta, type MetaEntry } from "./field-meta.ts";
import type { ControlKey, Json, SiteBundle, SiteRow } from "./types.ts";

export type ProposalValue = number | string | { s: string; n: string } | { lat: number; lng: number };
export type Outcome = "filled" | "same" | "pending" | "accepted" | "rejected";

export type Proposal = {
  /** "siteArea" | "frontage" | "zone" | "permissibility" | "council" | "lotDp" | "location" | a control key | "check:<item>" */
  field: string;
  label: string;
  value: ProposalValue;
  /** The value as shown to people. */
  display: string;
  source: string;
  sourceUrl: string | null;
  note?: string;
  /** The site's value when the run compared them (pending ones only). */
  current?: string;
  outcome: Outcome;
  /** Never filled, even into an empty field: waits for a decision (research that differs from the Planning Portal, 5c-2). */
  hold?: boolean;
  decidedBy?: string;
  decidedAt?: string;
};

const CONTROL_UNITS: Record<string, string> = { maxFSR: ":1", maxHt: " m", minSub: " m²" };
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

/** The values a planning lookup proposes, for the site's development type. */
export function planningProposals(lookup: PlanningLookup, found: Interpreted, bundle: Pick<SiteBundle, "scenario">): Proposal[] {
  const cfg = configFor(devTypeOf(bundle as SiteBundle));
  const on = dateText(lookup.checkedAt);
  const out: Proposal[] = [];
  const add = (p: Omit<Proposal, "outcome">) => out.push({ ...p, outcome: "pending" });

  const a = lookup.address;
  if (a.status === "found" && a.point) {
    add({
      field: "location",
      label: "Location",
      value: { lat: a.point.lat, lng: a.point.lng },
      display: `${a.point.lat.toFixed(6)}, ${a.point.lng.toFixed(6)}`,
      source: `NSW address point for ${a.matched}, ${on}`,
      sourceUrl: a.url,
    });
  }
  if (lookup.lot?.status === "found" && lookup.lot.lotDp) {
    add({ field: "lotDp", label: "Lot / DP", value: lookup.lot.lotDp, display: lookup.lot.lotDp, source: `NSW cadastre (Spatial Services), ${on}`, sourceUrl: lookup.lot.url });
  }
  const prop = lookup.property;
  if (prop?.status === "found" && prop.areaM2) {
    add({
      field: "siteArea",
      label: "Site area",
      value: prop.areaM2,
      display: `${prop.areaM2.toLocaleString("en-AU")} m²`,
      source: `Calculated from the NSW cadastre property boundary (not a survey), ${on}`,
      sourceUrl: prop.url,
      note: prop.lotCount && prop.lotCount > 1 ? `The property spans ${prop.lotCount} lots; the area covers all of them.` : undefined,
    });
  }
  if (found.council) add({ field: "council", label: "Council / LEP", value: found.council.value, display: found.council.value, source: `${found.council.source}, ${on}`, sourceUrl: found.council.sourceUrl });
  if (found.zone) add({ field: "zone", label: "Zoning", value: found.zone.value, display: found.zone.value, source: `${found.zone.source}, ${on}`, sourceUrl: found.zone.sourceUrl });
  for (const k of ["maxFSR", "maxHt", "minSub"] as const) {
    const v = found[k];
    if (!v || !(cfg.controlKeys as readonly string[]).includes(k)) continue;
    const unit = CONTROL_UNITS[k];
    add({
      field: k,
      label: cfg.controlLabels[k] ?? k,
      value: v.value,
      display: unit === ":1" ? `${v.value}:1` : `${v.value.toLocaleString("en-AU")}${unit}`,
      source: `${v.source}, ${on}`,
      sourceUrl: v.sourceUrl,
      note: v.note,
    });
  }
  for (const c of found.checklist) {
    add({
      field: `check:${c.item}`,
      label: c.item,
      value: { s: c.status, n: c.note },
      display: [c.status, c.note].filter(Boolean).join(": "),
      source: `${c.source}, ${on}`,
      sourceUrl: c.sourceUrl,
    });
  }
  return out;
}

type Current = { empty: boolean; same: boolean; display: string };

function currentOf(site: SiteRow, p: Proposal): Current {
  if (p.field === "siteArea") {
    const v = site.site_area_m2;
    return { empty: v === null, same: v !== null && Math.round(v) === p.value, display: v === null ? "" : `${v.toLocaleString("en-AU")} m²` };
  }
  if (p.field === "frontage") {
    const v = site.frontage_m;
    return { empty: v === null, same: v !== null && Math.abs(v - (p.value as number)) < 0.05, display: v === null ? "" : `${v.toLocaleString("en-AU")} m` };
  }
  if (p.field === "location") {
    if (site.lat === null || site.lng === null) return { empty: true, same: false, display: "" };
    const q = p.value as { lat: number; lng: number };
    const close = Math.abs(site.lat - q.lat) < 0.0002 && Math.abs(site.lng - q.lng) < 0.0002;
    return { empty: false, same: close, display: `${site.lat.toFixed(6)}, ${site.lng.toFixed(6)}` };
  }
  if (p.field === "zone" || p.field === "council" || p.field === "lotDp" || p.field === "permissibility") {
    let v = (p.field === "lotDp" ? site.lot_dp : site[p.field])?.trim() ?? "";
    // "Check" is New site's default for permissibility: nothing known yet.
    const shown = v;
    if (p.field === "permissibility" && v === "Check") v = "";
    if (!v) return { empty: true, same: false, display: shown };
    return { empty: !v, same: !!v && v.toLowerCase() === String(p.value).toLowerCase(), display: v };
  }
  if (p.field.startsWith("check:")) {
    const c = readChecks(site.checks)[p.field.slice(6)];
    const q = p.value as { s: string; n: string };
    const s = c?.s ?? "";
    const n = c?.n ?? "";
    return { empty: !s && !n, same: s === q.s && n === q.n, display: [s, n].filter(Boolean).join(": ") };
  }
  const c = readControls(site.controls)[p.field as ControlKey];
  const v = c?.value ?? null;
  return { empty: v === null, same: v !== null && v === p.value, display: v === null ? "" : String(v) };
}

/** Writes one proposal's value into a site patch (unconfirmed, with its source). */
function write(site: SiteRow, meta: FieldMeta, patch: Record<string, unknown>, p: Proposal, runId: string, at: string): SiteRow {
  const m: MetaEntry = { source: p.source, sourceUrl: p.sourceUrl, accepted: false, runId, at };
  const set = (k: string, v: unknown) => {
    patch[k] = v;
    site = { ...site, [k]: v };
  };
  if (p.field === "siteArea") {
    set("site_area_m2", p.value);
    set("site_area_source", p.source);
    set("site_area_accepted", false);
  } else if (p.field === "frontage") {
    set("frontage_m", p.value);
    set("frontage_source", p.source);
    set("frontage_accepted", false);
  } else if (p.field === "location") {
    const q = p.value as { lat: number; lng: number };
    set("lat", q.lat);
    set("lng", q.lng);
    meta.fields.location = m;
  } else if (p.field === "zone" || p.field === "council" || p.field === "lotDp" || p.field === "permissibility") {
    set(p.field === "lotDp" ? "lot_dp" : p.field, p.value);
    meta.fields[p.field] = m;
  } else if (p.field.startsWith("check:")) {
    const item = p.field.slice(6);
    set("checks", { ...readChecks(site.checks), [item]: p.value as { s: string; n: string } });
    meta.checks[item] = m;
  } else {
    const controls = { ...((site.controls && typeof site.controls === "object" && !Array.isArray(site.controls) ? site.controls : {}) as Record<string, Json>) };
    controls[p.field] = { value: p.value as number, source: p.source, accepted: false };
    set("controls", controls);
  }
  return site;
}

/**
 * Compares proposals with the site as it is now: fills the empty fields and
 * marks the rest "same" or "pending". Returns the site patch (null if nothing
 * to write) and the proposals with their outcomes.
 */
export function planFill(site: SiteRow, proposals: Proposal[], runId: string, at: string): { patch: Record<string, unknown> | null; proposals: Proposal[] } {
  const meta = readFieldMeta(site.field_meta);
  const patch: Record<string, unknown> = {};
  let s = site;
  const out = proposals.map((p): Proposal => {
    const c = currentOf(s, p);
    if (p.hold) return { ...p, outcome: "pending", current: c.display };
    if (c.empty) {
      s = write(s, meta, patch, p, runId, at);
      return { ...p, outcome: "filled" };
    }
    if (c.same) return { ...p, outcome: "same" };
    return { ...p, outcome: "pending", current: c.display };
  });
  if (Object.keys(patch).length) patch.field_meta = writeFieldMeta(meta);
  return { patch: Object.keys(patch).length ? patch : null, proposals: out };
}

/** The site patch for accepting one pending proposal. */
export function acceptPatch(site: SiteRow, p: Proposal, runId: string, at: string): Record<string, unknown> {
  const meta = readFieldMeta(site.field_meta);
  const patch: Record<string, unknown> = {};
  write(site, meta, patch, p, runId, at);
  patch.field_meta = writeFieldMeta(meta);
  return patch;
}

/** Reads research_runs.proposals, dropping anything malformed. */
export function readProposals(json: Json | undefined): Proposal[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return [];
    const p = v as Record<string, Json>;
    if (typeof p.field !== "string" || typeof p.label !== "string" || typeof p.source !== "string" || typeof p.display !== "string") return [];
    if (!["filled", "same", "pending", "accepted", "rejected"].includes(String(p.outcome))) return [];
    return [p as unknown as Proposal];
  });
}
