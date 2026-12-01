/**
 * The public base URL used in invite and sign-in links. Pure, unit-tested.
 * NEXT_PUBLIC_SITE_URL wins (set it on Vercel); otherwise the request's own
 * origin, which is what local development needs.
 */
export function resolveSiteUrl(
  configured: string | undefined,
  request: { host: string | null; proto: string | null },
): string | null {
  const fromEnv = normaliseBaseUrl(configured);
  if (fromEnv) return fromEnv;
  if (!request.host) return null;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.host);
  const proto = request.proto === "http" || local ? "http" : "https";
  return normaliseBaseUrl(`${proto}://${request.host}`);
}

export function normaliseBaseUrl(raw: string | undefined | null): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}
