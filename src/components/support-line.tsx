import { connection } from "next/server";
import { loadSupportEmail } from "@/lib/feedback/support";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** "Trouble signing in? Email …". Nothing at all when no address is set. */
export function SupportLineText({ email }: { email: string | null }) {
  if (!email) return null;
  return (
    <p className="mt-4 text-sm text-olive/80" data-testid="support-line">
      Trouble signing in? Email{" "}
      <a href={`mailto:${email}`} className="font-medium break-all text-olive underline underline-offset-4">
        {email}
      </a>
    </p>
  );
}

/**
 * For the sign-in, invite, two-factor and no-access pages, where the Feedback
 * button can't work. The visitor may not be signed in, so the server reads
 * this one public value with the secret key. Render inside <Suspense>.
 */
export async function SupportLine() {
  await connection();
  let email: string | null = null;
  try {
    email = await loadSupportEmail(createSupabaseAdminClient());
  } catch {
    // Signing in matters more than this line.
  }
  return <SupportLineText email={email} />;
}
