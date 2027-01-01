import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mfaStep, type MfaStep, type Role } from "./mfa";
import { PATH_HEADER, SIGNED_OUT_PATH, withNext } from "./paths";
import { resolveSiteUrl } from "./site-url";
import { promptDismissed, sessionEnded, twoFactorOn, wasReset } from "./two-factor";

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
    id: string;
    orgId: string;
    role: Role;
    displayName: string | null;
  } | null;
  mfa: MfaStep;
  twoFactor: { on: boolean; promptDismissed: boolean };
};

/** Null when nobody is signed in, or the session has ended (signed out everywhere, or removed). */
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

  // Supabase is asked about every session, whatever its token says: the token
  // outlives a 2FA reset by up to an hour, and may predate 2FA being turned on.
  // Own membership row is always readable, even before 2FA.
  const [{ data: rows }, auth] = await Promise.all([
    supabase.from("memberships").select("id, org_id, role, display_name").eq("user_id", claims.sub).order("created_at").limit(1),
    supabase.auth.getUser().then((r) => (r.error && !sessionEnded(r.error) ? supabase.auth.getUser() : r)),
  ]);
  if (auth.error) {
    if (sessionEnded(auth.error)) return null;
    // Never read as "2FA is off".
    throw new Error(`Couldn't check the session: ${auth.error.code ?? auth.error.status ?? "no answer"}`);
  }
  const row = rows?.[0];
  const membership = row
    ? { id: row.id as string, orgId: row.org_id as string, role: row.role as Role, displayName: (row.display_name as string | null) ?? null }
    : null;

  const on = twoFactorOn(auth.data.user);

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    aal: typeof claims.aal === "string" ? claims.aal : null,
    membership,
    mfa: mfaStep({ role: membership?.role ?? null, aal: claims.aal as string | undefined, hasVerifiedFactor: on, wasReset: wasReset(auth.data.user) }),
    twoFactor: { on, promptDismissed: promptDismissed(auth.data.user) },
  };
});

export type Member = CurrentUser & { membership: NonNullable<CurrentUser["membership"]> };

/**
 * Signed in, a member of an organisation, and past 2FA if it's on or needed.
 * Anyone sent to sign in or to 2FA comes back to the page they asked for.
 * `allowMfaPending` is only for the 2FA and set-password pages themselves.
 */
export async function requireUser(opts: { allowMfaPending?: boolean } = {}): Promise<Member> {
  const user = await getCurrentUser();
  const asked = (await headers()).get(PATH_HEADER);
  // Not straight to /login: proxy.ts would send a session that ended but still looks valid back here.
  if (!user) redirect(withNext(SIGNED_OUT_PATH, asked));
  if (!user.membership) redirect("/no-access");
  if (user.mfa !== "none" && !opts.allowMfaPending) redirect(withNext("/auth/mfa", asked));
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
