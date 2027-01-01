"use server";

import { revalidatePath } from "next/cache";
import { parseTotpCode } from "@/lib/auth/mfa";
import { requireUser } from "@/lib/auth/session";
import { PROMPT_FLAG } from "@/lib/auth/two-factor";
import { tellTwoFactor } from "@/lib/auth/two-factor-notice";
import { turnOff } from "@/lib/auth/two-factor-run";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AccountState = { error?: string } | null;

/** Your own, with a current code. Never an Admin's. */
export async function turnOffTwoFactor(_prev: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireUser();
  const code = parseTotpCode(form.get("code"));
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };
  const { id: membershipId, orgId, role } = user.membership;
  const problem = await turnOff(await createSupabaseServerClient(), createSupabaseAdminClient(), { id: user.id, orgId, membershipId, role }, code);
  if (!problem) await tellTwoFactor(user.email, "off");
  revalidatePath("/account");
  return problem ? { error: problem } : null;
}

/** "Not now" on the Sites banner: kept on the person's sign-in account, so it holds on every device. */
export async function dismissPrompt(): Promise<AccountState> {
  await requireUser();
  const { error } = await (await createSupabaseServerClient()).auth.updateUser({ data: { [PROMPT_FLAG]: "dismissed" } });
  if (error) {
    console.error("2FA prompt not dismissed:", error.code ?? error.status);
    return { error: "Couldn't save that. Try again." };
  }
  revalidatePath("/");
  return null;
}
