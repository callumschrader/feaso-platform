/**
 * Saves when an application is lodged, the council's answer to a variation
 * certificate, the flood certification (approvals.ts) and evidence for the new lots (lot-evidence.ts). Database-taking,
 * tested against staging, in the pattern of evidence-run.ts: worked out again
 * on the server from fresh data, shown as before and after, guarded by the
 * version token, and written with the caller's own RLS client.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sydneyDay } from "../rules/label.ts";
import { isApprovalKey, planApproval } from "./approvals.ts";
import { planLotEvidence } from "./lot-evidence.ts";
import { evidenceFigures, fail, fresh, write, type EvidencePreview, type Fail } from "./evidence-run.ts";
import { runSave, type Actor, type SaveResult } from "./save.ts";
import type { SiteBundle } from "./types.ts";

async function planned(db: SupabaseClient, actor: Actor, siteId: string, token: string, key: unknown, raw: unknown, now: Date): Promise<{ ok: true; from: SiteBundle; to: SiteBundle } | Fail> {
  if (key !== "lotEvidence" && !isApprovalKey(key)) return fail("Nothing to save.");
  const f = await fresh(db, actor, siteId, token);
  if (!f.ok) return f;
  const ctx = { userId: actor.userId, at: now.toISOString(), today: sydneyDay(now) };
  const p = key === "lotEvidence" ? planLotEvidence(f.bundle, raw, ctx) : planApproval(f.bundle, key, raw, ctx);
  return p.ok ? { ok: true, from: f.bundle, to: p.bundle } : fail(p.errors.join(". "), p.errors);
}

export function previewApproval(db: SupabaseClient, actor: Actor, siteId: string, token: string, key: unknown, raw: unknown, now = new Date()): Promise<EvidencePreview | Fail> {
  return runSave(async () => {
    const p = await planned(db, actor, siteId, token, key, raw, now);
    return p.ok ? { ok: true as const, before: evidenceFigures(p.from, now), after: evidenceFigures(p.to, now), notes: [] } : p;
  });
}

/** `raw` null takes the answer off. */
export function saveApproval(db: SupabaseClient, actor: Actor, siteId: string, token: string, key: unknown, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const p = await planned(db, actor, siteId, token, key, raw, now);
    return p.ok ? write(db, p.from, key === "lotEvidence" ? { field_meta: p.to.site.field_meta } : { facts: p.to.site.facts }, now) : p;
  });
}
