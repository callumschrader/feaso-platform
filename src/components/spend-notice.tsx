import { SpendMessage } from "@/components/spend-notice-message";
import { spendNotice } from "@/lib/spend/budget";
import { mySpendBand, spendBand } from "@/lib/spend/ledger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** The caller's own view of the budget, as bands: never a figure, and nothing for Viewers. */
export async function loadSpendNotice(orgId: string): Promise<ReturnType<typeof spendNotice>> {
  const supabase = await createSupabaseServerClient();
  const [org, mine] = await Promise.all([spendBand(supabase, orgId), mySpendBand(supabase, orgId)]);
  return spendNotice(org, mine);
}

/**
 * "Near budget" / "budget used" for Admins and Analysts (Phase 5c-1). Asks the
 * database's spend_band() with the user's own client, which returns only a
 * band, never a figure, and nothing for Viewers. Render inside <Suspense>.
 */
export async function SpendNotice({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const { message } = await loadSpendNotice(orgId);
  return <SpendMessage message={message} isAdmin={isAdmin} />;
}
