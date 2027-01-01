/**
 * Two-factor rule: Admins must have it; for Analysts and Viewers it's their
 * choice. Anyone with it on gives a code at each new sign-in (session aal2).
 * Pure, unit-tested. The database enforces the same rule
 * (private.org_role, migration …_optional_two_factor).
 */
export type Role = "admin" | "analyst" | "viewer";
/** `offer`: an Admin reset theirs. They set it up again, or leave it off. */
export type MfaStep = "none" | "enroll" | "challenge" | "offer";

export function mfaStep(input: {
  role: Role | null;
  aal: string | null | undefined;
  hasVerifiedFactor: boolean;
  wasReset?: boolean;
}): MfaStep {
  if (!input.role) return "none";
  if (input.hasVerifiedFactor) return input.aal === "aal2" ? "none" : "challenge";
  // Whatever the session says: an Admin whose authenticator was removed has no database access.
  if (input.role === "admin") return "enroll";
  return input.wasReset ? "offer" : "none";
}

/** Accepts "123456" or "123 456"; returns the 6 digits or null. */
export function parseTotpCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/\s+/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * Supabase returns the QR code as "data:image/svg+xml;utf-8,<svg…>" with raw
 * SVG text. Re-encode it so it is a valid data URL for an <img>.
 */
export function qrDataUrl(qr: string): string | null {
  const svgStart = qr.indexOf("<svg");
  if (svgStart === -1) return qr.startsWith("data:image/") ? qr : null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.slice(svgStart))}`;
}
