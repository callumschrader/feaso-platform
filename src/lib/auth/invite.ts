/**
 * Validation for the Admin page and password forms. Pure, unit-tested.
 */
import type { Role } from "./mfa";

export const ROLES: readonly Role[] = ["admin", "analyst", "viewer"];

export function parseRole(raw: unknown): Role | null {
  return typeof raw === "string" && (ROLES as readonly string[]).includes(raw) ? (raw as Role) : null;
}

export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export type InviteInput = {
  email: string;
  role: Role;
  displayName: string | null;
  /** "link": Admin copies a link and sends it. "email": Supabase emails it (needs SMTP). */
  delivery: "link" | "email";
};

export function parseInvite(input: {
  email: unknown;
  role: unknown;
  displayName?: unknown;
  delivery?: unknown;
}): { ok: true; value: InviteInput } | { ok: false; error: string } {
  const email = normaliseEmail(input.email);
  if (!email) return { ok: false, error: "Enter a valid email address." };
  const role = parseRole(input.role);
  if (!role) return { ok: false, error: "Choose a role." };
  const name = typeof input.displayName === "string" ? input.displayName.trim().slice(0, 80) : "";
  const delivery = input.delivery === "email" ? "email" : "link";
  return { ok: true, value: { email, role, displayName: name || null, delivery } };
}

/** Supabase's refusal of a new password, in words; null for one we don't know. */
export function passwordRefusal(code: string | undefined): string | null {
  switch (code) {
    case "same_password":
      return "That's your current password. Choose a new one.";
    case "weak_password":
      return "That password is too easy to guess. Try a longer one.";
    case "reauthentication_needed":
    case "insufficient_aal":
      return "For security, sign out and back in (with your 2FA code) before changing your password.";
    default:
      return null;
  }
}

export const MIN_PASSWORD_LENGTH = 12;

/** Returns an error message, or null when the new password is acceptable. */
export function checkNewPassword(password: unknown, confirm: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > 72) return "Use 72 characters or fewer.";
  if (password !== confirm) return "The two passwords don't match.";
  return null;
}
