import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, PATH_HEADER, safeNextPath } from "@/lib/auth/paths";
import { readPublicSupabaseConfig } from "@/lib/supabase/config";

/**
 * Next 16 Proxy (formerly middleware), Node runtime.
 *  1. Refreshes the Supabase session cookie on every request.
 *  2. Optimistic gate: no valid session → /login?next=… (except public paths).
 *  3. Tells the page which address was asked for, so sign-in and the 2FA step
 *     can come back to it. Always overwritten: the browser's own is never used.
 * Authorisation (membership, role, 2FA) happens in src/lib/auth/session.ts
 * and in RLS, never only here.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  request.headers.set(PATH_HEADER, `${pathname}${search}`);

  const config = readPublicSupabaseConfig();
  if (!config.ok) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(cacheHeaders ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Verifies the JWT and refreshes it when needed (writes cookies via setAll).
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
    return withCookies(NextResponse.redirect(url), response);
  }

  if (signedIn && pathname === "/login") {
    const url = new URL(safeNextPath(request.nextUrl.searchParams.get("next")), request.nextUrl);
    return withCookies(NextResponse.redirect(url), response);
  }

  return response;
}

/** Carry refreshed session cookies over to a redirect response. */
function withCookies(target: NextResponse, source: NextResponse) {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
  return target;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
