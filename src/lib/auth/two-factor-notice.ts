import "server-only";
import { emailSender } from "@/lib/email/send";
import { loadSupportEmail } from "@/lib/feedback/support";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { twoFactorNotice, type TwoFactorChange } from "./two-factor";

/** Emails someone that their 2FA changed. The change stands whatever happens here. "off": email isn't set up. */
export async function tellTwoFactor(to: string | null, change: TwoFactorChange): Promise<"sent" | "failed" | "off"> {
  const send = emailSender();
  if (!send || !to) return "off";
  const contact = await loadSupportEmail(createSupabaseAdminClient()).catch(() => null);
  const problem = await send({ to, ...twoFactorNotice(change, contact), replyTo: contact }).catch(() => "no_answer");
  if (problem) console.error("2FA notice not sent:", change, problem);
  return problem ? "failed" : "sent";
}
