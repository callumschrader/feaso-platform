/**
 * Who a site belongs to and who it's shared with (site_shares). The database
 * decides access (private.my_share); this names people and saves shares.
 * Tested against staging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "./load.ts";
import type { SiteBundle, SiteRow, SiteShare } from "./types.ts";
import type { Actor, SaveResult } from "./save.ts";

export type Role = Actor["role"];
export type Member = { id: string; name: string; role: Role };

export const FORMER = "a former member";

/**
 * Everyone in the organisation, by the name they were invited with, else the
 * part of their email before the @ (which only the secret key can read).
 * Null when the list can't be read.
 */
export async function loadMembers(db: SupabaseClient, secret: SupabaseClient, orgId: string): Promise<Member[] | null> {
  const r = await db.from("memberships").select("user_id, display_name, role").eq("org_id", orgId).order("created_at");
  if (r.error) {
    console.error("members failed:", r.error.code);
    return null;
  }
  return Promise.all(
    (r.data as { user_id: string; display_name: string | null; role: Role }[]).map(async (m) => {
      const name = m.display_name?.trim() || (await secret.auth.admin.getUserById(m.user_id)).data.user?.email?.split("@")[0] || "a member with no name";
      return { id: m.user_id, name, role: m.role };
    }),
  );
}

/** The creator's name; null when the members couldn't be read. */
export function creatorName(members: readonly Member[] | null, createdBy: string | null | undefined): string | null {
  if (!members) return null;
  return members.find((m) => m.id === createdBy)?.name ?? FORMER;
}

/** Admins, and the Analyst who created the site. Edit access isn't enough. */
export function canShare(actor: Actor, site: Pick<SiteRow, "org_id" | "created_by">): boolean {
  return site.org_id === actor.orgId && (actor.role === "admin" || (actor.role === "analyst" && site.created_by === actor.userId));
}

/** `access` is what the share gives now: a Viewer only ever views. */
export type SharedWith = Member & { access: SiteShare["access"] };
export type ShareView = { shared: SharedWith[]; others: Member[] };

/** Who has the site and who could: not Admins (they see every site) and not its creator. */
export function shareView(bundle: Pick<SiteBundle, "site" | "shares">, members: readonly Member[]): ShareView {
  const access = new Map((bundle.shares ?? []).map((s) => [s.user_id, s.access]));
  const people = members.filter((m) => m.role !== "admin" && m.id !== bundle.site.created_by);
  return {
    shared: people.flatMap((m) => (access.has(m.id) ? [{ ...m, access: m.role === "viewer" ? ("view" as const) : access.get(m.id)! }] : [])),
    others: people.filter((m) => !access.has(m.id)),
  };
}

/** The line at the top of every page of a site this person can't change; null when they can. */
export function viewOnlyText(o: { mayEdit: boolean; archived: boolean; owner: string | null }): string | null {
  const whose = `this site belongs to ${o.owner ?? "someone else"}`;
  if (o.archived) return o.mayEdit ? "View only — archived" : `View only — archived, and ${whose}`;
  return o.mayEdit ? null : `View only — ${whose}`;
}

const FAILED = "Couldn't save. Try again.";
export const CANT_SHARE = "Only an Admin or the person who created this site can share it.";
export const VIEWER_ONLY_VIEW = "A Viewer can only be given view access.";
export const NOT_A_MEMBER = "They're no longer a member. Reload the page.";

/** Gives, changes or (null) removes one person's access, as the user: RLS has the final say. */
export async function setShare(db: SupabaseClient, actor: Actor, siteId: string, userId: string, access: unknown): Promise<SaveResult> {
  if (access !== null && access !== "view" && access !== "edit") return { ok: false, error: "Choose view or edit." };
  if (!isUuid(siteId) || !isUuid(userId)) return { ok: false, error: FAILED };
  const s = await db.from("sites").select("org_id, created_by").eq("id", siteId).maybeSingle();
  if (s.error) return { ok: false, error: FAILED };
  if (!s.data) return { ok: false, error: "Site not found." };
  if (!canShare(actor, s.data as Pick<SiteRow, "org_id" | "created_by">)) return { ok: false, error: CANT_SHARE };
  const mine = <T extends { eq(c: string, v: string): T }>(q: T) => q.eq("site_id", siteId).eq("user_id", userId);
  const explain = (code: string): SaveResult => {
    if (code === "23514") return { ok: false, error: VIEWER_ONLY_VIEW };
    if (code === "23503") return { ok: false, error: NOT_A_MEMBER };
    console.error("share failed:", code);
    return { ok: false, error: FAILED };
  };
  if (access === null) {
    const r = await mine(db.from("site_shares").delete());
    return r.error ? explain(r.error.code) : { ok: true };
  }
  const changed = await mine(db.from("site_shares").update({ access })).select("id");
  if (changed.error) return explain(changed.error.code);
  if (changed.data.length) return { ok: true };
  const added = await db.from("site_shares").insert({ org_id: actor.orgId, site_id: siteId, user_id: userId, access });
  return added.error ? explain(added.error.code) : { ok: true };
}
