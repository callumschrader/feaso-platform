import { getCurrentUser } from "@/lib/auth/session";
import { unreadReplies } from "@/lib/feedback/feedback-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** How many replies the caller hasn't read, for the header's badge (the layout itself doesn't re-run between pages). */
export async function GET() {
  const user = await getCurrentUser();
  const headers = { "cache-control": "no-store" };
  if (!user?.membership || user.mfa !== "none") return Response.json({ unread: 0 }, { headers });
  const unread = await unreadReplies(await createSupabaseServerClient(), { orgId: user.membership.orgId, userId: user.id });
  return Response.json({ unread }, { headers });
}
