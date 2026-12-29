/**
 * "Trouble signing in? Email …" on the pages where the Feedback button can't
 * work. The address is public (anyone can open the sign-in page), set by an
 * Admin on Settings; blank hides the line. Parsing is pure and tested.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const FAILED = "Couldn't save. Try again.";

export function parseSupportEmail(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: true, value: null };
  // The same shape as the database's check, so it is always safe in a mailto link.
  if (text.length > 254 || !/^[^\s@<>"?&]+@[^\s@<>"?&]+\.[^\s@<>"?&]+$/.test(text)) return { ok: false, error: "Enter one email address, e.g. name@example.com, or leave it blank." };
  return { ok: true, value: text };
}

/** With the Admin's own RLS client, so only Admins with 2FA can change it. */
export async function saveSupportEmail(db: SupabaseClient, orgId: string, raw: unknown, seen: string): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  const p = parseSupportEmail(raw);
  if (!p.ok) return p;
  const r = await db.from("organisations").update({ support_email: p.value }).eq("id", orgId).eq("updated_at", seen).select("id");
  if (r.error) {
    console.error("support email save failed:", r.error.code);
    return { ok: false, error: FAILED };
  }
  return r.data.length ? p : { ok: false, error: "Someone else changed the settings. Reload to see their changes." };
}

/**
 * For signed-out pages, so it needs the SECRET-KEY client and reads this one
 * value only. The app has one organisation; were there more, the first with an
 * address. Null when none is set, or it can't be read: the line just hides.
 */
export async function loadSupportEmail(secret: SupabaseClient): Promise<string | null> {
  const r = await secret.from("organisations").select("support_email").not("support_email", "is", null).order("created_at").limit(1);
  if (r.error) return null;
  const p = parseSupportEmail(r.data[0]?.support_email);
  return p.ok ? p.value : null;
}
