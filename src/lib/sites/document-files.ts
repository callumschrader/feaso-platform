/**
 * Removing uploaded files (Package C1). Files live in storage, not in the
 * database, so deleting a site's rows would leave them behind: they go first,
 * the offer packs' PDFs (C3) included.
 * Takes the user's RLS client. Tested against staging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, REPORT_BUCKET } from "../documents/files.ts";
import { readArchive } from "./archive.ts";
import type { Json } from "./types.ts";

/** Files on sites Not proceeding for this long are offered for removal. Nothing is removed by itself. */
export const KEEP_DAYS = 90;

/** True only when storage says the file is gone. */
export async function fileGone(db: SupabaseClient, path: string): Promise<boolean> {
  const cut = path.lastIndexOf("/");
  const l = await db.storage.from(BUCKET).list(path.slice(0, cut), { limit: 100 });
  return !l.error && !l.data.some((f) => f.name === path.slice(cut + 1));
}

/** Deletes every file of a site. False when any is, or may be, left. */
export async function removeSiteFiles(db: SupabaseClient, orgId: string, siteId: string): Promise<boolean> {
  const folder = `${orgId}/${siteId}`;
  for (const name of [BUCKET, REPORT_BUCKET]) {
    const bucket = db.storage.from(name);
    const files = await bucket.list(folder, { limit: 1000 });
    if (files.error) return false;
    if (files.data.length && (await bucket.remove(files.data.map((f) => `${folder}/${f.name}`))).error) return false;
    const left = await bucket.list(folder, { limit: 1 });
    if (left.error || left.data.length) return false;
  }
  return true;
}

export type OldFiles = { siteId: string; name: string; files: number; bytes: number; since: string };

/** Sites Not proceeding for 90 days or more that still hold files. */
export async function oldFiles(db: SupabaseClient, orgId: string, now = new Date()): Promise<OldFiles[] | null> {
  const [sites, docs] = await Promise.all([
    db.from("sites").select("id, name, not_proceeding").eq("org_id", orgId).eq("status", "not_proceeding"),
    db.from("site_documents").select("site_id, size_bytes").eq("org_id", orgId).neq("status", "deleted"),
  ]);
  if (sites.error || docs.error) return null;
  return (sites.data as { id: string; name: string; not_proceeding: Json }[]).flatMap((s) => {
    const at = readArchive(s.not_proceeding)?.at;
    const mine = (docs.data as { site_id: string; size_bytes: number }[]).filter((d) => d.site_id === s.id);
    if (!at || !mine.length || now.getTime() - Date.parse(at) < KEEP_DAYS * 86_400_000) return [];
    return [{ siteId: s.id, name: s.name, files: mine.length, bytes: mine.reduce((t, d) => t + Number(d.size_bytes), 0), since: at }];
  });
}
