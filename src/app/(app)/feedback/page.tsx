import type { Metadata } from "next";
import { Suspense } from "react";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { LIST_MAX, loadMine, newestReply } from "@/lib/feedback/feedback-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DeleteMine, MarkSeen } from "./bits";
import { at, FeedbackItem } from "./item";

export const metadata: Metadata = { title: "My feedback · JACulator" };

export default function MyFeedbackPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold">My feedback</h1>
        <p className="text-olive/80">What you&apos;ve sent, and the replies. Use the Feedback button at the top of any page to send more.</p>
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading…</p>}>
        <Mine />
      </Suspense>
    </div>
  );
}

async function Mine() {
  const user = await requireUser();
  const rows = await loadMine(await createSupabaseServerClient(), { orgId: user.membership.orgId, userId: user.id });
  if (!rows) return <Notice tone="error">Couldn&apos;t load your feedback. Reload to try again.</Notice>;
  if (!rows.length) return <Notice tone="info">You haven&apos;t sent any feedback yet.</Notice>;
  const upTo = newestReply(rows);
  return (
    <>
      {upTo && <MarkSeen upTo={upTo} />}
      {rows.length === LIST_MAX && <Notice tone="info">Showing your newest {LIST_MAX}.</Notice>}
      <ul className="space-y-4" data-testid="my-feedback">
        {rows.map((f) => (
          <FeedbackItem key={f.id} f={f}>
            {f.reply && f.reply_at && (
              <div className="max-w-prose space-y-1 rounded-md border-l-4 border-tan bg-cream px-4 py-3" data-testid="feedback-reply">
                <p className="text-sm font-medium">
                  Reply · {at(f.reply_at)}
                  {!f.reply_seen_at && <span className="ml-2 rounded-full bg-tan px-2 py-0.5 text-xs text-cream">New reply</span>}
                </p>
                <p className="break-words whitespace-pre-wrap">{f.reply}</p>
              </div>
            )}
            {f.status === "new" && <DeleteMine id={f.id} />}
          </FeedbackItem>
        ))}
      </ul>
    </>
  );
}
