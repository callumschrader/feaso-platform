"use server";

import { redirect } from "next/navigation";
import { BAD_CODE, checkCode } from "@/lib/auth/member-run";
import { parseTotpCode, qrDataUrl } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/paths";
import { requireUser } from "@/lib/auth/session";
import { tellTwoFactor } from "@/lib/auth/two-factor-notice";
import { clearReset, turnedOn } from "@/lib/auth/two-factor-run";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Enrollment = { factorId: string; qr: string | null; secret: string } | { error: string };
export type CodeState = { error?: string } | null;

/** Creates a new (unverified) TOTP factor and returns its QR code and key. */
export async function startEnrollment(): Promise<Enrollment> {
  const user = await requireUser({ allowMfaPending: true });
  if (user.twoFactor.on) return { error: "Two-factor authentication is already set up." };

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
    issuer: "JACulator",
    friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
  });
  if (error || !data) {
    console.error("TOTP enrol failed:", error?.code ?? error?.status);
    return { error: "Couldn't start set-up. Reload the page and try again." };
  }
  return { factorId: data.id, qr: qrDataUrl(data.totp.qr_code), secret: data.totp.secret };
}

/** Confirms the new factor with a first code; the session becomes aal2, and Supabase ends the person's others. */
export async function verifyEnrollment(_prev: CodeState, form: FormData): Promise<CodeState> {
  const user = await requireUser({ allowMfaPending: true });
  if (user.twoFactor.on) return { error: "Two-factor authentication is already on. Reload the page." };
  const code = parseTotpCode(form.get("code"));
  const factorId = form.get("factorId");
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };
  if (typeof factorId !== "string" || !factorId) return { error: "Set-up expired. Reload the page." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { error: error.status === 429 ? "Too many attempts. Wait a few minutes." : BAD_CODE };
  const { id: membershipId, orgId, role } = user.membership;
  await turnedOn(supabase, createSupabaseAdminClient(), { id: user.id, orgId, membershipId, role });
  await tellTwoFactor(user.email, "on");

  redirect(safeNextPath(form.get("next") as string | null));
}

/** After an Admin reset theirs, an Analyst or Viewer may go without. */
export async function leaveOff(_prev: CodeState, form: FormData): Promise<CodeState> {
  const user = await requireUser({ allowMfaPending: true });
  if (user.mfa === "offer" && !(await clearReset(createSupabaseAdminClient(), user.id))) return { error: "Couldn't save that. Try again." };
  redirect(safeNextPath(form.get("next") as string | null));
}

/** Steps an existing session up to aal2 with a code. */
export async function verifyCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  await requireUser({ allowMfaPending: true });
  const code = parseTotpCode(form.get("code"));
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };

  const wrong = await checkCode(await createSupabaseServerClient(), code);
  if (wrong) return { error: wrong };

  redirect(safeNextPath(form.get("next") as string | null));
}
