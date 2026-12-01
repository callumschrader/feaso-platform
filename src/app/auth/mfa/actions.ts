"use server";

import { redirect } from "next/navigation";
import { parseTotpCode, qrDataUrl } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/paths";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Enrollment = { factorId: string; qr: string | null; secret: string } | { error: string };
export type CodeState = { error?: string } | null;

const BAD_CODE = "That code didn't work. Use the newest code in your app, and check your phone's clock is set automatically.";

/** Creates a new (unverified) TOTP factor and returns its QR code and key. */
export async function startEnrollment(): Promise<Enrollment> {
  const user = await requireUser({ allowMfaPending: true });
  if (user.mfa !== "enroll") return { error: "Two-factor authentication is already set up." };

  const supabase = await createSupabaseServerClient();

  // Clear abandoned attempts (e.g. the page was reloaded before verifying).
  const existing = await supabase.auth.mfa.listFactors();
  for (const factor of existing.data?.all ?? []) {
    if (factor.factor_type === "totp" && factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Initial Feaso (JAC Projects)",
    friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
  });
  if (error || !data) {
    console.error("TOTP enrol failed:", error?.code ?? error?.status);
    return { error: "Couldn't start set-up. Reload the page and try again." };
  }
  return { factorId: data.id, qr: qrDataUrl(data.totp.qr_code), secret: data.totp.secret };
}

/** Confirms the new factor with a first code; the session becomes aal2. */
export async function verifyEnrollment(_prev: CodeState, form: FormData): Promise<CodeState> {
  await requireUser({ allowMfaPending: true });
  const code = parseTotpCode(form.get("code"));
  const factorId = form.get("factorId");
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };
  if (typeof factorId !== "string" || !factorId) return { error: "Set-up expired. Reload the page." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { error: error.status === 429 ? "Too many attempts. Wait a few minutes." : BAD_CODE };

  redirect(safeNextPath(form.get("next") as string | null));
}

/** Steps an existing Admin session up to aal2 with a code. */
export async function verifyCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  await requireUser({ allowMfaPending: true });
  const code = parseTotpCode(form.get("code"));
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };

  const supabase = await createSupabaseServerClient();
  const factors = await supabase.auth.mfa.listFactors();
  const factor = factors.data?.totp.find((f) => f.status === "verified");
  if (!factor) return { error: "No authenticator found. Reload the page to set one up." };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { error: error.status === 429 ? "Too many attempts. Wait a few minutes." : BAD_CODE };

  redirect(safeNextPath(form.get("next") as string | null));
}
