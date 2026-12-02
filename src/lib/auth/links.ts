/**
 * Links that land on /auth/confirm. Pure, unit-tested.
 *
 * /auth/confirm verifies a `token_hash` server-side (works in any browser),
 * which is what the "copy invite link" button hands out and what the Supabase
 * email templates point at once SMTP is set up.
 */
export const LINK_TYPES = ["invite", "magiclink", "email", "recovery", "signup", "email_change"] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export function isLinkType(value: unknown): value is LinkType {
  return typeof value === "string" && (LINK_TYPES as readonly string[]).includes(value);
}

export function buildConfirmLink(siteUrl: string, tokenHash: string, type: LinkType, next: string): string {
  const url = new URL("/auth/confirm", siteUrl);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  url.searchParams.set("next", next);
  return url.toString();
}

/** Where to go after a link is verified when no `next` was given. */
export function defaultNextFor(type: LinkType | null): string {
  return type === "invite" || type === "recovery" ? "/auth/set-password" : "/";
}
