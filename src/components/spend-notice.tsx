import Link from "next/link";
import { Notice } from "@/components/ui";
import { bandMessage, userBandMessage } from "@/lib/spend/budget";
import { mySpendBand, spendBand } from "@/lib/spend/ledger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * "Near budget" / "budget used" for Admins and Analysts (Phase 5c-1). Asks the
 * database's spend_band() with the user's own client, which returns only a
 * band, never a figure, and nothing for Viewers. Render inside <Suspense>.
 */
export async function SpendNotice({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [org, mine] = await Promise.all([spendBand(supabase, orgId), mySpendBand(supabase, orgId)]);
  // The organisation's budget running out matters to everyone, so it goes first.
  const message = org === "used" ? bandMessage(org) : (mine === "used" ? userBandMessage(mine) : null) ?? bandMessage(org) ?? userBandMessage(mine);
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
