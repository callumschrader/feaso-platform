/**
 * Route rules shared by proxy.ts and the auth pages. Pure, unit-tested.
 */

/** The page asked for, put on each request by proxy.ts (which overwrites any the browser sent). */
export const PATH_HEADER = "x-jac-path";

/** Clears a session that has ended, then shows sign-in. */
export const SIGNED_OUT_PATH = "/auth/signed-out";

/** Where people are never sent back to: it would loop, or use up a link. */
const SIGN_IN_FLOW = ["/login", "/auth/confirm", "/auth/forgot", "/auth/mfa", SIGNED_OUT_PATH];

/** `path` with the page to come back to. */
export function withNext(path: string, raw: string | null | undefined): string {
  const next = safeNextPath(raw);
  return next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;
}

/** Routes reachable without a session. Everything else needs one. */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/auth/confirm" ||
    pathname === "/auth/forgot" ||
    pathname === "/auth/reset" ||
    pathname === SIGNED_OUT_PATH ||
    pathname.startsWith("/r/") // public report links (later phase)
  );
}

/**
 * Turns a user-supplied `next` value into a safe same-site path.
 * Anything that could leave the site (absolute URLs, //host, /\host,
 * javascript:) falls back to `fallback`.
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  try {
    const base = "http://same.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    // Never bounce back into the sign-in flow.
    if (SIGN_IN_FLOW.includes(url.pathname)) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
