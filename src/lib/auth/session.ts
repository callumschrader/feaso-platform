import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mfaStep, type MfaStep, type Role } from "./mfa";
import { resolveSiteUrl } from "./site-url";

/**
 * Data Access Layer for authentication. Every protected page, layout and
 * server action calls requireUser() or requireAdmin(); proxy.ts only does an
 * optimistic "is there a session?" redirect. RLS is the final gate.
 *
 * Deliberately not cached across requests: a role change or removal takes
 * effect on the user's next request. React cache() only de-duplicates calls
 * within one render.
 */

export type CurrentUser = {
  id: string;
  email: string | null;
  aal: string | null;
  membership: {
    orgId: string;
    role: Role;
    displayName: string | null;
  } | null;
  mfa: MfaStep;
};

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Request time only: Supabase reads the clock (Date.now) when it loads the
  // session, which Cache Components refuses inside any prerender, including
  // the runtime App Shell prerender that partial prefetching does.
  await connection();
  const supabase = await createSupabaseServerClient();

  // getClaims() verifies the JWT (signature + expiry); never trust getSession() on the server.
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const claims = data.claims;

  // Own membership row is always readable, even for an Admin before 2FA.
  const { data: rows } = await supabase
    .from("memberships")
    .select("org_id, role, display_name")
    .eq("user_id", claims.sub)
    .order("created_at")
    .limit(1);
  const row = rows?.[0];
  const membership = row
    ? { orgId: row.org_id as string, role: row.role as Role, displayName: (row.display_name as string | null) ?? null }
    : null;

  let hasVerifiedFactor = false;
  if (membership?.role === "admin" && claims.aal !== "aal2") {
    const factors = await supabase.auth.mfa.listFactors();
    hasVerifiedFactor = (factors.data?.totp ?? []).some((f) => f.status === "verified");
  }

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    aal: typeof claims.aal === "string" ? claims.aal : null,
    membership,
    mfa: mfaStep({ role: membership?.role ?? null, aal: claims.aal as string | undefined, hasVerifiedFactor }),
  };
});

export type Member = CurrentUser & { membership: NonNullable<CurrentUser["membership"]> };

/**
 * Signed in, a member of an organisation, and (for Admins) past 2FA.
 * `allowMfaPending` is only for the 2FA and set-password pages themselves.
 */
export async function requireUser(opts: { allowMfaPending?: boolean } = {}): Promise<Member> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.membership) redirect("/no-access");
  if (user.mfa !== "none" && !opts.allowMfaPending) redirect("/auth/mfa");
  return user as Member;
}

/** Admin role with a 2FA (aal2) session. Anyone else is sent home. */
export async function requireAdmin(): Promise<Member> {
  const user = await requireUser();
  if (user.membership.role !== "admin") redirect("/");
  return user;
}

/** Base URL for links we hand out (invites, sign-in links). */
export async function getSiteUrl(): Promise<string> {
  const h = await headers();
  const url = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL, {
    host: h.get("x-forwarded-host") ?? h.get("host"),
    proto: h.get("x-forwarded-proto"),
  });
  if (!url) throw new Error("Cannot work out the site URL. Set NEXT_PUBLIC_SITE_URL.");
  return url;
}
