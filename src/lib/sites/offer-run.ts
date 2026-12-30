/**
 * Saving the offer pack (Package C3): its settings, then each frozen version
 * with its PDF. Database-taking, tested against staging. Everything uses the
 * caller's RLS client, so the database decides who may: Admins and the site's
 * owner write and open PDFs; other Analysts read the page; Viewers get nothing.
 *
 * None of it changes the site's figures, To resolve or the Sites list.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { OPEN_SECONDS, REPORT_BUCKET } from "../documents/files.ts";
import { sydneyDay } from "../rules/label.ts";
import { versionToken } from "./edit.ts";
import { siteGates } from "./gates.ts";
import { isUuid, loadSiteBundle } from "./load.ts";
import { parseOffer, readOffer } from "./offer.ts";
import { offerConditions } from "./offer-conditions.ts";
import { PACK_SCHEMA, packBasis, packContent, type PackSnapshot } from "./offer-pack.ts";
import { packPdf } from "./pack-pdf.ts";
import { evaluateSite } from "./results.ts";
import { CONFLICT, editProblem, guardedUpdate, mayEdit, NOT_ALLOWED, NOT_FOUND, runSave, type Actor, type SaveResult } from "./save.ts";
import type { SiteBundle } from "./types.ts";

type Fail = Extract<SaveResult, { ok: false }>;
const fail = (error: string, errors?: string[]): Fail => ({ ok: false, error, ...(errors ? { errors } : {}) });
const AGAIN = "Something went wrong. Try again.";
export const NOTHING_NEW = "Nothing has changed since the last version.";
export const CANT_PACK = "The figures don't calculate yet, so there's nothing to put in an offer pack.";
export const NO_PACK = "That offer pack is no longer here.";

/** `reading`: opening a saved pack, which an archived site still allows. */
async function editable(db: SupabaseClient, actor: Actor, siteId: string, reading = false): Promise<{ ok: true; bundle: SiteBundle } | Fail> {
  const bundle = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!bundle || bundle.site.org_id !== actor.orgId) return fail(NOT_FOUND);
  const problem = reading ? (mayEdit(actor, bundle) ? null : NOT_ALLOWED) : editProblem(actor, bundle);
  return problem ? fail(problem) : { ok: true, bundle };
}

/** What the page was showing: the site's version and the offer's. A save from an older page is refused. */
export const offerToken = (bundle: SiteBundle): string => `${versionToken(bundle)}|${bundle.offer?.updated_at ?? ""}`;

/** Saves the margins, conditions and mitigations. Only what differs from the suggestion keeps its own wording. */
export function saveOffer(db: SupabaseClient, actor: Actor, siteId: string, token: string, raw: unknown, now = new Date()): Promise<SaveResult> {
  return runSave(async () => {
    const at = await editable(db, actor, siteId);
    if (!at.ok) return at;
    const { bundle } = at;
    if (offerToken(bundle) !== token) return fail(CONFLICT);
    const parsed = parseOffer(raw, readOffer(bundle).orgTarget);
    if (!parsed.ok) return fail("Some values need fixing.", parsed.errors);
    const v = parsed.value;
    const today = sydneyDay(now);
    const stage = siteGates(bundle, evaluateSite(bundle, now), today);
    const suggested = new Map(offerConditions({ ...bundle, offer: null }, stage.resolve, stage.evaluation, today).map((c) => [c.key, c.text]));
    const conditions = v.conditions.map((c) => (c.text === suggested.get(c.key) ? { ...c, text: null } : c));
    const patch = { target_margin_pct: v.target, min_margin_pct: v.min, conditions, risks: v.risks, updated_by: actor.userId };
    if (bundle.offer) return (await guardedUpdate(db, "site_offers", bundle.offer.id, bundle.offer.updated_at, patch)) ? { ok: true } : fail(CONFLICT);
    const r = await db.from("site_offers").insert({ org_id: actor.orgId, site_id: siteId, ...patch }).select("id");
    if (r.error) {
      if (r.error.code === "23505") return fail(CONFLICT);
      console.error("offer save failed:", r.error.code);
      return fail(AGAIN);
    }
    return { ok: true };
  });
}

/** Freezes the pack as the next version, with its PDF. The row goes first: storage refuses a path with no row. */
export function savePack(db: SupabaseClient, actor: Actor, siteId: string, token: string, now = new Date()): Promise<{ ok: true; id: string; version: number } | Fail> {
  return runSave(async () => {
    const at = await editable(db, actor, siteId);
    if (!at.ok) return at;
    const { bundle } = at;
    if (offerToken(bundle) !== token) return fail(CONFLICT);
    const today = sydneyDay(now);
    const results = evaluateSite(bundle, now);
    const stage = siteGates(bundle, results, today);
    const content = packContent(bundle, results, stage.resolve, stage.evaluation, today);
    if (!content) return fail(CANT_PACK);
    const basis = packBasis(content);
    const last = bundle.packs?.[0];
    if (last?.basis === basis) return fail(NOTHING_NEW);
    const version = (last?.version ?? 0) + 1;
    const pdf = await packPdf(content, { version, savedOn: today });
    const id = randomUUID();
    const path = `${actor.orgId}/${siteId}/${id}.pdf`;
    const snapshot: PackSnapshot = { schema: PACK_SCHEMA, basis, savedOn: today, content };
    const row = await db.from("reports").insert({ id, org_id: actor.orgId, site_id: siteId, scenario_id: bundle.scenario?.id ?? null, kind: "offer_pack", version, snapshot, pdf_path: path }).select("id");
    if (row.error) {
      // Two saves at once: only one gets the version number.
      if (row.error.code === "23505") return fail(CONFLICT);
      console.error("offer pack row failed:", row.error.code);
      return fail(AGAIN);
    }
    const up = await db.storage.from(REPORT_BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (up.error) {
      console.error("offer pack upload failed:", up.error.name);
      const gone = await db.from("reports").delete().eq("id", id).select("id");
      if (gone.error || !gone.data.length) console.error("offer pack row left without a file");
      return fail("Couldn't save the PDF. Try again.");
    }
    return { ok: true as const, id, version };
  });
}

/** A link to a pack's PDF that works for 60 seconds. Recorded in the audit log first: no record, no link. */
export async function openPack(db: SupabaseClient, actor: Actor, siteId: string, packId: string): Promise<{ ok: true; url: string } | Fail> {
  const at = await editable(db, actor, siteId, true);
  if (!at.ok) return at;
  if (!isUuid(packId)) return fail(NO_PACK);
  const r = await db.from("reports").select("id, pdf_path, version").eq("id", packId).eq("site_id", siteId).eq("kind", "offer_pack").maybeSingle();
  if (r.error || !r.data?.pdf_path) return fail(NO_PACK);
  const audit = await db.rpc("log_event", { p_org_id: actor.orgId, p_action: "export", p_entity: "reports", p_entity_id: packId, p_detail: { event: "open_offer_pack", site_id: siteId, version: r.data.version } });
  if (audit.error) {
    console.error("offer pack audit failed:", audit.error.code);
    return fail(AGAIN);
  }
  const link = await db.storage.from(REPORT_BUCKET).createSignedUrl(r.data.pdf_path as string, OPEN_SECONDS);
  return link.error ? fail(NO_PACK) : { ok: true, url: link.data.signedUrl };
}
