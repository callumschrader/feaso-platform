/**
 * Backfill of research sales' distances (research improvements part 1 fixed
 * the bug that stored every research sale with no distance). Finds research
 * sales (source 'claude') with no distance on sites that have a point, places
 * each with the fixed placement (locateSale: own address, then the parent lot
 * of a lettered address), and writes ONLY distance_m, distance_basis and,
 * when the register matched the sale's own address, the address key. Nothing
 * else on the row changes. Each write is guarded by the row's updated_at.
 *
 * Run through scripts/backfill-sale-distances.mts (dry run unless --apply)
 * with the secret key; the audit trigger records each update (user: none).
 * Tested against staging with a replayed register.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FetchFn } from "../planning/arcgis.ts";
import { distanceM, type DistanceBasis } from "../research/comps.ts";
import { propertyKey } from "../research/dedupe.ts";
import { locateSale, type Located, type PlaceWhy } from "../research/locate.ts";

export type BackfillSale = { id: string; site_id: string; address: string; address_key: string | null; updated_at: string };

export type BackfillPatch = { distance_m: number; distance_basis: DistanceBasis; address_key?: string };

/** What to write for one sale, given where it was placed and where its site is; null when it can't be placed. */
export function backfillPatch(sale: Pick<BackfillSale, "address" | "address_key">, located: Located, site: { lat: number; lng: number } | null): BackfillPatch | null {
  if (!located.placed || !located.basis || !site) return null;
  const patch: BackfillPatch = { distance_m: distanceM(site, located.placed.point), distance_basis: located.basis };
  const key = located.placed.official ? propertyKey(sale.address, located.placed.official) : null;
  if (key && key !== sale.address_key) patch.address_key = key;
  return patch;
}

export type BackfillRow = { site: string; address: string; outcome: "write" | "not placed" | "site not located"; why: PlaceWhy | null; distance: number | null; basis: DistanceBasis | null; newKey: string | null };

export type BackfillPlan = {
  rows: BackfillRow[];
  writes: { id: string; seenUpdatedAt: string; patch: BackfillPatch }[];
};

/** Plans the backfill for an organisation (reads only). */
export async function planDistanceBackfill(db: SupabaseClient, orgId: string, fetchFn: FetchFn, opts: { concurrency?: number; locate?: typeof locateSale } = {}): Promise<BackfillPlan> {
  const sales = await db.from("sales_evidence").select("id, site_id, address, address_key, updated_at").eq("org_id", orgId).eq("source", "claude").is("distance_m", null).order("site_id").order("address");
  if (sales.error) throw new Error(`sales: ${sales.error.message}`);
  const rowsIn = (sales.data ?? []) as BackfillSale[];
  const siteIds = [...new Set(rowsIn.map((s) => s.site_id))];
  const sites = siteIds.length ? await db.from("sites").select("id, name, lat, lng").in("id", siteIds) : { data: [], error: null };
  if (sites.error) throw new Error(`sites: ${sites.error.message}`);
  const byId = new Map((sites.data ?? []).map((s) => [s.id as string, s as { id: string; name: string; lat: number | null; lng: number | null }]));
  const locate = opts.locate ?? locateSale;

  const plan: BackfillPlan = { rows: [], writes: [] };
  const queue = [...rowsIn];
  const results = new Map<string, Located>();
  // A few lookups at a time: the register is a shared public service.
  await Promise.all(
    Array.from({ length: Math.max(1, opts.concurrency ?? 3) }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const site = byId.get(s.site_id);
        if (site?.lat == null || site?.lng == null) continue;
        results.set(s.id, await locate(fetchFn, s.address));
      }
    }),
  );
  for (const s of rowsIn) {
    const site = byId.get(s.site_id);
    const name = site?.name ?? s.site_id;
    const origin = site?.lat != null && site?.lng != null ? { lat: site.lat, lng: site.lng } : null;
    if (!origin) {
      plan.rows.push({ site: name, address: s.address, outcome: "site not located", why: null, distance: null, basis: null, newKey: null });
      continue;
    }
    const located = results.get(s.id) ?? { placed: null, why: "error" as const, basis: null };
    const patch = backfillPatch(s, located, origin);
    plan.rows.push({ site: name, address: s.address, outcome: patch ? "write" : "not placed", why: located.why, distance: patch?.distance_m ?? null, basis: patch?.distance_basis ?? null, newKey: patch?.address_key ?? null });
    if (patch) plan.writes.push({ id: s.id, seenUpdatedAt: s.updated_at, patch });
  }
  return plan;
}

/** Writes the planned patches; a row changed since it was read is left alone and listed. */
export async function applyDistanceBackfill(db: SupabaseClient, plan: BackfillPlan): Promise<{ written: number; changedMeanwhile: string[] }> {
  let written = 0;
  const changedMeanwhile: string[] = [];
  for (const w of plan.writes) {
    const res = await db.from("sales_evidence").update(w.patch).eq("id", w.id).eq("updated_at", w.seenUpdatedAt).is("distance_m", null).select("id");
    if (res.error) throw new Error(`sale ${w.id}: ${res.error.message}`);
    if (res.data?.length) written++;
    else changedMeanwhile.push(w.id);
  }
  return { written, changedMeanwhile };
}
