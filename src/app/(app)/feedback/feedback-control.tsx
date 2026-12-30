import { requireUser } from "@/lib/auth/session";
import { ENGINE_VERSION } from "@/lib/engine";
import { unreadReplies } from "@/lib/feedback/feedback-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FeedbackButton } from "./feedback-button";

/** The Feedback button with the version this page was served from and the caller's unread replies. Render inside <Suspense>. */
export async function FeedbackControl(props: { className: string; compact?: boolean }) {
  const user = await requireUser();
  const unread = await unreadReplies(await createSupabaseServerClient(), { orgId: user.membership.orgId, userId: user.id });
  // Set when the app was built (next.config.ts).
  return <FeedbackButton {...props} unread={unread} version={`${process.env.APP_COMMIT} · engine ${ENGINE_VERSION}`} />;
}
