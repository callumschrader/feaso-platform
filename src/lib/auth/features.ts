/**
 * Feature switches. Pure, unit-tested.
 *
 * NEXT_PUBLIC_EMAIL_LINKS=on turns on everything that relies on Supabase
 * sending email: "Email me a sign-in link" on /login and "Send invite email"
 * on the Admin page. Off by default: it needs the project's email templates
 * (docs/email-templates.md) and, to reach anyone outside the Supabase team,
 * custom SMTP. Set on production; staging keeps Supabase's built-in email.
 * The value is inlined at build time, so redeploy after changing it.
 */
export function isSwitchOn(value: string | undefined): boolean {
  return ["on", "true", "1", "yes"].includes((value ?? "").trim().toLowerCase());
}

// Literal reference so Next.js inlines it into browser code.
export const EMAIL_LINKS_ENABLED = isSwitchOn(process.env.NEXT_PUBLIC_EMAIL_LINKS);
