import Link from "next/link";
import { Notice } from "@/components/ui";
import { bandMessage } from "@/lib/spend/budget";
import { spendBand } from "@/lib/spend/ledger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * "Near budget" / "budget used" for Admins and Analysts (Phase 5c-1). Asks the
 * database's spend_band() with the user's own client, which returns only a
 * band, never a figure, and nothing for Viewers. Render inside <Suspense>.
 */
export async function SpendNotice({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const supabase = await createSupabaseServerClient();
  const message = bandMessage(await spendBand(supabase, orgId));
  if (!message) return null;
  return (
    <div data-testid="spend-notice">
      <Notice tone="info">
        {message}
        {isAdmin && (
          <>
            {" "}
            <Link href="/admin/spend" className="font-medium underline underline-offset-4">
              See Spend
            </Link>
          </>
        )}
      </Notice>
    </div>
  );
}
