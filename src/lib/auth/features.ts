/**
 * Feature switches. Pure, unit-tested.
 *
 * NEXT_PUBLIC_EMAIL_LINKS=on turns on everything that relies on Supabase
 * sending email: "Email me a sign-in link" on /login and "Send invite email"
 * on the Admin page. Off by default.
 *
 * It stays off until email delivery is set up: either a Send Email Hook
 * (e.g. Resend) or Supabase Pro with custom SMTP and the email templates
 * from CLAUDE.md. Supabase's free plan can't edit templates, and its built-in
 * email only reaches the Supabase team (2/hour). The value is inlined at build
 * time, so redeploy after changing it.
 */
export function isSwitchOn(value: string | undefined): boolean {
  return ["on", "true", "1", "yes"].includes((value ?? "").trim().toLowerCase());
}

// Literal reference so Next.js inlines it into browser code.
export const EMAIL_LINKS_ENABLED = isSwitchOn(process.env.NEXT_PUBLIC_EMAIL_LINKS);
