/**
 * Two-factor rule: Admins must pass TOTP (session aal2). Pure, unit-tested.
 * The database enforces the same rule (migration …_admin_requires_mfa).
 */
export type Role = "admin" | "analyst" | "viewer";
export type MfaStep = "none" | "enroll" | "challenge";

export function mfaStep(input: {
  role: Role | null;
  aal: string | null | undefined;
  hasVerifiedFactor: boolean;
}): MfaStep {
  if (input.role !== "admin") return "none";
  if (input.aal === "aal2") return "none";
  return input.hasVerifiedFactor ? "challenge" : "enroll";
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
