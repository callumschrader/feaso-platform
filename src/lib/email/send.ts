import "server-only";

/**
 * Emails the app sends itself, through Resend. Supabase sends the sign-in ones
 * (invites, resets, links). Server only: RESEND_API_KEY never reaches the
 * browser, a log or an error. Production alone has the key, so staging,
 * previews and tests can't email anyone.
 */
export type Email = { to: string; subject: string; text: string; replyTo: string | null };

/** Null when it was accepted, else a short reason with no address or key in it. */
export type SendEmail = (email: Email) => Promise<string | null>;

/** The sender, or null where email isn't set up. */
export function emailSender(env: Record<string, string | undefined> = process.env): SendEmail | null {
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!key || !from) return null;
  return async ({ to, subject, text, replyTo }) => {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text, ...(replyTo && { reply_to: replyTo }) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return null;
      const name = ((await res.json().catch(() => null)) as { name?: unknown } | null)?.name;
      return typeof name === "string" && /^[a-z_]{1,60}$/.test(name) ? name : String(res.status);
    } catch {
      return "no_answer";
    }
  };
}
