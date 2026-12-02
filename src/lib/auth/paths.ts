/**
 * Route rules shared by proxy.ts and the auth pages. Pure, unit-tested.
 */

/** Routes reachable without a session. Everything else needs one. */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/auth/confirm" ||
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
    if (url.pathname === "/login" || url.pathname === "/auth/confirm") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
