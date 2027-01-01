import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { safeNextPath, withNext } from "@/lib/auth/paths";
import { getCurrentUser } from "@/lib/auth/session";

/**
 * After "Sign out", and for a session that has ended but whose token still
 * looks valid (2FA turned on or reset elsewhere). Pages can't clear cookies,
 * and proxy.ts would send such a session from /login straight back. Someone
 * still signed in isn't signed out: a link here from another site does nothing.
 *
 * A page that moves on, not a redirect: the app's router would follow a
 * redirect without reloading, keeping the last session's screens, and an old
 * 2FA page would then send the next sign-in to where that one was going.
 */
export async function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get("next");
  let to = safeNextPath(next);
  if (!(await getCurrentUser())) {
    const jar = await cookies();
    for (const { name } of jar.getAll()) if (/^sb-.+-auth-token/.test(name)) jar.delete(name);
    to = withNext("/login", next);
  }
  return new Response("<!doctype html><title>JACulator</title>", { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", refresh: `0;url=${to}` } });
}
