/**
 * sites.field_meta (Phase 5a): the source and Confirmed flag of site fields
 * that have no flag of their own, and of checklist items. A field without an
 * entry counts as confirmed (as site area and frontage did in 4b-3), so sites
 * entered by hand behave exactly as before. Pure, tested.
 */
import { AUTHORITIES, type Authority } from "./facts.ts";
import type { Json, SiteRow } from "./types.ts";

/** Source recorded when someone changes a researched value by hand. */
export const BY_HAND = "Entered by hand";

export const FIELD_META_KEYS = ["zone", "permissibility", "council", "lotDp", "location", "pathway"] as const;
export type FieldMetaKey = (typeof FIELD_META_KEYS)[number];

/** The sites column each text field is stored in. */
export const META_COLUMN: Record<Exclude<FieldMetaKey, "location">, keyof SiteRow> = {
  zone: "zone",
  permissibility: "permissibility",
  council: "council",
  lotDp: "lot_dp",
  pathway: "pathway",
};

export type MetaEntry = { source: string | null; sourceUrl: string | null; accepted: boolean; runId: string | null; at: string | null; /** Set when a document gave the value (C1): a weaker source's difference is then settled. */ authority?: Authority ; /** The new lots' entry only (lot-evidence.ts). */ evidence?: LotEvidence } & PermissionMeta;

/** Why two new Torrens lots are acceptable, and which lots it was about. */
export type LotEvidence = { kind: "pre_da" | "planner" | "comparable"; date: string; note: string; areas: [number, number]; widths: [number, number]; by: string | null };

const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && x > 0) ? [v[0], v[1]] : null);
function lotEvidence(v: unknown): LotEvidence | null {
  if (!isObj(v)) return null;
  const kind = (["pre_da", "planner", "comparable"] as const).find((k) => k === v.kind);
  const [areas, widths, date, note] = [pair(v.areas), pair(v.widths), str(v.date), str(v.note)];
  return kind && areas && widths && date && note ? { kind, date, note, areas, widths, by: str(v.by) } : null;
}

/** Permissibility only (D3): a person's own answer with its reason, and what an applied s10.7 certificate says about dual occupancy. */
export type PermissionMeta = {
  override?: { reason: string; by: string | null; at: string | null };
  certificate?: { answer: "Permitted" | "Prohibited"; source: string | null; at: string | null };
};

function permissionMeta(v: Record<string, unknown>): PermissionMeta {
  const { override: o, certificate: c } = v;
  return {
    ...(isObj(o) && str(o.reason) ? { override: { reason: str(o.reason)!, by: str(o.by), at: str(o.at) } } : {}),
    ...(isObj(c) && (c.answer === "Permitted" || c.answer === "Prohibited") ? { certificate: { answer: c.answer, source: str(c.source), at: str(c.at) } } : {}),
  };
}

export type FieldMeta = { fields: Partial<Record<FieldMetaKey, MetaEntry>>; checks: Record<string, MetaEntry> };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const httpUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

function entry(v: unknown): MetaEntry | null {
  if (!isObj(v)) return null;
  const authority = AUTHORITIES.find((a) => a === v.authority);
  const evidence = lotEvidence(v.evidence);
  return { source: str(v.source), sourceUrl: httpUrl(v.sourceUrl), accepted: v.accepted !== false, runId: str(v.runId), at: str(v.at), ...(authority ? { authority } : {}), ...(evidence ? { evidence } : {}), ...permissionMeta(v) };
}

export function readFieldMeta(json: Json | undefined): FieldMeta {
  const out: FieldMeta = { fields: {}, checks: {} };
  if (!isObj(json)) return out;
  for (const k of FIELD_META_KEYS) {
    const e = entry(json[k]);
    if (e) out.fields[k] = e;
  }
  if (isObj(json.checks)) {
    for (const [item, v] of Object.entries(json.checks)) {
      const e = entry(v);
      if (e) out.checks[item] = e;
    }
  }
  return out;
}

/** Back to the stored shape (no empty keys). */
export function writeFieldMeta(meta: FieldMeta): Json {
  const out: Record<string, Json> = {};
  for (const [k, e] of Object.entries(meta.fields)) if (e) out[k] = { ...e };
  if (Object.keys(meta.checks).length) out.checks = Object.fromEntries(Object.entries(meta.checks).map(([k, e]) => [k, { ...e }]));
  return out;
}

/** Field-meta keys whose value isn't confirmed yet. */
export function unconfirmedMeta(site: Pick<SiteRow, "field_meta">): FieldMetaKey[] {
  const m = readFieldMeta(site.field_meta);
  return FIELD_META_KEYS.filter((k) => m.fields[k]?.accepted === false);
}
