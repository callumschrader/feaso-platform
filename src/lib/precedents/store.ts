/**
 * Reading and saving precedents (Package C2b). Database-taking, tested
 * against staging. Always the signed-in user's RLS client: every member reads
 * (Viewers too), Admins and Analysts add, Admins and whoever entered a row
 * change it, Admins delete. The database enforces all of it; these checks
 * only give a clearer message first.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Actor } from "../sites/save.ts";
import { parsePrecedent, streetKeyOf, type Precedent, type PrecedentLot } from "./precedents.ts";

type Fail = { ok: false; error: string; errors?: string[] };
const FAILED = "Couldn't save the precedent. Try again.";
const COLUMNS = "id, created_at, updated_at, created_by, address, street_key, suburb, council, lot_dp, da_number, route, pathway, outcome, lodged, decided, months_to_decide, site_area_m2, frontage_m, lots, fsr, approx, notes, source, source_url";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const lotsOf = (v: unknown): PrecedentLot[] =>
  Array.isArray(v)
    ? v.filter(isObj).map((l) => ({
        label: typeof l.label === "string" ? l.label : null,
        area_m2: typeof l.area_m2 === "number" ? l.area_m2 : null,
        frontage_m: typeof l.frontage_m === "number" ? l.frontage_m : null,
        gfa_m2: typeof l.gfa_m2 === "number" ? l.gfa_m2 : null,
      }))
    : [];

/** Everything in the organisation, newest decision first. */
export async function listPrecedents(db: SupabaseClient): Promise<Precedent[] | null> {
  const r = await db.from("precedents").select(COLUMNS).order("decided", { ascending: false, nullsFirst: false }).order("address");
  if (r.error) return null;
  return (r.data as unknown as Record<string, unknown>[]).map((p) => ({ ...(p as unknown as Precedent), lots: lotsOf(p.lots) }));
}

/** Precedents in one street (the site's): by street key. */
export async function precedentsInStreet(db: SupabaseClient, streetKey: string | null): Promise<Precedent[] | null> {
  if (!streetKey) return [];
  const r = await db.from("precedents").select(COLUMNS).eq("street_key", streetKey).order("decided", { ascending: false, nullsFirst: false });
  if (r.error) return null;
  return (r.data as unknown as Record<string, unknown>[]).map((p) => ({ ...(p as unknown as Precedent), lots: lotsOf(p.lots) }));
}

/** The sites the reader can see, by street key, for "linked sites". */
export async function sitesByStreet(db: SupabaseClient): Promise<Map<string, { id: string; address: string }[]>> {
  const out = new Map<string, { id: string; address: string }[]>();
  const r = await db.from("sites").select("id, address").order("address");
  if (r.error) return out;
  for (const s of r.data as { id: string; address: string | null }[]) {
    const key = s.address ? streetKeyOf(s.address) : null;
    if (key) out.set(key, [...(out.get(key) ?? []), { id: s.id, address: s.address! }]);
  }
  return out;
}

export const canAddPrecedent = (actor: Pick<Actor, "role">) => actor.role === "admin" || actor.role === "analyst";
export const canChangePrecedent = (actor: Pick<Actor, "role" | "userId">, p: Pick<Precedent, "created_by">) => actor.role === "admin" || (actor.role === "analyst" && p.created_by === actor.userId);

/** Adds a precedent, or changes one (`id`, guarded by the `updated_at` it was read with). */
export async function savePrecedent(db: SupabaseClient, actor: Actor, raw: unknown, existing?: { id: string; updatedAt: string }): Promise<{ ok: true; id: string } | Fail> {
  if (!canAddPrecedent(actor)) return { ok: false, error: "Viewers can't add precedents." };
  const p = parsePrecedent(raw);
  if (!p.ok) return { ok: false, error: "Check the precedent.", errors: p.issues };
  const row = { ...p.value, lots: p.value.lots, street_key: p.streetKey };
  if (existing) {
    const r = await db.from("precedents").update(row).eq("id", existing.id).eq("updated_at", existing.updatedAt).select("id");
    if (r.error) return { ok: false, error: r.error.code === "23505" ? "That DA number is already in the log." : FAILED };
    if (!r.data?.length) return { ok: false, error: "Someone else changed this precedent, or you can't change it. Reload to see it." };
    return { ok: true, id: existing.id };
  }
  const r = await db.from("precedents").insert({ ...row, org_id: actor.orgId, created_by: actor.userId }).select("id");
  if (r.error || !r.data?.length) return { ok: false, error: r.error?.code === "23505" ? "That DA number is already in the log." : FAILED };
  return { ok: true, id: (r.data[0] as { id: string }).id };
}

export async function deletePrecedent(db: SupabaseClient, actor: Actor, id: string): Promise<{ ok: true } | Fail> {
  if (actor.role !== "admin") return { ok: false, error: "Only Admins can delete a precedent." };
  const r = await db.from("precedents").delete().eq("id", id).select("id");
  if (r.error || !r.data?.length) return { ok: false, error: "Couldn't delete the precedent. Reload and try again." };
  return { ok: true };
}
